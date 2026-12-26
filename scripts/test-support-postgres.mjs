// Run with @electric-sql/pglite and @electric-sql/pglite-socket installed.
// SUPPORT_PGLITE_PACKAGE_ROOT may point to a separate directory containing node_modules.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(process.env.SUPPORT_PGLITE_PACKAGE_ROOT || root, 'package.json'));
const load = name => import(pathToFileURL(require.resolve(name)).href);
const {PGlite} = await load('@electric-sql/pglite');
const {PGLiteSocketServer} = await load('@electric-sql/pglite-socket');
const db = await PGlite.create();
const server = new PGLiteSocketServer({db, host:'127.0.0.1', port:55439, maxConnections:16});
const env = {...process.env, SUPPORT_TEST_PG_PORT:'55439', SUPPORT_TEST_API_ORIGIN:'http://127.0.0.1:55440'};
const python = process.env.SUPPORT_TEST_PYTHON || 'python';
let api;
const run = (command, args, cwd) => new Promise((resolve, reject) => {
  const child = spawn(command, args, {cwd, env, stdio:'inherit', windowsHide:true});
  child.on('error', reject);
  child.on('exit', code => code === 0 ? resolve() : reject(Error(command + ' exited with ' + code)));
});
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key,email text);
    insert into auth.users values
      ('00000000-0000-0000-0000-000000000001','student@example.invalid'),
      ('00000000-0000-0000-0000-000000000002','admin@example.invalid'),
      ('00000000-0000-0000-0000-000000000003','other@example.invalid');
    create table public.aotms_support_test_guard(marker text not null);
    insert into public.aotms_support_test_guard values ('isolated-support-test-v1');`);
  for (const name of ['002_course_publishing_and_enrollment.sql', '040_support_center.sql', '041_user_roles.sql']) {
    await db.exec(await readFile(path.join(root, 'backend/migrations', name), 'utf8'));
  }
  await server.start();
  await run(python, ['-B','-m','pytest','tests/test_support_center.py','tests/test_support_postgres.py','-q','-p','no:cacheprovider'], path.join(root,'backend'));
  api = spawn(python, ['-B','-m','uvicorn','support_test_app:app','--app-dir','tests','--host','127.0.0.1','--port','55440','--no-access-log'],
    {cwd:path.join(root,'backend'), env, stdio:'inherit', windowsHide:true});
  let ready = false;
  for (let i=0; i<100 && api.exitCode === null; i++) {
    try {
      const response = await fetch('http://127.0.0.1:55440/health');
      if (response.ok && (await response.json()).status === 'isolated-support-test-v1') { ready=true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!ready) throw Error('Isolated support API failed to start.');
  await run(process.execPath, ['scripts/test-support-browser.cjs'], root);
} finally {
  if (api && api.exitCode === null) api.kill();
  await server.stop().catch(() => {});
  await db.close();
}
