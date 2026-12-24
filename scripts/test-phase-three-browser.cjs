// Isolated browser fixture. No application account or live data is used.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const root = path.resolve(__dirname,'..');
const edge = process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
const server = http.createServer((req,res)=>{
  if (req.url === '/landing-polish.js' || req.url === '/landing-polish.css') {
    const file = req.url.endsWith('.js') ? 'frontend/student/js/landing-polish.js' : 'frontend/student/css/landing-polish.css';
    res.writeHead(200,{'Content-Type':req.url.endsWith('.js')?'text/javascript':'text/css'}).end(fs.readFileSync(path.join(root,file)));
  } else if (req.url === '/landing') {
    res.writeHead(200,{'Content-Type':'text/html'}).end(
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<link rel="stylesheet" href="/landing-polish.css"><body class="landing"><main id="view">' +
      '<div class="stage" style="position:relative;width:500px;height:160px"><div class="actions"><a class="action primary" href="#">Explore</a></div></div>' +
      '<div class="study-card" style="width:200px;height:100px">Course card</div></main>' +
      '<script defer src="/landing-polish.js"></script>');
  } else if (req.url === '/phase-three.js') {
    res.writeHead(200,{'Content-Type':'text/javascript'}).end(fs.readFileSync(path.join(root,'frontend/admin/js/phase-three.js')));
  } else if (req.url === '/phase-three.css') {
    res.writeHead(200,{'Content-Type':'text/css'}).end(fs.readFileSync(path.join(root,'frontend/admin/css/phase-three.css')));
  } else {
    res.writeHead(200,{'Content-Type':'text/html'}).end(
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<link rel="stylesheet" href="/phase-three.css"><div id="rte-editor" contenteditable="true">Course description for testing</div>' +
      '<script defer src="/phase-three.js"></script>');
  }
});
async function main() {
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'lms-phase3-'));
  let browser, ws;
  try {
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    browser=spawn(edge,['--headless=new','--no-first-run','--disable-background-networking',
      '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
    const active=path.join(profile,'DevToolsActivePort');
    for(let i=0;i<100&&!fs.existsSync(active);i++)await wait(100);
    assert.ok(fs.existsSync(active),'Browser failed to start');
    const port=fs.readFileSync(active,'utf8').split(/\r?\n/)[0];
    const page=await (await fetch('http://127.0.0.1:'+port+'/json/new?about:blank',{method:'PUT'})).json();
    ws=new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
    let id=0; const pending=new Map();
    ws.onmessage=({data})=>{const m=JSON.parse(data);if(!pending.has(m.id))return;
      const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);};
    const call=(method,params={})=>new Promise((resolve,reject)=>{
      const n=++id;
      const timer=setTimeout(()=>{pending.delete(n);reject(Error('Timed out: '+method));},10000);
      pending.set(n,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
      ws.send(JSON.stringify({id:n,method,params}));});
    const evaluate=async expression=>{
      const r=await call('Runtime.evaluate',{expression,returnByValue:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;
    };
    const key=async (key,code,modifiers=0)=> {
      const vk=key==='Tab'?9:key==='Enter'?13:key.toUpperCase().charCodeAt(0);
      await call('Input.dispatchKeyEvent',{type:'keyDown',key,code,modifiers,windowsVirtualKeyCode:vk,
        ...(key==='Enter' ? {text:'\r',unmodifiedText:'\r'} : {}),
        ...(key==='a' && modifiers===2 ? {commands:['selectAll']} : {})});
      await call('Input.dispatchKeyEvent',{type:'keyUp',key,code,modifiers,windowsVirtualKeyCode:vk});
    };
    await call('Page.bringToFront');
    await call('Emulation.setFocusEmulationEnabled',{enabled:true});
    for(const width of [320,768,1280]) {
      console.log('Checking width',width);
      await call('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width===320});
      await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/?width='+width});
      for(let i=0;i<100;i++){
        try {if(await evaluate("!!document.querySelector('.selection-format-toolbar')"))break;} catch {}
        await wait(30);
      }
      await evaluate("document.querySelector('#rte-editor').focus()");
      await key('a','KeyA',2);
      await wait(100);
      const state=await evaluate(`(() => {const t=document.querySelector('.selection-format-toolbar'),r=t.getBoundingClientRect();
        return {selected:getSelection().toString().length,visible:!t.hidden,left:r.left,right:r.right};})()`);
      assert.ok(state.selected>0 && state.visible && state.left>=0 && state.right<=width,JSON.stringify(state));
      await key('Tab','Tab');
      assert.equal(await evaluate("document.activeElement.textContent"),'Bold');
      await key('Enter','Enter');
      const formatted=await evaluate("document.querySelector('#rte-editor').innerHTML");
      assert.match(formatted,/<(b|strong)>/i,'Editor after Enter: '+formatted);
    }
    console.log('Formatting selection and keyboard checks passed at 320, 768 and 1280px.');
    await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/landing'});
    for(let i=0;i<100;i++){
      try {if(await evaluate("!!document.querySelector('.landing-magnetic')"))break;} catch {}
      await wait(30);
    }
    const point=await evaluate("(() => {const r=document.querySelector('.study-card').getBoundingClientRect();return {x:r.left+20,y:r.top+20};})()");
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await wait(100);
    assert.ok(await evaluate("document.querySelector('.study-card').classList.contains('spotlight-active')"));
    const button=await evaluate("(() => {const r=document.querySelector('.action').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()");
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',...button});
    await wait(100);
    assert.ok(await evaluate("!!document.querySelector('.action').style.getPropertyValue('--mag-x')"));
    await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await wait(100);
    assert.ok(await evaluate("!document.querySelector('.action').style.getPropertyValue('--mag-x')"));
    console.log('Landing spotlight, magnetic CTA and reduced-motion checks passed.');
  } finally {
    ws?.close();browser?.kill();server.close();
    await wait(500);fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;server.close();});
