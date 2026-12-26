// Isolated Chromium smoke test. All API responses are local fixtures.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const root = path.resolve(__dirname, '../frontend');
const chrome = process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const student = {id:'00000000-0000-0000-0000-000000000001', email:'student@example.invalid', role:'student'};
const admin = {id:'00000000-0000-0000-0000-000000000002', email:'admin@example.invalid', role:'admin'};
const tickets = [];
const apiOrigin = process.env.SUPPORT_TEST_API_ORIGIN;
if (apiOrigin) assert.equal(apiOrigin, 'http://127.0.0.1:55440', 'Only the isolated test API is allowed.');
function fixture(role) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const json = value => { res.writeHead(200, {'Content-Type':'application/json'}); res.end(JSON.stringify(value)); };
    if (url.pathname === '/student/js/auth-client.js') {
      const user = role === 'admin' ? admin : student;
      res.writeHead(200, {'Content-Type':'text/javascript'});
      return res.end('window.studentPortalContext=Promise.resolve({preview:false});' +
        'window.studentAuthClient=Promise.resolve({auth:{getSession:async()=>({data:{session:' +
        JSON.stringify({user,access_token:'fixture-' + role}) + '}}),onAuthStateChange:()=>{},signOut:async()=>({})}});');
    }
    if (url.pathname === '/api/v1/auth/session') return json(role === 'admin' ? admin : student);
    if (url.pathname === '/api/v1/me/account') return json({id:student.id,name:'Fixture Student',email:student.email});
    if (url.pathname.startsWith('/api/v1/support/')) {
      if (apiOrigin) {
        const upstream = http.request(apiOrigin + req.url, {method:req.method, headers:{
          authorization:req.headers.authorization || '', 'content-type':req.headers['content-type'] || 'application/json'
        }}, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
        upstream.on('error', () => { if (!res.headersSent) res.writeHead(503); res.end(); });
        return req.pipe(upstream);
      }
      let raw = ''; for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};
      const route = url.pathname.slice('/api/v1/support/'.length);
      if (route === 'notifications') return json([]);
      if (route === 'tickets' && req.method === 'POST') {
        const id = tickets.length + 1;
        tickets.push({id,subject:body.subject,category:body.category,priority:body.priority,status:'open',
          studentId:student.id,studentEmail:student.email,updatedAt:new Date().toISOString(),
          messages:[{fromAdmin:false,body:body.body,createdAt:new Date().toISOString(),attachments:[]}]});
        return json({id});
      }
      if (route === 'tickets') return json({tickets,hasMore:false});
      const match = route.match(/^tickets\/(\d+)(?:\/(.*))?$/);
      if (match) {
        const ticket = tickets.find(t => t.id === Number(match[1]));
        if (!ticket) { res.writeHead(404); return res.end(); }
        if (match[2] === 'read') { res.writeHead(204); return res.end(); }
        if (match[2] === 'reopen') { ticket.status='open'; return json({saved:true}); }
        if (match[2] === 'messages') {
          ticket.messages.push({fromAdmin:role==='admin',body:body.body,createdAt:new Date().toISOString(),attachments:[]});
          ticket.status = role === 'admin' ? 'waiting' : 'in_progress'; return json({saved:true});
        }
        if (req.method === 'PATCH') { Object.assign(ticket,body); return json({saved:true}); }
        return json({ticket,messages:ticket.messages});
      }
      res.writeHead(404); return res.end();
    }
    if (url.pathname.startsWith('/api/')) return json({});
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404); return res.end();
    }
    const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml',
      '.png':'image/png','.woff2':'font/woff2'};
    res.writeHead(200, {'Content-Type':mime[path.extname(file)] || 'application/octet-stream',
      'Content-Security-Policy':"default-src 'self' data: blob: 'unsafe-inline'; connect-src 'self';"});
    res.end(fs.readFileSync(file));
  });
}

async function main() {
  assert.ok(fs.existsSync(chrome), 'Set CHROME_PATH to a Chromium browser.');
  const servers = [fixture('student'), fixture('admin')];
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aotms-support-test-'));
  let browser, ws;
  try {
    for (const server of servers) await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    browser = spawn(chrome, ['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking',
      '--remote-debugging-port=0','--user-data-dir=' + profile,'about:blank'], {windowsHide:true,stdio:'ignore'});
    const portFile = path.join(profile,'DevToolsActivePort');
    for (let i=0; i<150 && !fs.existsSync(portFile); i++) await delay(100);
    assert.ok(fs.existsSync(portFile), 'Browser failed to start.');
    const port = fs.readFileSync(portFile,'utf8').split(/\r?\n/)[0];
    const target = await (await fetch('http://127.0.0.1:' + port + '/json/new?about:blank',{method:'PUT'})).json();
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve,reject) => { ws.onopen=resolve; ws.onerror=reject; });
    let sequence=0; const pending=new Map();
    ws.onmessage = ({data}) => {
      const msg=JSON.parse(data); if (!msg.id) return;
      const p=pending.get(msg.id); if (!p) return;
      pending.delete(msg.id); msg.error ? p.reject(Error(msg.error.message)) : p.resolve(msg.result);
    };
    ws.onclose = () => { for (const p of pending.values()) p.reject(Error('Browser closed.')); pending.clear(); };
    const call = (method,params={}) => new Promise((resolve,reject) => {
      const id=++sequence; pending.set(id,{resolve,reject}); ws.send(JSON.stringify({id,method,params}));
    });
    async function evaluate(expression) {
      const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
      return result.result.value;
    }
    async function waitFor(expression) {
      for (let i=0;i<120;i++) { try { if (await evaluate(expression)) return; } catch {} await delay(100); }
      throw Error('Timed out waiting for ' + expression);
    }
    async function navigate(role, width, height) {
      await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      const base='http://127.0.0.1:' + servers[role === 'admin' ? 1 : 0].address().port;
      await call('Page.navigate',{url:base + '/' + role + '/html/support.html'});
      await waitFor("!!document.querySelector('.support-inbox h2') && !document.documentElement.hasAttribute('data-session-pending')");
    }
    await navigate('student',390,844);
    await evaluate("document.querySelector('#newTicket').click()");
    await waitFor("document.querySelector('.support-dialog').open");
    await evaluate(`(() => {const f=document.querySelector('.support-dialog form');
      f.querySelector('input:not([type=file])').value='Draft ticket';
      [...f.querySelectorAll('button')].find(b=>b.textContent==='Cancel').click();})()`);
    await waitFor("document.querySelector('.unsaved-changes-dialog')?.open");
    await evaluate("document.querySelector('.unsaved-stay').click()");
    await waitFor("!document.querySelector('.unsaved-changes-dialog').open && document.querySelector('.support-dialog').open");
    await evaluate("[...document.querySelectorAll('.support-dialog button')].find(b=>b.textContent==='Cancel').click()");
    await waitFor("document.querySelector('.unsaved-changes-dialog').open");
    await evaluate("document.querySelector('.unsaved-leave').click()");
    await waitFor("!document.querySelector('.support-dialog').open");
    await evaluate("document.querySelector('#newTicket').click()");
    await waitFor("document.querySelector('.support-dialog').open");
    if (apiOrigin) {
      const image = path.join(profile, 'fixture.png');
      fs.writeFileSync(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aX8AAAAASUVORK5CYII=', 'base64'));
      const {root:documentRoot} = await call('DOM.getDocument');
      const {nodeId} = await call('DOM.querySelector',{nodeId:documentRoot.nodeId,selector:'.support-dialog input[type=file]'});
      await call('DOM.setFileInputFiles',{nodeId,files:[image]});
    }
    await evaluate(`(() => { const f=document.querySelector('.support-dialog form');
      f.querySelector('input:not([type=file])').value='Fixture issue';
      f.querySelector('textarea').value='Fixture description'; f.requestSubmit(); })()`);
    await waitFor("document.querySelector('.support-detail h2')?.textContent==='Fixture issue'");
    if (apiOrigin) await waitFor("document.querySelector('.support-thread')?.textContent.includes('fixture.png')");
    if (!apiOrigin) assert.equal(tickets.length,1);
    const ticketQuery = await evaluate('location.search');
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), 'Mobile overflow');
    await navigate('admin',1366,768);
    await waitFor("!!document.querySelector('.support-ticket')");
    await evaluate(`(() => { const search=document.querySelector('.support-filters input[type=search]');
      search.value='Fixture issue'; search.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await waitFor("document.querySelector('.support-ticket')?.textContent.includes('Fixture issue')");
    await evaluate("document.querySelector('.support-ticket').click()");
    await waitFor("!!document.querySelector('.support-admin-controls')");
    await evaluate(`(() => {const f=document.querySelector('.support-reply'); f.querySelector('textarea').value='Fixture reply'; f.requestSubmit();})()`);
    await waitFor("document.querySelector('.support-thread')?.textContent.includes('Fixture reply')");
    await evaluate(`(() => {const f=document.querySelector('.support-admin-controls'); const fields=f.querySelectorAll('select');
      fields[0].value='resolved'; fields[1].value='high'; fields[2].value='me'; f.requestSubmit();})()`);
    await waitFor("document.querySelector('.support-detail-head .support-badge')?.textContent==='Resolved'");
    if (!apiOrigin) assert.equal(tickets[0].status,'resolved');
    const studentBase='http://127.0.0.1:' + servers[0].address().port;
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:studentBase + '/student/html/support.html' + ticketQuery});
    await waitFor("document.querySelector('.support-detail-head .support-badge')?.textContent==='Resolved'");
    await waitFor("document.querySelector('.support-thread')?.textContent.includes('Fixture reply')");
    await evaluate("[...document.querySelectorAll('.support-detail button')].find(b=>b.textContent==='Reopen ticket').click()");
    await waitFor("document.querySelector('.support-detail-head .support-badge')?.textContent==='Open'");
    await evaluate("document.querySelector('.support-reply textarea').value='Unsent student draft'");
    const ticketId = new URLSearchParams(ticketQuery).get('ticket');
    if (apiOrigin) {
      const response = await fetch(apiOrigin + '/api/v1/support/tickets/' + ticketId + '/messages', {
        method:'POST', headers:{authorization:'Bearer fixture-admin','content-type':'application/json'},
        body:JSON.stringify({body:'Follow-up while drafting'})
      });
      assert.equal(response.status,201);
    } else tickets[0].messages.push({fromAdmin:true,body:'Follow-up while drafting',createdAt:new Date().toISOString(),attachments:[]});
    await evaluate("document.querySelector('#refreshTickets').click()");
    await waitFor("document.querySelector('.support-thread')?.textContent.includes('Follow-up while drafting')");
    assert.equal(await evaluate("document.querySelector('.support-reply textarea').value"),'Unsent student draft');
    await evaluate("document.querySelector('.support-reply').requestSubmit()");
    await waitFor("document.querySelector('.support-thread')?.textContent.includes('Unsent student draft')");
    for (const [width,height] of [[1920,1080],[1366,768],[1024,768],[768,1024],[430,932],[390,844],[360,800]]) {
      for (const role of ['student','admin']) {
        await navigate(role,width,height);
        await waitFor("!document.querySelector('.support-feedback')?.textContent.includes('Loading tickets')");
        assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), role + ' overflow at ' + width);
      }
    }
    console.log('Support browser workflows and seven viewport layouts passed' +
      (apiOrigin ? ' against isolated PostgreSQL.' : ' with fixtures.'));
    await call('Browser.close').catch(()=>{});
  } finally {
    ws?.close();
    if (browser && browser.exitCode === null) { browser.kill(); await delay(800); }
    for (const server of servers) server.close();
    const absolute=path.resolve(profile), parent=path.resolve(os.tmpdir());
    if (path.dirname(absolute) === parent && path.basename(absolute).startsWith('aotms-support-test-'))
      fs.rmSync(absolute,{recursive:true,force:true,maxRetries:3,retryDelay:200});
  }
}
main().catch(error => { console.error(error.message); process.exitCode=1; });
