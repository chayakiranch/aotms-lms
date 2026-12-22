const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const raw = process.env.RENDER_API_URL;
if (!raw) throw new Error('Set RENDER_API_URL to the HTTPS Render service origin.');
const url = new URL(raw);
if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
  throw new Error('RENDER_API_URL must be an HTTPS origin without a path or credentials.');
}
const output = path.join(root, '.vercel', 'output');
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
fs.cpSync(path.join(root, 'frontend'), path.join(output, 'static'), { recursive: true });
const routes = [
  { src: '^/favicon\\.ico$', status: 307, headers: { Location: '/shared/assets/logo-icon.png' } },
  { src: '^/api/(.*)$', dest: url.origin + '/api/$1' },
  { src: '^/$', status: 307, headers: { Location: '/student/html/index.html' } },
  { src: '^/admin/?$', status: 307, headers: { Location: '/admin/html/index.html' } },
  { src: '^/student/html/admin-login\\.html$', status: 307, headers: { Location: '/student/html/login.html' } },
  ...Object.entries({ 'admin.html': 'index.html', 'students.html': 'learners.html', 'payments.html': 'orders.html', 'activity.html': 'learner-log.html', 'course-editor.html': 'course.html' }).map(([old, current]) => ({
    src: '^/admin/html/' + old.replaceAll('.', '\\.') + '$', status: 307, headers: { Location: '/admin/html/' + current }
  })),
  { src: '^/admin/rebuild/([^/]+\\.(html|js|css))$', dest: '/admin/$2/$1' },
  { handle: 'filesystem' }
];
fs.writeFileSync(path.join(output, 'config.json'), JSON.stringify({ version: 3, routes }, null, 2));
