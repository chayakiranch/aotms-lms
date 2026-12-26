// Browser regression test using only local synthetic account and session data.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const root = path.resolve(__dirname, '../frontend');
const chrome = process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const user = {id:'00000000-0000-0000-0000-000000000001', email:'fixture@example.invalid', role:'student'};
const account = {id:user.id, name:'Asha Test', email:user.email,
  photo:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aX8AAAAASUVORK5CYII='};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const send = (type, body) => { res.writeHead(200, {'Content-Type':type}); res.end(body); };
  if (url.pathname === '/seed') return send('text/html', `<script>
    sessionStorage.setItem('aotmsStudentId', ${JSON.stringify(user.id)});
    sessionStorage.setItem('aotmsStudentName', ${JSON.stringify(account.name)});
    sessionStorage.setItem('aotmsStudentPhoto', ${JSON.stringify(account.photo)});
    location.replace('/student/html/certificates.html');</script>`);
  if (url.pathname === '/student/js/auth-client.js') return send('text/javascript', `
    window.studentPortalContext=Promise.resolve({preview:false});
    window.studentAuthClient=Promise.resolve({auth:{getSession:async()=>({data:{session:${JSON.stringify({user, access_token:'fixture'})}}}),onAuthStateChange:()=>{}}});`);
  if (url.pathname.startsWith('/api/')) {
    const data = url.pathname === '/api/v1/auth/session' ? user :
      url.pathname === '/api/v1/me/account' ? account : {};
    return setTimeout(() => send('application/json', JSON.stringify(data)), 1500);
  }
  const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); return res.end();
  }
  const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
  send(types[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
});

async function main() {
  assert.ok(fs.existsSync(chrome), 'Set CHROME_PATH to a Chromium browser.');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aotms-identity-test-'));
  let browser, ws;
  try {
    browser = spawn(chrome, ['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking',
      '--remote-debugging-port=0','--user-data-dir=' + profile,'about:blank'], {windowsHide:true, stdio:'ignore'});
    const portFile = path.join(profile, 'DevToolsActivePort');
    for (let i=0; i<150 && !fs.existsSync(portFile); i++) await delay(100);
    assert.ok(fs.existsSync(portFile), 'Browser failed to start.');
    const port = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0];
    const target = await (await fetch('http://127.0.0.1:' + port + '/json/new?about:blank', {method:'PUT'})).json();
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen=resolve; ws.onerror=reject; });
    let sequence=0;
    const pending=new Map();
    ws.onmessage = ({data}) => {
      const message=JSON.parse(data), request=pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      message.error ? request.reject(Error(message.error.message)) : request.resolve(message.result);
    };
    const call = (method, params={}) => new Promise((resolve,reject) => {
      const id=++sequence; pending.set(id,{resolve,reject}); ws.send(JSON.stringify({id,method,params}));
    });
    const evaluate = async expression => {
      const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
      return result.result.value;
    };
    const waitFor = async expression => {
      for (let i=0; i<150; i++) { try { if (await evaluate(expression)) return; } catch {} await delay(50); }
      throw Error('Timed out: ' + expression);
    };
    const identityVisible = `['#sidebarName','#topbarName'].every(s => {
      const n=document.querySelector(s); return n && n.textContent==='Asha Test' && getComputedStyle(n).visibility==='visible';
    }) && ['#sidebarAvatar','#topbarAvatar'].every(s => !!document.querySelector(s + ' img'))`;
    await call('Page.navigate',{url:base + '/seed'});
    await waitFor(`location.pathname.endsWith('/certificates.html') && document.documentElement.hasAttribute('data-session-pending') && (${identityVisible})`);
    await waitFor(`!document.documentElement.hasAttribute('data-session-pending') && (${identityVisible})`);
    await call('Page.navigate',{url:base + '/student/html/settings.html'});
    await waitFor(`location.pathname.endsWith('/settings.html') && document.documentElement.hasAttribute('data-session-pending') && (${identityVisible})`);
    await waitFor(`!document.documentElement.hasAttribute('data-session-pending') && (${identityVisible})`);
    console.log('PASS: cached names remain visible during delayed session checks across navigation.');
  } finally {
    ws?.close();
    if (browser) { browser.kill(); await delay(1000); }
    server.close();
    const resolved=path.resolve(profile), temp=path.resolve(os.tmpdir());
    if (path.dirname(resolved) === temp && path.basename(resolved).startsWith('aotms-identity-test-')) {
      try { fs.rmSync(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:200}); } catch {}
    }
  }
}
main().catch(error => { console.error(error.message); process.exitCode=1; });
