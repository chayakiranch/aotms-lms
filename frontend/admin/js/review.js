(() => {
  const $ = id => document.getElementById(id);
  const node = (tag, text = '', cls = '') => {
    const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n;
  };
  const button = (text, fn) => { const n = node('button', text); n.type = 'button'; n.onclick = async event => { if (n.getAttribute('aria-busy') === 'true') return; const result = fn(event); if (!result || typeof result.then !== 'function') return; n.setAttribute('aria-busy', 'true'); try { await result; } finally { n.removeAttribute('aria-busy'); } }; return n; };
  async function busyAction(control, task) {
    if (control.getAttribute('aria-busy') === 'true') return;
    control.setAttribute('aria-busy', 'true');
    try { await task(); } finally { control.removeAttribute('aria-busy'); }
  }
  async function api(path, options = {}) {
    const client = await window.studentAuthClient;
    const session = client && (await client.auth.getSession()).data.session;
    if (!session) { location.replace('/student/html/login.html'); throw new Error('Sign in required.'); }
    const timeoutSig = AbortSignal.timeout(20000);
    const signal = options.signal && AbortSignal.any ? AbortSignal.any([options.signal, timeoutSig]) : (options.signal || timeoutSig);
    const res = await fetch('/api/v1/' + path, { ...options, headers: {
      Authorization:'Bearer ' + session.access_token, ...(options.body ? {'Content-Type':'application/json'} : {})
    }, cache: 'no-store', signal });
    const data = await res.json();
    if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Request failed.');
    return data;
  }
  function avatar(name) {
    name = name || 'System';
    const n = node('span', name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase(), 'learner-avatar');
    n.style.setProperty('--avatar-hue', String([...name].reduce((a,c)=>a+c.charCodeAt(0),0)%360)); return n;
  }
  function identity(name, sub) {
    const box = node('div','','learner-identity'), label = node('div');
    label.append(node('strong',name || 'Student'),node('small',sub || '')); box.append(avatar(name),label); return box;
  }
  function row(values) {
    const tr = node('tr'); values.forEach(v=>tr.insertCell().append(v instanceof Node ? v : String(v))); return tr;
  }
  function relative(value) {
    if (!value) return '—';
    const m = Math.max(0,Math.floor((Date.now()-Date.parse(value))/60000));
    return m < 1 ? 'Just now' : m < 60 ? m+'m ago' : m < 1440 ? Math.floor(m/60)+'h ago' : m < 43200 ? Math.floor(m/1440)+'d ago' : new Date(value).toLocaleDateString();
  }
  const notice = $('notice'), more = $('more');
  let generation = 0, page = 1, filter = 'all', timer, listCtrl = null, hasLoaded = false;
  function nextSignal() {
    if (listCtrl) listCtrl.abort();
    listCtrl = new AbortController();
    return listCtrl.signal;
  }
  function tabs(entries, onChange) {
    $('filters').replaceChildren();
    entries.forEach(([key,label]) => {
      const b = button(label, () => {
        filter = key; page = 1;
        [...$('filters').children].forEach(t=>t.setAttribute('aria-pressed',String(t===b))); onChange();
      });
      b.setAttribute('aria-pressed',String(key===filter)); $('filters').append(b);
    });
  }
  async function load(path, render, append = false, empty = 'No records found.', onResult) {
    const current = ++generation;
    if (!hasLoaded) { notice.hidden = false; notice.textContent = 'Loading…'; }
    else if ($('rows').childElementCount) notice.hidden = true;
    more.disabled = true;
    try {
      const data = await api(path, { signal: nextSignal() });
      if (current !== generation) return;
      if (onResult) onResult(data);
      if (!append) $('rows').replaceChildren();
      data.items.forEach(item=> $('rows').append(render(item)));
      const count = $('rows').childElementCount;
      $('listing').hidden = count === 0; more.hidden = !data.hasMore;
      hasLoaded = true; notice.textContent = empty; notice.hidden = count > 0;
    } catch(e) { if (e?.name !== 'AbortError' && current === generation) { notice.textContent=e.message; notice.hidden=false; } }
    finally { if (current === generation) more.disabled = false; }
  }
  function next(fn) { more.onclick=()=>busyAction(more,()=>{ page++; return fn(true); }); }

  function grading() {
    const select = $('course-filter'), search = $('grading-search'), kind = $('grading-kind');
    const from = $('grading-from'), to = $('grading-to'), dialog = $('grading-dialog');
    const box = $('grading-detail'), initial = new URLSearchParams(location.search);
    const states = [['all','All results'],['passed','Passed'],['failed','Failed'],['timed-out','Timed out'],['canceled','Canceled']];
    const types = {quiz:'Quiz', exam:'Final exam', coding:'Coding task'};
    filter = states.some(([key])=>key===initial.get('status')) ? initial.get('status') : 'all';
    search.value=initial.get('q')||''; kind.value=initial.get('kind')||'';
    from.value=initial.get('from')||''; to.value=initial.get('to')||'';
    let selectedCourse=initial.get('course')||'', detailGeneration=0, entries=[], openId=null;
    if(selectedCourse) select.add(new Option('Selected course',selectedCourse,true,true));
    const date=value=>value?new Date(value).toLocaleString():'—';
    const day=(value,next=false)=>{const d=new Date(value+'T00:00:00');if(next)d.setDate(d.getDate()+1);return d.toISOString();};
    const title=value=>String(value||'—').replaceAll('-',' ').replace(/^./,c=>c.toUpperCase());
    function section(heading,pairs){const el=node('section','','mod-detail-section');el.append(node('h3',heading));const dl=node('dl','','mod-detail-grid');for(const [k,v] of pairs)dl.append(node('dt',k),node('dd',String(v??'—')));el.append(dl);return el;}
    function sync(){const p=new URLSearchParams();for(const [k,v] of [['status',filter==='all'?'':filter],['q',search.value.trim()],['course',selectedCourse],['kind',kind.value],['from',from.value],['to',to.value]])if(v)p.set(k,v);history.replaceState(null,'','grading.html'+(p.size?'?'+p:''));}
    function nextButton(){const index=entries.findIndex(r=>r.id===openId);$('grading-next').disabled=index<0||index>=entries.length-1;}
    async function showDetail(r) {
      const current=++detailGeneration;openId=r.id;nextButton();
      $('grading-title').textContent=r.lesson;$('grading-subtitle').textContent=`${types[r.kind]||r.kind} · ${r.course}`;
      box.replaceChildren(section('Result',[['Learner',`${r.student} (${r.email})`],['Status',title(r.state)],['Score',r.score==null?'Not scored':`${r.score}%`],['Submitted',date(r.submitted)],['Submission ID',r.id]]),node('div','','learner-event-skeleton'));
      if(!dialog.open)dialog.showModal();box.scrollTop=0;
      try {
        const d=await api('admin/grading/'+encodeURIComponent(r.id));if(current!==detailGeneration||!dialog.open)return;
        box.lastChild.remove();
        if(d.kind==='coding'){
          box.append(section('Execution summary',[['Language',d.language||'Unavailable'],['Tests passed',`${d.passed} / ${d.total}`]]));
          const code=node('section','','mod-detail-section');code.append(node('h3','Submitted code'),d.source?node('pre',d.source,'grading-code'):node('p','Source code was not recorded for this earlier submission.'));box.append(code);
          const checks=node('section','','mod-detail-section');checks.append(node('h3','Test results'));
          if(!d.tests)checks.append(node('p','Individual test results were not recorded for this earlier submission.'));
          else for(const test of d.tests){const card=node('div','','grading-question');card.append(node('strong',`Test ${test.number} · ${test.hidden?'Hidden':'Sample'} · ${test.passed?'Passed':'Failed'}`),node('p',test.status));for(const [label,value] of [['Output',test.stdout],['Error',test.stderr],['Compiler output',test.compilerOutput]])if(value)card.append(node('small',label),node('pre',value,'grading-code'));checks.append(card);}box.append(checks);
        } else {
          const duration=d.kind==='exam'&&d.started&&d.finished?Math.max(0,Math.round((Date.parse(d.finished)-Date.parse(d.started))/1000)):null;
          box.append(section('Attempt summary',[['Started',d.kind==='quiz'?'Unavailable':date(d.started)],['Finished',date(d.finished)],['Duration',duration==null?'—':`${Math.floor(duration/60)}m ${duration%60}s`],['Correct answers',`${d.correct??'—'} / ${d.total}`],['Passing score',d.passMark==null?'Unavailable':`${d.passMark}%`],['Attempts remaining',d.remaining??'Unlimited']]));
          const questions=node('section','','mod-detail-section');questions.append(node('h3','Question review'));
          if(!d.questions)questions.append(node('p','Question and answer snapshots were not recorded for this earlier submission.'));
          else d.questions.forEach((q,i)=>{const card=node('div','','grading-question'), answer=d.answers?.[i];card.append(node('strong',`${i+1}. ${q.text}`),node('p',`Selected: ${q.choices[answer]??'Unanswered'}`),node('p',`Correct: ${q.choices[q.correct]??'Unavailable'}`),node('small',answer===q.correct?'Correct':answer==null?'Unanswered':'Incorrect'));if(q.explanation)card.append(node('p',q.explanation));questions.append(card);});box.append(questions);
        }
        const historyBox=node('section','','mod-detail-section');historyBox.append(node('h3','Attempt history'));
        for(const h of d.history){const item=node('div','','learner-detail-row');item.append(node('span',date(h.date)),node('strong',`${title(h.state)} · ${h.score==null?'—':h.score+'%'}`));if(h.id!==r.id)item.append(button('Inspect',()=>showDetail({...r,id:h.id,submitted:h.date,state:h.state,score:h.score})));else item.append(node('small','Current'));historyBox.append(item);}box.append(historyBox);
      } catch(e){if(current===detailGeneration&&dialog.open){box.lastChild.remove();box.append(node('p',e.message),button('Retry',()=>showDetail(r)));}}
    }
    $('grading-close').onclick=()=>dialog.close();dialog.addEventListener('close',()=>{detailGeneration++;});
    $('grading-next').onclick=()=>{const i=entries.findIndex(r=>r.id===openId);if(i>=0&&entries[i+1])showDetail(entries[i+1]);};
    const run=(append=false)=>{
      if(from.value&&to.value&&from.value>to.value){generation++;listCtrl?.abort();notice.hidden=false;notice.textContent='From date must be on or before To date.';more.hidden=true;return;}
      sync();const q=new URLSearchParams({status:filter,course:selectedCourse,search:search.value.trim(),kind:kind.value,page});if(from.value)q.set('start',day(from.value));if(to.value)q.set('end',day(to.value,true));
      return load('admin/grading?'+q,r=>{const state=node('span',title(r.state),'course-status-badge');state.dataset.status=r.state==='passed'?'paid':['failed','timed-out'].includes(r.state)?'failed':'';const assignment=node('div');assignment.append(node('strong',r.lesson),node('small',r.course));const inspect=button('Inspect',()=>showDetail(r));inspect.className='grading-inspect';const tr=row([identity(r.student,r.email),assignment,types[r.kind]||r.kind,r.score==null?'—':`${r.score}%`,state,relative(r.submitted),inspect]);tr.className='learner-clickable-row';tr.onclick=e=>{if(!e.target.closest('button'))showDetail(r);};return tr;},append,filter==='all'?'No assessment results. Learner quiz, exam and coding submissions will appear here.':`No ${title(filter).toLowerCase()} results match these filters.`,data=>{
        entries=append?[...entries,...data.items]:data.items;const s=data.summary;for(const [id,value] of [['grade-total',s.total],['grade-passed',s.passed],['grade-failed',s.failed+s.timedOut],['grade-rate',s.passRate==null?'—':s.passRate+'%']])$(id).textContent=String(value);
        const count=filter==='all'?s.total:filter==='passed'?s.passed:filter==='failed'?s.failed:filter==='timed-out'?s.timedOut:s.canceled;$('grading-count').textContent=`${count} ${count===1?'result':'results'}`;nextButton();});
    };
    const reset=()=>{page=1;return run();};tabs(states,reset);
    select.onchange=()=>{selectedCourse=select.value;reset();};for(const input of [kind,from,to])input.onchange=reset;
    search.oninput=()=>{clearTimeout(timer);timer=setTimeout(reset,250);};
    $('grading-advanced').onclick=()=>{const el=$('grading-extra');el.hidden=!el.hidden;$('grading-advanced').setAttribute('aria-expanded',String(!el.hidden));};
    $('grading-clear').onclick=()=>{clearTimeout(timer);selectedCourse=select.value=search.value=kind.value=from.value=to.value='';filter='all';tabs(states,reset);reset();};
    $('grading-refresh').onclick=()=>busyAction($('grading-refresh'),reset);next(run);run();
    (async()=>{for(let p=1;p<=100;p++){const data=await api('admin/authoring/courses?'+new URLSearchParams({page:p}));for(const course of data.courses){const old=Array.from(select.options).find(o=>o.value===course.id);if(old)old.textContent=course.title;else select.add(new Option(course.title,course.id));}if(p*25>=data.total)break;}select.value=selectedCourse;})().catch(()=>{notice.hidden=false;notice.textContent='Could not load course filters. Refresh the page to retry.';});
  }

  function moderation() {
    filter='open';
    const kindSelect=$('moderation-kind'), course=$('moderation-course'), reason=$('moderation-reason'), search=$('moderation-search'), from=$('moderation-from'), to=$('moderation-to');
    const dialog=$('review-dialog'), contentBox=$('review-content-box');
    const labels={spam:'Spam',harassment:'Harassment',inappropriate:'Inappropriate language',misleading:'Misleading information',off_topic:'Irrelevant content',other:'Other'};
    const label=v=>v.charAt(0).toUpperCase()+v.slice(1);
    const date=v=>v?new Date(v).toLocaleString():'—';
    function section(title,pairs){const box=node('section','','mod-detail-section');box.append(node('h3',title));const dl=node('dl','','mod-detail-grid');for(const [key,value] of pairs)dl.append(node('dt',key),node('dd',String(value??'—')));box.append(dl);return box;}
    const badgeFor=value=>{const badge=node('span',label(value),'mod-status');badge.dataset.state=value;return badge;};
    function openModal(item){
      $('review-title').textContent='Report details';$('review-description').textContent=label(item.kind)+' · '+item.course;$('review-error').textContent='';
      const footer=$('moderation-panel-footer'), panelActions=$('moderation-panel-actions');panelActions.replaceChildren();footer.hidden=true;
      const original=node('section','','mod-detail-section');const top=node('div','','mod-detail-heading');top.append(node('h3','Reported content'),badgeFor(item.hidden?'hidden':item.contentAvailable?'visible':'unavailable'));original.append(top);
      const quote=node('div','','mod-content-preview');quote.append(node('p',item.content||'Content unavailable'),node('small',`${item.author||'Unknown author'} · ${date(item.postedAt)}`));original.append(quote);
      contentBox.replaceChildren(original,section('Report information',[['Reporter',item.reporter],['Reason',labels[item.reasonCategory]||item.reasonCategory||'Other'],['Reported',date(item.created)],['Status',label(item.state)],['Explanation',item.reason]]));
      if(item.resolvedAt)contentBox.append(section('Resolution',[['Reviewed by',item.resolvedBy],['Reviewed',date(item.resolvedAt)],['Note',item.note||'—']]));
      if(item.state==='open'||item.hidden){const notes=node('section','','mod-detail-section');notes.append(node('h3','Moderation note'));const note=node('textarea');note.placeholder='Add an optional note about your decision';note.maxLength=500;note.rows=4;note.setAttribute('aria-label','Moderation note');notes.append(note);contentBox.append(notes);
        const act=async action=>{const controls=[...panelActions.querySelectorAll('button')];controls.forEach(b=>b.disabled=true);try{await api('admin/moderation/'+item.id,{method:'POST',body:JSON.stringify({action,note:note.value.trim()})});dialog.close();page=1;run();}catch(e){$('review-error').textContent=e.message;}finally{controls.forEach(b=>b.disabled=false);}};
        if(item.state==='open')panelActions.append(button('Dismiss report',()=>act('dismiss')));
        if(item.hidden){const restore=button('Restore content',()=>act('restore'));restore.className='primary';panelActions.append(restore);}else if(item.contentAvailable){const hide=button('Hide content',()=>act('hide'));hide.className='mod-danger-action';panelActions.append(hide);}footer.hidden=false;
      }
      contentBox.scrollTop=0;dialog.showModal();$('review-cancel').focus();contentBox.scrollTop=0;
    }
    const run=(append=false)=>{
      if(from.value&&to.value&&from.value>to.value){notice.textContent='From date must be on or before To date.';notice.hidden=false;return;}
      const q=new URLSearchParams({state:filter,kind:kindSelect.value,page,course:course.value,reason:reason.value,search:search.value.trim()});if(from.value)q.set('start',from.value);if(to.value)q.set('end',to.value);
      return load('admin/moderation?'+q,r=>{const content=node('div','','mod-row-content');const preview=button(r.content||'Content unavailable',()=>openModal(r));preview.className='mod-preview-button';content.append(node('small',label(r.kind)+' · '+r.course,'mod-row-eyebrow'),preview);
        const why=node('span',labels[r.reasonCategory]||r.reason,'mod-reason');const reporter=node('div','','mod-reporter');reporter.append(node('strong',r.reporter),node('small',relative(r.created)));const outcome=node('div','','mod-row-outcome');outcome.append(badgeFor(r.state),node('span','›','mod-arrow'));const tr=node('div','','moderation-report-row');tr.append(content,why,reporter,outcome);tr.onclick=e=>{if(!e.target.closest('button'))openModal(r);};return tr;},append,filter==='open'?'No open reports. Learner reports appear here.':filter==='hidden'?'No hidden content.':'No resolved reports.',data=>{if(data.summary){for(const [id,key] of [['mod-open','open'],['mod-hidden','hidden'],['mod-dismissed','dismissed'],['mod-today','resolvedToday']])$(id).textContent=String(data.summary[key]);}});
    };
    tabs([['open','Open'],['resolved','Resolved'],['hidden','Hidden content']],()=>run());
    for(const control of [kindSelect,course,reason,from,to])control.onchange=()=>{page=1;run();};
    search.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{page=1;run();},250);};
    $('moderation-clear').onclick=()=>{clearTimeout(timer);kindSelect.value='all';course.value=reason.value=search.value=from.value=to.value='';page=1;run();};
    $('moderation-refresh').onclick=()=>busyAction($('moderation-refresh'),()=>{page=1;return run();});
    $('moderation-advanced').onclick=()=>{const panel=$('moderation-extra-filters');panel.hidden=!panel.hidden;$('moderation-advanced').setAttribute('aria-expanded',String(!panel.hidden));};
    $('review-cancel').onclick=()=>dialog.close();next(run);run();
    (async()=>{let p=1,data;do{data=await api('admin/authoring/courses?page='+p++);for(const item of data.courses)course.add(new Option(item.title,item.id));}while(data.courses.length&&(p-1)*25<data.total);})().catch(e=>{notice.textContent=e.message;notice.hidden=false;});
  }

  function audit() {
    const search=$('audit-search'), target=$('audit-target'), action=$('audit-action');
    const fromInput=$('audit-from'), toInput=$('audit-to');
    const dialog=$('audit-dialog');
    $('audit-close').onclick=()=>dialog.close();
    function isoDate(val, nextDay=false) {
      const d = new Date(val + 'T00:00:00');
      if (nextDay) d.setDate(d.getDate() + 1);
      return d.toISOString();
    }
    function inspectAudit(r) {
      const box = $('audit-detail');
      box.replaceChildren(node('h2', 'Audit entry details'));
      for (const [label, value] of [
        ['Action', r.action],
        ['Category', r.category],
        ['Performed by', r.actor],
        ['Target entity', r.target],
        ['Timestamp', new Date(r.time).toLocaleString()],
        ['Event ID', r.id]
      ]) {
        const p = node('p'); p.append(node('strong', label + ' · '), String(value)); box.append(p);
      }
      dialog.showModal();
    }
    function auditLoad(append=false) {
      const current=++generation, q=new URLSearchParams({page});
      if(filter!=='all') q.set('category',filter);
      if(search.value.trim()) q.set('search',search.value.trim());
      if(target.value.trim()) q.set('target',target.value.trim());
      if(action.value) q.set('action',action.value);
      if(fromInput.value && toInput.value && fromInput.value > toInput.value) {
        notice.textContent = 'Start date must be on or before end date.';
        notice.hidden = false;
        return;
      }
      if(fromInput.value) q.set('start', isoDate(fromInput.value, false));
      if(toInput.value) q.set('end', isoDate(toInput.value, true));
      if (!$('rows').childElementCount) { notice.hidden=false; notice.textContent='Loading audit events…'; }
      else notice.hidden=true;
      more.disabled=true;
      return api('admin/audit?'+q, { signal: nextSignal() }).then(data=>{
        if(current!==generation)return;
        if(!append)$('rows').replaceChildren();
        for(const r of data.events) {
          const inspectBtn = button(r.action, () => inspectAudit(r));
          inspectBtn.className = 'workspace-text-button';
          const actionCell = node('div');
          actionCell.append(inspectBtn, node('small', r.category));
          const time = node('time', new Date(r.time).toLocaleString());
          time.dateTime = r.time;
          $('rows').append(row([identity(r.actor, ''), actionCell, r.target, time]));
        }
        $('listing').hidden=data.total===0;
        more.hidden=$('rows').childElementCount>=data.total;
        $('audit-count').textContent=`${data.total} ${data.total===1?'record':'records'}`;
        notice.hidden=data.total>0; notice.textContent='No audit events found.';
      }).catch(e=>{if(e?.name !== 'AbortError' && current===generation){notice.textContent=e.message;notice.hidden=false;}})
        .finally(()=>{if(current===generation)more.disabled=false;});
    }
    tabs([['all','Everything']],()=>auditLoad());
    api('admin/audit/filters').then(data=>{
      const cats=[...new Set(data.actions.map(a=>a.category))];
      tabs([['all','Everything'],...cats.map(c=>[c,c])],()=>auditLoad());
      [...new Set(data.actions.map(a=>a.action))].forEach(a=>action.add(new Option(a,a)));
    }).catch(()=>{ notice.textContent='Could not load audit filters. Refresh to retry.'; notice.hidden=false; });
    search.oninput=target.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{page=1;auditLoad();},250);};
    [action, fromInput, toInput].forEach(ctrl => ctrl.onchange=()=>{page=1;auditLoad();});
    $('audit-refresh').onclick=()=>busyAction($('audit-refresh'),()=>{page=1;return auditLoad();});
    $('audit-clear').onclick=()=>{
      clearTimeout(timer);
      search.value=target.value=action.value=fromInput.value=toInput.value='';
      filter='all'; page=1;
      [...$('filters').children].forEach((tab,index)=>tab.setAttribute('aria-pressed',String(index===0)));
      auditLoad();
    };
    next(auditLoad); auditLoad();
  }
  const pageName=document.documentElement.dataset.page;
  if(pageName==='grading') grading(); else if(pageName==='moderation') moderation(); else audit();
})();
