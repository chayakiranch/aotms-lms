// Local, isolated browser measurements. External services are deliberately blocked.
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), http=require('node:http');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'../frontend');
const edge=process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp',
  '.avif':'image/avif','.woff2':'font/woff2','.json':'application/json','.glb':'model/gltf-binary'};
const server=http.createServer((req,res)=>{
  try {
    const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    const file=path.resolve(root,'.'+pathname);
    if (!file.startsWith(root+path.sep) || pathname.includes('/assets/certificates/') ||
        !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404,{'Content-Type':'application/json'}).end('{}');return;
    }
    res.writeHead(200,{'Content-Type':types[path.extname(file)] || 'application/octet-stream',
      'Content-Security-Policy':"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'self' blob:"});
    fs.createReadStream(file).pipe(res);
  } catch {res.writeHead(500).end();}
});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function main(){
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'lms-perf-'));
  let browser,ws;
  try {
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    browser=spawn(edge,['--headless=new','--no-first-run','--disable-background-networking','--disable-webgl','--disable-extensions',
      '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
    const active=path.join(profile,'DevToolsActivePort');
    for(let i=0;i<100&&!fs.existsSync(active);i++)await wait(100);
    if(!fs.existsSync(active))throw Error('Browser failed to start');
    const port=fs.readFileSync(active,'utf8').split(/\r?\n/)[0];
    const page=await (await fetch('http://127.0.0.1:'+port+'/json/new?about:blank',{method:'PUT'})).json();
    ws=new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
    let id=0;const pending=new Map();
    ws.onmessage=({data})=>{const m=JSON.parse(data);if(!pending.has(m.id))return;
      const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);
      m.error?p.reject(Error(m.error.message)):p.resolve(m.result);};
    const call=(method,params={})=>new Promise((resolve,reject)=>{
      const n=++id,timer=setTimeout(()=>{pending.delete(n);reject(Error(method+' timed out'));},20000);
      pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));});
    const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
    await call('Page.enable');
    await call('Page.bringToFront');
    await call('Page.addScriptToEvaluateOnNewDocument',{source:`
      window.auditMetrics={cls:0,lcp:null,shifts:[]};
      try {
        new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput){
          window.auditMetrics.cls+=e.value;
          if(e.value>.005)window.auditMetrics.shifts.push({value:Number(e.value.toFixed(4)),
            nodes:(e.sources||[]).map(s=>s.node?.tagName+'.'+String(s.node?.className||'').split(' ')[0]).slice(0,5)});
        }})
          .observe({type:'layout-shift',buffered:true});
        new PerformanceObserver(list=>{for(const e of list.getEntries())window.auditMetrics.lcp=e.startTime;})
          .observe({type:'largest-contentful-paint',buffered:true});
      } catch {}
    `});
    const results=[];
    for(const width of [390,1280]){
      await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
      for(const file of ['index.html','courses.html','login.html','signup.html']){
        console.log('Measuring',file,width);
        const url='http://127.0.0.1:'+server.address().port+'/student/html/'+file;
        await call('Page.navigate',{url});
        let ready=false;
        for(let i=0;i<200;i++){
          try{ready=await evaluate('location.href==='+JSON.stringify(url)+' && document.readyState==="complete"');}catch{}
          if(ready)break;await wait(50);
        }
        if(!ready){results.push({file,width,error:'load timeout'});continue;}
        await wait(1500);
        const data=await evaluate(`(() => {
          const nav=performance.getEntriesByType('navigation')[0], resources=performance.getEntriesByType('resource');
          const visible=e=>!!e.getClientRects().length && getComputedStyle(e).visibility!=='hidden';
          const unnamed=[...document.querySelectorAll('button,input:not([type=hidden]),select,textarea,a[href]')]
            .filter(e=>visible(e)&&!e.disabled)
            .filter(e=>!(e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')||
              e.labels?.length||e.textContent.trim()||e.getAttribute('title')||
              e.querySelector('img[alt]:not([alt=""]),svg[aria-label]')))
            .slice(0,15).map(e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(e.className&&typeof e.className==='string'?'.'+e.className.split(' ')[0]:''));
          return {domReadyMs:Math.round(nav.domContentLoadedEventEnd),loadMs:Math.round(nav.loadEventEnd),
            lcpMs:window.auditMetrics.lcp===null?null:Math.round(window.auditMetrics.lcp),
            cls:Number(window.auditMetrics.cls.toFixed(4)),resources:resources.length,
            scrollWidth:document.documentElement.scrollWidth,unnamedControls:unnamed,shifts:window.auditMetrics.shifts};
        })()`);
        results.push({file,width,...data});
      }
    }
    const output={scope:'Local headless browser, cold first navigation then shared cache; external services and WebGL disabled, no login. CLS observed for 1.5s after load; heuristic control names.',results};
    fs.writeFileSync(path.join(root,'../docs/public-performance-audit.json'),JSON.stringify(output,null,2));
    console.log(JSON.stringify(results,null,2));
  } finally {
    ws?.close();browser?.kill();server.close();await wait(500);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;server.close();});
