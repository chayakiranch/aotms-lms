// Isolated browser test for the shared unsaved-changes dialog.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const browserPath = process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const server = http.createServer((req, res) => {
  if (req.url === '/admin-settings.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' })
      .end(fs.readFileSync(path.join(root, 'frontend/admin/js/settings.js')));
  } else if (req.url === '/admin-settings') {
    const html = fs.readFileSync(path.join(root, 'frontend/admin/html/settings.html'), 'utf8')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<link\b[^>]*>/gi, '')
      .replace('</body>', `<a id="test-next" href="/next">Next</a>
        <script>
          window.AdminRebuildShell = {
            api: async (url, options) => {
              if (options?.method === 'PUT') return JSON.parse(options.body);
              if (url === 'admin/settings') return {general:{supportEmail:'support@example.com'}};
              if (url === 'me/account') return {name:'Admin', email:'admin@example.com'};
              if (url.startsWith('courses?')) return [];
              return {};
            },
            formatRelative: () => 'now'
          };
        </script>
        <script src="/guard.js"></script><script src="/admin-settings.js"></script></body>`);
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(html);
  } else if (req.url === '/guard.js' || req.url === '/guard.css') {
    const js = req.url.endsWith('.js');
    const file = js ? 'frontend/shared/js/unsaved-changes.js' : 'frontend/shared/css/unsaved-changes.css';
    res.writeHead(200, { 'Content-Type': js ? 'text/javascript' : 'text/css' }).end(fs.readFileSync(path.join(root, file)));
  } else if (req.url === '/next') {
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>Next page</h1>');
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(
      '<link rel="stylesheet" href="/guard.css"><input id="name" value="Saved">' +
      '<a id="next" href="/next">Next</a><script src="/guard.js"></script>' +
      '<script>UnsavedChanges.register(() => document.querySelector("#name").value !== "Saved")</script>');
  }
});

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aotms-unsaved-'));
  let browser, ws;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    browser = spawn(browserPath, ['--headless=new', '--no-first-run', '--disable-background-networking',
      '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
    const active = path.join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(active); i++) await wait(100);
    assert.ok(fs.existsSync(active), 'Browser failed to start');
    const port = fs.readFileSync(active, 'utf8').split(/\r?\n/)[0];
    const page = await (await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', { method: 'PUT' })).json();
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      clearTimeout(entry.timer);
      msg.error ? entry.reject(Error(msg.error.message)) : entry.resolve(msg.result);
    };
    const call = (method, params = {}) => new Promise((resolve, reject) => {
      const n = ++id;
      const timer = setTimeout(() => { pending.delete(n); reject(Error('Timed out: ' + method)); }, 10000);
      pending.set(n, { resolve, reject, timer });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
    const evaluate = async expression => {
      const result = await call('Runtime.evaluate', { expression, returnByValue: true, userGesture: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
      return result.result.value;
    };
    const origin = 'http://127.0.0.1:' + server.address().port;
    await call('Page.navigate', { url: origin });
    for (let i = 0; i < 100; i++) {
      if (await evaluate('!!window.UnsavedChanges').catch(() => false)) break;
      await wait(50);
    }
    const warns = () => evaluate('!window.dispatchEvent(new Event("beforeunload", {cancelable:true}))');
    assert.equal(await warns(), false, 'Untouched page must not warn');
    await evaluate('document.querySelector("#name").value = "Edited"');
    assert.equal(await warns(), true, 'Unsaved edit must protect browser reload');
    await evaluate('document.querySelector("#next").click()');
    assert.equal(await evaluate('document.querySelector("dialog").open'), true);
    await evaluate('document.querySelector(".unsaved-stay").click()');
    await wait(100);
    assert.equal(await evaluate('location.pathname'), '/');
    await evaluate('document.querySelector("#name").value = "Saved"');
    assert.equal(await warns(), false, 'Reverted edit must not warn');
    await evaluate('document.querySelector("#name").value = "Edited"; document.querySelector("#next").click()');
    assert.equal(await evaluate('document.querySelector("dialog").open'), true, 'Second navigation should open the dialog');
    await evaluate('document.querySelector(".unsaved-leave").click()');
    for (let i = 0; i < 100; i++) {
      if (await evaluate('location.pathname === "/next"').catch(() => false)) break;
      await wait(50);
    }
    assert.equal(await evaluate('location.pathname'), '/next', 'Confirmed navigation must proceed');
    await call('Page.navigate', { url: origin + '/admin-settings' });
    const ready = async () => {
      for (let i = 0; i < 100; i++) {
        if (await evaluate('!!document.querySelector("[data-section=general]")').catch(() => false)) return;
        await wait(50);
      }
      throw Error('Admin settings did not load');
    };
    await ready();
    assert.equal(await warns(), false, 'Loaded admin settings must be clean');
    await evaluate(`(() => {
      const input = document.querySelector('[data-section=general] input[type=email]');
      input.value = 'autofilled@example.com';
      input.dispatchEvent(new Event('input', {bubbles:true}));
      input.dispatchEvent(new Event('change', {bubbles:true}));
    })()`);
    assert.equal(await warns(), false, 'Automatic input events must not mark settings dirty');
    await evaluate('document.querySelector("#test-next").click()');
    for (let i = 0; i < 100; i++) {
      if (await evaluate('location.pathname === "/next"').catch(() => false)) break;
      await wait(50);
    }
    assert.equal(await evaluate('location.pathname'), '/next', 'Untouched admin settings must navigate directly');
    await call('Page.navigate', { url: origin + '/admin-settings' });
    await ready();
    await evaluate(`(() => {
      const input = document.querySelector('[data-section=general] input[type=email]');
      input.focus(); input.select();
    })()`);
    await call('Input.insertText', { text: 'edited@example.com' });
    assert.equal(await warns(), true, 'User edits must mark admin settings dirty');
    await evaluate('document.querySelector("#test-next").click()');
    assert.equal(await evaluate('document.querySelector("dialog.unsaved-changes-dialog").open'), true);
    await evaluate('document.querySelector(".unsaved-stay").click()');
    await evaluate('document.querySelector("[data-section=general] .settings-card-foot button").click()');
    assert.equal(await warns(), false, 'Discarding edits must clear the warning');
    await evaluate(`(() => {
      const input = document.querySelector('[data-section=general] input[type=email]');
      input.focus(); input.select();
    })()`);
    await call('Input.insertText', { text: 'saved@example.com' });
    assert.equal(await warns(), true);
    await evaluate('document.querySelector("[data-section=general] .settings-card-foot button:last-child").click()');
    for (let i = 0; i < 100 && await warns(); i++) await wait(50);
    assert.equal(await warns(), false, 'Saving edits must clear the warning');
    console.log('Unsaved changes browser tests passed.');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    ws?.close();
    browser?.kill();
    server.close();
    await wait(500);
    const resolved = fs.realpathSync(profile);
    assert.ok(path.dirname(resolved) === fs.realpathSync(os.tmpdir()) && path.basename(resolved).startsWith('aotms-unsaved-'));
    try {
      fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 2, retryDelay: 200 });
    } catch {
      console.warn('Browser profile could not be removed:', resolved);
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
