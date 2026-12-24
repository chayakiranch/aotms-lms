// Offline layout audit. Scripts are removed from fixtures to avoid authentication
// and data requests. Dynamic content still requires authenticated manual QA.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const vm = require('node:vm');
const {spawn} = require('node:child_process');
const root = path.resolve(__dirname, '../frontend');
const chrome = process.env.CHROME_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-layout-'));
const ctx = {window:{}};
vm.runInNewContext(fs.readFileSync(path.join(root,'shared/js/portal-skeleton-templates.js'),'utf8'),ctx);
const mime = {'.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.woff2':'font/woff2'};
const server = http.createServer((req,res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
    const file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end(); return;
    }
    let data = fs.readFileSync(file);
    if (file.endsWith('.html')) {
      let html = data.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
        .replace(/\sdata-(?:session-pending|progressive-session|requires-student)(?:="[^"]*")?/g,'')
        .replace(/<\/html>/i,'</html>');
      data = Buffer.from(html);
    }
    res.writeHead(200, {'Content-Type':mime[path.extname(file)] || 'text/html; charset=utf-8',
      'Content-Security-Policy':"default-src 'self' data:; script-src 'none'; style-src 'self' 'unsafe-inline' https:; img-src 'self' data:; font-src 'self' data:; connect-src 'none'"});
    res.end(data);
  } catch { res.writeHead(500).end(); }
});
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
async function main() {
  if (!fs.existsSync(chrome)) throw Error('Browser not found. Set CHROME_PATH to a Chromium executable.');
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const port = server.address().port;
  const browser = spawn(chrome,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--disable-extensions','--remote-debugging-port=0',
    '--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let ws;
  try {
    const active = path.join(profile,'DevToolsActivePort');
    for (let i=0; i<100 && !fs.existsSync(active); i++) await delay(100);
    if (!fs.existsSync(active)) throw Error('Chrome did not start');
    const debugPort = fs.readFileSync(active,'utf8').split(/\r?\n/)[0];
    const page = await (await fetch('http://127.0.0.1:'+debugPort+'/json/new?about:blank',{method:'PUT'})).json();
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve,reject) => {ws.onopen=resolve; ws.onerror=reject;});
    let id=0;
    const pending = new Map();
    ws.onmessage = ({data}) => {
      const message=JSON.parse(data);
      if (pending.has(message.id)) {
        const {resolve,reject}=pending.get(message.id); pending.delete(message.id);
        message.error ? reject(Error(message.error.message)) : resolve(message.result);
      }
    };
    const call = (method,params={}) => new Promise((resolve,reject) => {
      const n=++id; pending.set(n,{resolve,reject}); ws.send(JSON.stringify({id:n,method,params}));
    });
    const evaluate = async expression => {
      const result = await call('Runtime.evaluate',{expression,returnByValue:true});
      if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
      return result.result.value;
    };
    await call('Page.enable');
    const reports=[];
    for (const portal of ['student','admin']) {
      const files=fs.readdirSync(path.join(root,portal,'html')).filter(f=>f.endsWith('.html'));
      for (const width of [320,390,768,1024,1280]) {
        await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
        await call('Emulation.setTouchEmulationEnabled',{enabled:width<=768});
        for (const file of files) {
          const url='http://127.0.0.1:'+port+'/'+portal+'/html/'+file;
          await call('Page.navigate',{url});
          let ready=false;
          for (let i=0;i<80;i++) {
            try { ready=await evaluate('location.href === '+JSON.stringify(url)+' && document.readyState === "complete"'); } catch {}
            if (ready) break;
            await delay(25);
          }
          if (!ready) {reports.push({portal,file,width,error:'load timeout'}); continue;}
          const kinds = await evaluate(`Array.from(document.querySelectorAll('.portal-layout-skeleton[data-skeleton-kind]')).map(e=>e.dataset.skeletonKind)`);
          const markup = kinds.map(kind=>ctx.window.portalSkeletonTemplates.build(kind,file.replace('.html','')));
          for (const theme of ['light','dark']) {
            const result=await evaluate(`(() => {
              document.documentElement.dataset.theme=${JSON.stringify(theme)};
              const skeletons=[...document.querySelectorAll('.portal-layout-skeleton[data-skeleton-kind]')];
              skeletons.forEach((e,i)=>{e.innerHTML=${JSON.stringify(markup)}[i];e.dataset.active='true';});
              const width=document.documentElement.clientWidth;
              const overflow=[...document.querySelectorAll('body *')].filter(e=>{
                const r=e.getBoundingClientRect();
                if (!r.width || r.right<=width+2 || r.left>=width || getComputedStyle(e).position==='fixed') return false;
                for(let p=e.parentElement;p && p!==document.body;p=p.parentElement) {
                  if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return false;
                }
                return true;
              }).slice(0,8).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,75),right:Math.round(e.getBoundingClientRect().right)}));
              const dialogs=[];
              for (const dialog of document.querySelectorAll('dialog:not([open])')) {
                try {
                  dialog.showModal();
                  const r=dialog.getBoundingClientRect();
                  if (r.width && (r.left < -2 || r.right > width+2 || r.height > innerHeight+2)) {
                    dialogs.push({id:dialog.id,cls:dialog.className,width:Math.round(r.width),height:Math.round(r.height)});
                  }
                  dialog.close();
                } catch {}
              }
              return {scroll:document.documentElement.scrollWidth,overflow,dialogs};
            })()`);
            if (result.scroll>width+2 || result.overflow.length || result.dialogs.length) reports.push({portal,file,width,theme,...result});
          }
        }
      }
    }
    const out=path.join(__dirname,'../docs/responsive-audit.json');
    fs.writeFileSync(out,JSON.stringify({scope:'Static offline markup, skeletons and native dialogs; no application scripts or data',widths:[320,390,768,1024,1280],themes:['light','dark'],findings:reports},null,2));
    console.log('Audit complete. Findings:',reports.length,'Report:',out);
  } finally {
    ws?.close(); browser.kill(); server.close();
    await delay(500);
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;server.close();});

