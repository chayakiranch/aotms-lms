const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

test('static deployment excludes private assets and sets security headers', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aotms-build-test-'));
  try {
    const write = (name, data) => {
      const target = path.join(root, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
    };
    write('scripts/build-vercel.cjs', fs.readFileSync(path.join(__dirname, 'build-vercel.cjs')));
    write('frontend/student/html/index.html', 'public');
    write('frontend/shared/assets/certificates/private.pdf', 'fixture');
    write('frontend/.env', 'fixture');
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/build-vercel.cjs')], {
      encoding: 'utf8', env: { ...process.env, RENDER_API_URL: 'https://example.invalid' }
    });
    assert.equal(result.status, 0, result.stderr);
    const output = path.join(root, '.vercel/output');
    assert.ok(fs.existsSync(path.join(output, 'static/student/html/index.html')));
    assert.ok(!fs.existsSync(path.join(output, 'static/shared/assets/certificates')));
    assert.ok(!fs.existsSync(path.join(output, 'static/.env')));
    const routes = JSON.parse(fs.readFileSync(path.join(output, 'config.json'))).routes;
    assert.equal(routes[0].headers['X-Content-Type-Options'], 'nosniff');
    assert.ok(routes.some(route => route.status === 404 &&
      new RegExp(route.src).test('/shared/assets/certificates/private.pdf')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
