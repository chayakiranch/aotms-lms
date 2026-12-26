// Browser navigation regression test using only local synthetic data.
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
const courses = Array.from({length:5}, (_, i) => ({id:'course-' + i, title:'Test course ' + i,
  active:true, lessonCount:10, completedCount:i + 1, lastViewedLessonId:'lesson-' + i,
  nextLessonId:'next-' + i, nextLessonTitle:'Next lesson ' + i}));
const goalDay = offset => {
  const date = new Date(); date.setDate(date.getDate() + offset);
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
};
const goals = Array.from({length:6}, (_, i) => ({courseId:'course-' + i, lessonId:'lesson-' + i,
  title:'Test goal ' + i, courseTitle:'Test course', day:goalDay([0,0,1,-1,1,0][i]), minutes:10, completed:i === 0}));
const achievements = [
  {kind:'certificate',title:'Test certificate',subtitle:'Certificate earned',date:goalDay(0),href:'verify.html?code=test'},
  {kind:'milestone',title:'Passed test assessment',subtitle:'Test course',date:goalDay(-1),href:'learning.html?course=course-0'},
  {kind:'milestone',title:'Completed 7 lessons',subtitle:'Learning milestone',href:'my-courses.html'}
];
const planMonday = new Date();
planMonday.setDate(planMonday.getDate() - (planMonday.getDay()+6)%7);
const planDate = offset => {
  const date = new Date(planMonday);
  date.setDate(date.getDate()+offset);
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
};
const fixturePlan = {
  today:goalDay(0), currentWeek:planDate(0), firstWeek:planDate(-7), lastWeek:planDate(14),
  preferences:{days:[0,2,4],minutes:25},
  sessions:['completed','missed','scheduled','today'].map((status,i)=>({
    id:'session-'+i, lessonId:'lesson-'+i, title:i===1?'A longer lesson title for programming beginners':'Test lesson '+i,
    day:planDate(i), minutes:10+i*5, kind:'learn', status
  }))
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const send = (type, body) => { res.writeHead(200, {'Content-Type':type,
    'Content-Security-Policy':"default-src 'self' data: blob: 'unsafe-inline'; connect-src 'self'"}); res.end(body); };
  if (url.pathname === '/seed') return send('text/html', `<script>
    sessionStorage.setItem('aotmsStudentId', ${JSON.stringify(user.id)});
    sessionStorage.setItem('aotmsStudentName', ${JSON.stringify(account.name)});
    sessionStorage.setItem('aotmsStudentPhoto', ${JSON.stringify(account.photo)});
    location.replace('/student/html/my-courses.html');</script>`);
  if (url.pathname === '/student/js/auth-client.js') return send('text/javascript', `
    window.studentPortalContext=Promise.resolve({preview:false});
    window.studentAuthClient=Promise.resolve({auth:{getSession:async()=>({data:{session:${JSON.stringify({user, access_token:'fixture'})}}}),onAuthStateChange:()=>{}}});`);
  if (url.pathname.startsWith('/api/')) {
    const data = url.pathname === '/api/v1/auth/session' ? user :
      ['/api/v1/me/account','/api/v1/admin/account'].includes(url.pathname) ? account :
      url.pathname === '/api/v1/me/dashboard/courses' ? courses :
      url.pathname === '/api/v1/me/courses' ? courses :
      url.pathname === '/api/v1/me/dashboard/goals' ? {goals, completedCount:1, totalCount:6} :
      url.pathname === '/api/v1/me/dashboard/certificates' ? {count:1,typeCount:1,achievements} :
      url.pathname.startsWith('/api/v1/me/study-plans/') ? fixturePlan :
      url.pathname === '/api/v1/me/dashboard/activity' ? (() => {
        const period=url.searchParams.get('period'), minutes=period==='week'?60:30;
        return {totalMinutes:minutes, days:Array.from({length:7},(_,i)=>({date:goalDay(i-3),label:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i],minutes:i===3?minutes:0}))};
      })() :
      url.pathname === '/api/v1/admin/dashboard/pending-actions' ? {items:[],totalPending:0} :
      url.pathname === '/api/v1/support/notifications' ? [{id:'s1',label:'Support reply',ticketId:1,time:new Date().toISOString()}] : [];
    return setTimeout(() => send('application/json', JSON.stringify(data)), 30);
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'aotms-navigation-test-'));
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
      const id=++sequence;
      const timeout=setTimeout(() => { pending.delete(id); reject(Error('DevTools timed out: ' + method)); }, 10000);
      pending.set(id,{resolve:value=>{clearTimeout(timeout);resolve(value);},reject:error=>{clearTimeout(timeout);reject(error);}});
      ws.send(JSON.stringify({id,method,params}));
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
    await call('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:base + '/seed'});
    await waitFor("!!document.querySelector('.student-nav [data-nav-key=overview]') && !document.documentElement.hasAttribute('data-session-pending')");
    const student = await evaluate("({groups:[...document.querySelectorAll('.nav-group-label')].map(e=>e.textContent),active:document.querySelector('.student-nav [aria-current=page]')?.dataset.navKey,icons:document.querySelectorAll('.student-nav .nav-icon svg').length,crumb:!!document.querySelector('.portal-top-breadcrumb a')})");
    assert.deepEqual(student.groups,['Learning','Achievements','Account']);
    assert.equal(student.active,'my-courses'); assert.ok(student.icons>=9 && student.crumb);
    await waitFor("document.querySelector('.student-nav .nav-icon svg.portal-icon')?.getBBox().width>0");
    assert.ok(await evaluate("document.querySelector('.student-nav [data-nav-key=overview] use').getAttribute('href').endsWith('#layout-dashboard')"));
    await evaluate("document.querySelector('#profileButton').click()");
    await waitFor("document.querySelectorAll('.profile-course-row').length===3");
    assert.ok(await evaluate("document.querySelector('[data-profile-course-total]').textContent==='5' && document.querySelector('[data-profile-lesson-total]').textContent==='15' && !document.querySelector('[data-profile-view-all]').hidden"));
    assert.ok(await evaluate("document.querySelectorAll('#profilePanel [data-account-icon] svg').length>=5"));
    for (const width of [1920,1366,1024,768,430,390,360]) {
      await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:false});
      assert.ok(await evaluate("(()=>{const r=document.querySelector('#profilePanel').getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight})()"),'Student account menu at '+width);
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await call('Page.navigate',{url:base + '/student/html/dashboard.html'});
    await waitFor("document.querySelectorAll('[data-dashboard-courses] .dashboard-course-card').length===3");
    await waitFor("document.querySelector('#activityComparison')?.hidden===false && document.querySelectorAll('#dashboardAchievementsList .achievement-entry').length===3");
    assert.ok(await evaluate("document.querySelector('#activityComparison').textContent.includes('more than last week') && document.querySelectorAll('#dashboardActivityBars .chart-day').length===7"));
    assert.ok(await evaluate("(()=>{const slot=document.querySelector('.chart-bar-slot'),bar=document.querySelector('.chart-day .active-bar');return slot.getBoundingClientRect().height>80 && bar.getBoundingClientRect().height>2 && !!document.querySelector('.chart-today')})()"));
    assert.ok(await evaluate("document.querySelectorAll('#dashboardAchievementsList .achievement-entry:not([hidden])').length===2 && !!document.querySelector('#dashboardAchievementsList time')"));
    await evaluate("document.querySelector('#moreAchievements').click()");
    assert.ok(await evaluate("document.querySelectorAll('#dashboardAchievementsList .achievement-entry:not([hidden])').length===3 && document.querySelector('#moreAchievements').textContent==='Less'"));
    await evaluate("document.querySelector('#moreAchievements').click();document.querySelector('[data-activity-period=month]').click()");
    await waitFor("document.querySelector('[data-activity-period=month]').getAttribute('aria-pressed')==='true' && document.querySelector('#activityHours').textContent==='30'");
    await evaluate("document.querySelector('[data-activity-period=week]').click()");
    await waitFor("document.querySelector('#activityHours').textContent==='1'");
    assert.ok(await evaluate("document.querySelectorAll('.dashboard-course-featured').length===1 && document.querySelectorAll('.dashboard-course-compact').length===2 && document.querySelector('.dashboard-course-featured').href.includes('lessonId=next-0')"));
    for (const width of [1920,1366,1024,768,430,390,360,320]) {
      await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:false});
      assert.ok(await evaluate("(()=>{const list=document.querySelector('[data-dashboard-courses]');return list.scrollWidth<=list.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth+1})()"),'Dashboard course layout at '+width);
      assert.ok(await evaluate("['#studyActivityPanel','#recentAchievementsPanel'].every(s=>{const p=document.querySelector(s);return p.scrollWidth<=p.clientWidth+1})"),'Activity and achievements layout at '+width);
      assert.ok(await evaluate(`(()=>{
        const main=document.querySelector('.dashboard-overview'), style=getComputedStyle(main);
        const available=main.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
        const columns=el=>getComputedStyle(el).gridTemplateColumns.trim().split(/\\s+/).length;
        const cards=[...main.querySelectorAll('.stat-card')].map(el=>el.getBoundingClientRect());
        const pairedEdges=[...main.querySelectorAll('.dashboard-grid')].every(grid=>{
          if (available<700) return getComputedStyle(grid).alignItems!=='stretch';
          const [a,b]=[...grid.children].map(el=>el.getBoundingClientRect());
          return Math.abs(a.top-b.top)<=1 && (grid.classList.contains('lower-grid') || Math.abs(a.bottom-b.bottom)<=1);
        });
        const achievements=main.querySelector('#recentAchievementsPanel');
        const list=achievements.querySelector('.achievement-list').getBoundingClientRect();
        const link=achievements.querySelector('.panel-heading .text-link').getBoundingClientRect();
        const compact=getComputedStyle(achievements).alignSelf==='start'
          && link.top>=list.bottom-1 && achievements.getBoundingClientRect().bottom-link.bottom<35;
        return columns(main.querySelector('.stat-grid'))===(available>=760?4:2)
          && columns(main.querySelector('.welcome-panel'))===(available>=620?2:1)
          && [...main.querySelectorAll('.dashboard-grid')].every(el=>columns(el)===(available>=700?2:1))
          && pairedEdges && compact && Math.max(...cards.map(r=>r.height))-Math.min(...cards.map(r=>r.height))<=1;
      })()`),'Dashboard responsive grid at '+width);
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
    await waitFor("!!document.querySelector('#showAllDashboardGoals:not([hidden])')");
    assert.ok(await evaluate("document.querySelector('#showAllDashboardGoals').textContent==='More' && document.querySelectorAll('#dashboardGoals .goal-row').length===4"));
    assert.ok(await evaluate("document.querySelector('#dashboardGoalProgress').getAttribute('aria-valuenow')==='17' && [...document.querySelectorAll('#dashboardGoals .goal-group h3')].map(e=>e.textContent).join(',')==='Today,Earlier this week,Upcoming'"));
    assert.ok(await evaluate("getComputedStyle(document.querySelector('#showAllDashboardGoals'),'::after').maskImage!=='none'"));
    await evaluate("document.querySelector('#showAllDashboardGoals').click()");
    assert.ok(await evaluate("document.querySelector('#showAllDashboardGoals').textContent==='Less' && document.querySelector('#showAllDashboardGoals').getAttribute('aria-expanded')==='true' && document.querySelectorAll('#dashboardGoals .goal-row').length===6"));
    assert.ok(await evaluate("[...document.querySelectorAll('#dashboardGoals .goal-group h3')].some(e=>e.textContent==='Completed')"));
    await evaluate("document.querySelector('#showAllDashboardGoals').click()");
    assert.ok(await evaluate("document.querySelector('#showAllDashboardGoals').textContent==='More' && document.querySelectorAll('#dashboardGoals .goal-row').length===4"));
    await waitFor("document.querySelector('#notificationButton')?.dataset.notificationCount==='1' && !!document.querySelector('[data-nav-key=support] .nav-alert-count')");
    const studentPin = await evaluate("document.querySelector('#sidebarPin').getAttribute('aria-pressed')");
    await evaluate("document.querySelector('#sidebarPin').click()");
    assert.notEqual(await evaluate("document.querySelector('#sidebarPin').getAttribute('aria-pressed')"),studentPin);
    await evaluate("document.querySelector('#sidebarPin').click()");
    await call('Emulation.setDeviceMetricsOverride',{width:1024,height:768,deviceScaleFactor:1,mobile:false});
    for (let i=0;i<2;i++) {
      assert.ok(await evaluate(`(()=>{
        const main=document.querySelector('.dashboard-overview'), s=getComputedStyle(main);
        const width=main.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight);
        return getComputedStyle(main.querySelector('.stat-grid')).gridTemplateColumns.trim().split(/\\s+/).length===(width>=760?4:2)
          && getComputedStyle(main.querySelector('.dashboard-grid')).gridTemplateColumns.trim().split(/\\s+/).length===(width>=700?2:1);
      })()`),'Dashboard grid with sidebar state '+i);
      await evaluate("document.querySelector('#sidebarPin').click()");
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}))");
    await waitFor("!document.querySelector('#siteSearchPanel').hidden");
    await evaluate("document.querySelector('#siteSearchInput').value='support';document.querySelector('#siteSearchInput').dispatchEvent(new Event('input',{bubbles:true}))");
    await waitFor("document.querySelector('#siteSearchResults').textContent.includes('Support Center')");
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await call('Page.navigate',{url:base + '/student/html/study-planner.html'});
    await waitFor("document.querySelectorAll('.plan-session').length===4");
    for (const width of [1920,1366,1240,1024,768,430,390,360,320]) {
      await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
      assert.ok(await evaluate(`(()=>{
        const rows=[...document.querySelectorAll('.plan-session')];
        return document.documentElement.scrollWidth<=innerWidth+1 && rows.every(row=>{
          const rect=row.getBoundingClientRect();
          const parts=[...row.children].map(el=>el.getBoundingClientRect());
          return parts.every(r=>r.left>=rect.left-1 && r.right<=rect.right+1 && r.bottom<=rect.bottom+1)
            && parts.every((a,i)=>parts.slice(i+1).every(b=>
              Math.min(a.right,b.right)-Math.max(a.left,b.left)<=1 ||
              Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=1));
        });
      })()`),'Study session cards at '+width);
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:base + '/admin/html/learners.html?view=activity'});
    await waitFor("!!document.querySelector('#adminGlobalSearchBtn') && !!document.querySelector('.student-nav [data-nav-key=learner-log]')");
    const admin = await evaluate("({groups:[...document.querySelectorAll('.nav-group-label')].map(e=>e.textContent),active:document.querySelector('.student-nav [aria-current=page]')?.dataset.navKey,icons:document.querySelectorAll('.student-nav .nav-icon svg').length,crumb:!!document.querySelector('.portal-top-breadcrumb a')})");
    assert.deepEqual(admin.groups,['Academics','People','Commerce','Operations','System']);
    assert.equal(admin.active,'learner-log'); assert.ok(admin.icons>=13 && admin.crumb);
    await waitFor("document.querySelector('.student-nav [data-nav-key=learner-log] svg.portal-icon')?.getBBox().width>0");
    assert.ok(await evaluate("document.querySelector('.student-nav [data-nav-key=learner-log] use').getAttribute('href').endsWith('#list-ordered')"));
    if (await evaluate("document.querySelector('#sidebarPin').getAttribute('aria-pressed')!=='true'")) {
      await evaluate("document.querySelector('#sidebarPin').click()");
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1437,height:922,deviceScaleFactor:1,mobile:false});
    assert.ok(await evaluate(`(()=>{
      const button=document.querySelector('#adminSidebarSignout'), r=button.getBoundingClientRect();
      const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return r.height>=34 && r.top>=0 && r.bottom<=innerHeight && innerHeight-r.bottom<=20
        && (hit===button || button.contains(hit));
    })()`),'Pinned admin Sign out is visible and clickable at the bottom');
    for (const height of [1200,1001,901,820,781,780,768,600,461,460,360,320,280]) {
      await call('Emulation.setDeviceMetricsOverride',{width:1366,height,deviceScaleFactor:1,mobile:false});
      assert.ok(await evaluate(`(()=>{
        const side=document.querySelector('#studentSidebar'), nav=side.querySelector('.student-nav');
        const signout=side.querySelector('.student-signout').getBoundingClientRect();
        const links=[...nav.querySelectorAll('a,button')].filter(el=>el.getClientRects().length);
        const navRect=nav.getBoundingClientRect(), previous=nav.scrollTop;
        nav.scrollTop=nav.scrollHeight;
        const last=links.at(-1)?.getBoundingClientRect();
        nav.scrollTop=previous;
        return links.length===14 && getComputedStyle(nav).overflowY==='auto' && signout.bottom<=innerHeight+1
          && navRect.bottom<=signout.top+1 && last && last.bottom<=navRect.bottom+1;
      })()`),'Admin sidebar fits at height '+height);
    }
    await evaluate("document.querySelector('#sidebarPin').click()");
    await call('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
    await waitFor("document.querySelector('#adminNotifyBtn')?.dataset.notificationCount==='1' && !!document.querySelector('[data-nav-key=support] .nav-alert-count')");
    const adminPin = await evaluate("document.querySelector('#sidebarPin').getAttribute('aria-pressed')");
    await evaluate("document.querySelector('#sidebarPin').click()");
    assert.notEqual(await evaluate("document.querySelector('#sidebarPin').getAttribute('aria-pressed')"),adminPin);
    await evaluate("document.querySelector('#sidebarPin').click()");
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}))");
    await waitFor("!document.querySelector('#adminGlobalSearchPanel').hidden");
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await evaluate("document.querySelector('#adminProfileBtn').click()");
    await waitFor("!document.querySelector('#adminProfilePanel').hidden");
    assert.ok(await evaluate("!!document.querySelector('#adminProfilePanel a[href$=\"#security\"]') && document.querySelectorAll('#adminProfilePanel [data-account-icon] svg').length>=8"));
    for (const width of [1920,1366,1024,768,430,390,360]) {
      await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:false});
      assert.ok(await evaluate("(()=>{const r=document.querySelector('#adminProfilePanel').getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight})()"),'Admin account menu at '+width);
    }
    await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    for (const width of [1920,1366,1024,768,430,390,360]) {
      await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
      assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'Admin overflow at '+width);
      await evaluate("document.documentElement.dataset.theme='dark'");
      assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'Dark admin overflow at '+width);
    }
    for (const page of ['/student/html/my-courses.html','/admin/html/learners.html?view=activity']) {
      await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
      await call('Page.navigate',{url:base + page});
      await waitFor("!!document.querySelector('#sidebarToggle') && !!document.querySelector('.nav-group-label')");
      await evaluate("document.querySelector('#sidebarToggle').click()");
      await waitFor("document.querySelector('#sidebarToggle').getAttribute('aria-expanded')==='true'");
      assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
      if (page.startsWith('/admin/')) {
        assert.ok(await evaluate("document.querySelectorAll('.student-nav [data-nav-key]').length===14 && !!document.querySelector('.student-nav [data-nav-key=orders]')"));
        assert.ok(await evaluate("getComputedStyle(document.querySelector('.student-nav')).overflowY==='auto'"));
      }
      await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
      await waitFor("document.querySelector('#sidebarToggle').getAttribute('aria-expanded')==='false'");
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
    await call('Page.navigate',{url:base + '/student/html/index.html#about'});
    await waitFor("!!document.querySelector('.site-header [data-landing-section=about]')");
    for (const width of [1920,1366,1024,851,850,768,560,430,390,360,320]) {
      await call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
      assert.ok(await evaluate(`(()=>{
        const h=document.querySelector('.site-header'), brand=h.querySelector('.brand').getBoundingClientRect();
        const actions=h.querySelector('.header-actions').getBoundingClientRect();
        const nav=h.querySelector('.public-nav'), menu=h.querySelector('.mobile-menu');
        const end=(innerWidth<=850?menu:nav).getBoundingClientRect();
        return brand.left>=0 && brand.right<=actions.left+1 && actions.right<=innerWidth+1
          && end.right<=innerWidth+1 && getComputedStyle(innerWidth<=850?menu:nav).display!=='none';
      })()`),'Landing header fits at '+width);
    }
    await evaluate("document.querySelector('.mobile-menu summary').click();document.querySelector('.mobile-menu [data-landing-section=courses]').click()");
    await waitFor("location.hash==='#courses' && document.querySelector('.mobile-menu [data-landing-section=courses]').getAttribute('aria-current')==='location'");
    assert.ok(await evaluate("!document.querySelector('.mobile-menu').open"));
    await evaluate("document.querySelector('.mobile-menu [data-landing-section=home]').click()");
    await waitFor("location.hash==='' && window.scrollY<2");
    await evaluate("document.querySelector('.mobile-menu summary').click();document.querySelector('.mobile-menu [data-landing-section=about]').click()");
    await waitFor("location.hash==='#about' && document.querySelector('.mobile-menu [data-landing-section=about]').getAttribute('aria-current')==='location'");
    assert.ok(await evaluate("Math.abs(document.querySelector('.site-header').getBoundingClientRect().top)<2"));
    console.log('PASS: portal navigation and responsive landing header.');
  } finally {
    ws?.close();
    if (browser) { browser.kill(); await delay(1000); }
    server.close();
    const resolved=path.resolve(profile), temp=path.resolve(os.tmpdir());
    if (path.dirname(resolved) === temp && path.basename(resolved).startsWith('aotms-navigation-test-')) {
      try { fs.rmSync(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:200}); } catch {}
    }
  }
}
main().catch(error => { console.error(error.message); process.exitCode=1; });
