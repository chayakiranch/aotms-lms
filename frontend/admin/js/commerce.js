(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, text = '', cls = '') => {
    const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n;
  };
  const link = (text, href) => { const n = el('a', text); n.href = href; return n; };
  const btn = (text, fn) => { const n = el('button', text); n.type = 'button'; n.onclick = async event => { if (n.getAttribute('aria-busy') === 'true') return; const result = fn(event); if (!result || typeof result.then !== 'function') return; n.setAttribute('aria-busy', 'true'); try { await result; } finally { n.removeAttribute('aria-busy'); } }; return n; };
  const date = v => v ? new Date(v.length === 10 ? v + 'T12:00:00' : v).toLocaleDateString(undefined, {dateStyle:'medium'}) : '—';
  const money = minor => new Intl.NumberFormat('en-IN', {style:'currency', currency:'INR'}).format((minor || 0) / 100);
  const badge = value => {
    const n = el('span', value, 'course-status-badge'); n.dataset.status = value.toLowerCase(); return n;
  };
  const busyAction=async(control,task)=>{if(control.getAttribute('aria-busy')==='true')return;control.setAttribute('aria-busy','true');try{await task();}finally{control.removeAttribute('aria-busy');}};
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
  function identity(name, email) {
    const box = el('div', '', 'learner-identity');
    const avatar = el('span', (name || 'Student').trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase(), 'learner-avatar');
    avatar.style.setProperty('--avatar-hue', String([...(name || '')].reduce((n,c)=>n+c.charCodeAt(0),0)%360));
    const label = el('div'); label.append(el('strong', name || 'Student'), el('small', email || ''));
    if (email) label.lastElementChild.title = email;
    box.append(avatar, label); return box;
  }
  function row(values) {
    const tr = el('tr');
    values.forEach(value => tr.insertCell().append(value instanceof Node ? value : String(value))); return tr;
  }
  const notice = $('notice'), search = $('search');
  let timer, generation = 0, listCtrl = null, hasLoaded = false;
  function nextSignal() {
    if (listCtrl) listCtrl.abort();
    listCtrl = new AbortController();
    return listCtrl.signal;
  }
  function error(message) { notice.textContent = message; notice.hidden = false; notice.dataset.state = 'error'; }

  function certificates() {
    let offset=0,direction='desc',certStatus='all',chosen,previewGeneration=0,currentPreview=null;
    const dialog=$('certificate-dialog'), previewDialog=$('certificate-preview-dialog'), course=$('certificate-course'), from=$('certificate-from'), to=$('certificate-to');
    $('close-preview').onclick=()=>{previewGeneration++;previewDialog.close();};
    function section(title,pairs){const box=el('section','','cert-detail-section');box.append(el('h3',title));const grid=el('dl','','cert-detail-grid');for(const [key,value] of pairs)grid.append(el('dt',key),el('dd',String(value??'—')));box.append(grid);return box;}
    function confirmStatus(rec){chosen=rec;const revoked=rec.status!=='Revoked';$('dialog-title').textContent=revoked?'Revoke certificate?':'Restore certificate?';$('dialog-description').textContent=revoked?'Public verification will show this certificate as revoked.':'The certificate will verify as valid again.';$('certificate-reason-label').hidden=!revoked;$('certificate-reason').required=revoked;$('certificate-reason').value='';$('dialog-status').textContent='';$('confirm-action').textContent=revoked?'Revoke certificate':'Restore certificate';$('confirm-action').className=revoked?'cert-danger-button':'primary';dialog.showModal();}
    async function previewCertificate(code){
      const generation=++previewGeneration, body=$('certificate-preview-body'), actions=$('certificate-panel-actions');currentPreview=code;
      $('certificate-preview-title').textContent='Certificate details';$('certificate-preview-subtitle').textContent=code;$('preview-status').textContent='';actions.replaceChildren();body.replaceChildren(el('div','','cert-preview-skeleton'),el('div','','cert-preview-skeleton'));
      if(!previewDialog.open)previewDialog.showModal();
      try{const rec=await api('admin/certificate-records/'+encodeURIComponent(code));if(generation!==previewGeneration||!previewDialog.open)return;
        $('certificate-preview-title').textContent=rec.course;$('certificate-preview-subtitle').textContent='Issued certificate';body.replaceChildren();
        const head=el('section','','cert-preview-section');const top=el('div','','cert-preview-caption');top.append(el('h3','Certificate preview'),badge(rec.status));head.append(top);
        if(rec.preview){const img=document.createElement('img');img.src='data:image/png;base64,'+rec.preview;img.alt='Certificate preview for '+rec.student;img.className='cert-preview-img';head.append(img);}body.append(head);
        body.append(section('Certificate information',[['Learner',rec.student],['Course',rec.course],['Serial number',rec.id],['Issued',date(rec.date)],['Status',rec.status],...(rec.revocationReason?[['Revocation reason',rec.revocationReason]]:[])]));
        const history=el('section','','cert-detail-section');history.append(el('h3','Status history'));const events=el('ul','','cert-history-list');for(const h of rec.history||[]){const line=el('li');line.append(el('strong',h.action),el('small',[h.actor,date(h.date)].filter(Boolean).join(' · ')));if(h.reason)line.append(el('p',h.reason));events.append(line);}history.append(events);body.append(history);
        const verify=link('Verify certificate ↗','/student/html/verify.html?code='+encodeURIComponent(rec.id));verify.target='_blank';verify.rel='noopener';verify.className='cert-verify-link';actions.append(verify);
        if(rec.status!=='Revoked'){const download=btn('Download PDF',async()=>{download.disabled=true; download.setAttribute('aria-busy', 'true');try{const client=await window.studentAuthClient;const session=(await client.auth.getSession()).data.session;const result=await fetch('/api/v1/admin/certificate-records/'+encodeURIComponent(code)+'/pdf',{headers:{Authorization:'Bearer '+session.access_token}});if(!result.ok)throw new Error('Certificate download unavailable.');const url=URL.createObjectURL(await result.blob());const a=link('',url);a.download=code+'.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){$('preview-status').textContent=e.message;}finally{download.disabled=false; download.removeAttribute('aria-busy');}});actions.append(download);}
        const status=btn(rec.status==='Revoked'?'Restore certificate':'Revoke certificate',()=>confirmStatus(rec));status.className=rec.status==='Revoked'?'primary':'cert-danger-button';actions.append(status);body.scrollTop=0;
      }catch(e){if(generation===previewGeneration){body.replaceChildren();$('preview-status').textContent=e.message;}}
    }
    async function load(append=false){
      if(from.value&&to.value&&from.value>to.value){error('From date must be on or before To date.');return;}
      const current=++generation;if(!append)offset=0;if(!hasLoaded){notice.hidden=false;notice.dataset.state='ready';notice.textContent='Loading certificates…';}else if($('rows').childElementCount)notice.hidden=true;$('more').disabled=true;
      const q=new URLSearchParams({search:search.value.trim(),status:certStatus,direction,offset,course:course.value});if(from.value)q.set('start',from.value);if(to.value)q.set('end',to.value);
      try{const result=await api('admin/certificate-directory?'+q,{signal:nextSignal()});if(current!==generation)return;
        if(result.summary){for(const [id,key] of [['cert-total','total'],['cert-valid','valid'],['cert-revoked','revoked']])$(id).textContent=String(result.summary[key]);} $('certificate-count').textContent=`${result.total} ${result.total===1?'certificate':'certificates'}`;
        if(!append)$('rows').replaceChildren();for(const c of result.items){const open=btn(c.id,()=>previewCertificate(c.id));open.className='cert-serial-button';const tr=row([identity(c.student,c.email),c.course,open,date(c.date),badge(c.status)]);tr.className='certificate-clickable-row';tr.onclick=e=>{if(!e.target.closest('button,a'))previewCertificate(c.id);};$('rows').append(tr);}offset+=result.items.length;hasLoaded=true;$('listing').hidden=!offset;$('more').hidden=!result.hasMore;notice.hidden=offset>0;notice.textContent='No certificates found.';
      }catch(e){if(e?.name!=='AbortError'&&current===generation)error(e.message);}finally{if(current===generation)$('more').disabled=false;}
    }
    document.querySelectorAll('[data-cert-status]').forEach(tab=>tab.onclick=()=>{certStatus=tab.dataset.certStatus;document.querySelectorAll('[data-cert-status]').forEach(t=>t.setAttribute('aria-pressed',String(t===tab)));load();});
    $('sort-issued').onclick=()=>{direction=direction==='desc'?'asc':'desc';$('sort-issued').textContent='Issued '+(direction==='desc'?'↓':'↑');load();};$('more').onclick=()=>busyAction($('more'),()=>load(true));$('cancel').onclick=()=>dialog.close();
    $('certificate-form').onsubmit=async e=>{e.preventDefault();$('confirm-action').disabled=true; $('confirm-action').setAttribute('aria-busy', 'true');try{await api('admin/certificates/'+encodeURIComponent(chosen.id),{method:'PATCH',body:JSON.stringify({revoked:chosen.status!=='Revoked',reason:$('certificate-reason').value.trim()})});dialog.close();await load();if(previewDialog.open&&currentPreview)await previewCertificate(currentPreview);}catch(err){$('dialog-status').textContent=err.message;}finally{$('confirm-action').disabled=false; $('confirm-action').removeAttribute('aria-busy');}};
    $('certificate-refresh').onclick=()=>busyAction($('certificate-refresh'),()=>load());$('certificate-filter-toggle').onclick=()=>{const pane=$('certificate-extra-filters');pane.hidden=!pane.hidden;$('certificate-filter-toggle').setAttribute('aria-expanded',String(!pane.hidden));};$('certificate-clear').onclick=()=>{clearTimeout(timer);course.value=from.value=to.value=search.value='';certStatus='all';document.querySelectorAll('[data-cert-status]').forEach(t=>t.setAttribute('aria-pressed',String(t.dataset.certStatus==='all')));load();};for(const input of [course,from,to])input.onchange=()=>load();search.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>load(),250);};
    api('admin/certificate-courses').then(items=>items.forEach(c=>course.add(new Option(c.title,c.id)))).catch(e=>error(e.message));load();
  }

  function orders() {
    let filter = '', page = 1, sortDirection = '';
    const dialog = $('order-dialog');
    const courseFilter = $('course-filter');
    const fromInput = $('order-from');
    const toInput = $('order-to');

    api('admin/payments/courses').then((courses) => {
      for (const c of courses) courseFilter.add(new Option(c.name, c.id));
    }).catch(() => {});

    const query = p => {
      const q = new URLSearchParams({search:search.value.trim(),page:p});
      if (filter === 'refund_request') q.set('refund_request', 'pending');
      else if (filter) q.set('status', filter);
      if (courseFilter.value) q.set('course', courseFilter.value);
      if (fromInput.value) q.set('start', fromInput.value);
      if (toInput.value) q.set('end', toInput.value);
      if (sortDirection) { q.set('sort','total'); q.set('direction',sortDirection); }
      return q;
    };
    let detailGeneration=0;
    function detailSection(title, pairs) {
      const section=el('section','','order-detail-section');section.append(el('h3',title));
      const grid=el('dl','','order-detail-grid');for(const [label,value] of pairs){grid.append(el('dt',label),el('dd',String(value ?? '—')));}section.append(grid);return section;
    }
    const timestamp=value=>value?new Date(value).toLocaleString(): '—';
    async function detail(id) {
      const current=++detailGeneration, box=$('order-detail');
      $('order-detail-title').textContent='Order '+id.slice(0,8).toUpperCase();
      box.replaceChildren(el('div','','order-detail-skeleton'),el('div','','order-detail-skeleton'),el('div','','order-detail-skeleton'));
      $('dialog-status').textContent='';dialog.showModal();
      try {const result=await api('admin/payments/'+id);if(current===detailGeneration&&dialog.open)renderDetail(result);}catch(e){if(current===detailGeneration){box.replaceChildren();$('dialog-status').textContent=e.message;}}
    }
    function renderDetail(o) {
      const box=$('order-detail');box.replaceChildren();
      const summary=el('div','','order-detail-summary');const heading=el('div');heading.append(el('small','Order total'),el('strong',money(o.amount)));summary.append(heading,badge(o.status));box.append(summary);
      box.append(detailSection('Order information', [['Order ID',o.id],['Learner',o.student||'Student'],['Email',o.email||'—'],['Course',o.course],['Access',o.access]]));
      box.append(detailSection('Payment information', [['Gateway',o.testMode?'Test payment':(o.gateway||'—')],['Created',timestamp(o.createdAt)],['Paid',timestamp(o.paidAt)],['Coupon',o.couponCode||'None'],['Discount',money(o.discountMinor||0)],['Total',money(o.amount)]]));
      if(o.refundRequest||o.refundReason)box.append(detailSection('Refund history',[['Request status',o.refundRequest?.status||'—'],['Request reason',o.refundRequest?.reason||'—'],['Requested',timestamp(o.refundRequest?.requestedAt)],['Review note',o.refundRequest?.reviewNote||'—'],['Refund reason',o.refundReason||'—'],['Refunded by',o.refundedBy||'—']]));
      if(['paid','refunded'].includes(o.status)) {
        const section=el('section','','order-detail-section');section.append(el('h3','Receipt'));
        const download=btn('Download order receipt',async()=>{
          download.disabled=true; download.setAttribute('aria-busy', 'true');try{const receipt=await api('admin/payments/'+o.id+'/invoice');const lines=[receipt.order.testMode?'AOTMS test payment receipt':receipt.documentType,'Order: '+o.id,'Course: '+o.course,'Amount: '+money(o.amount),'Status: '+o.status,'Paid: '+timestamp(o.paidAt)];const url=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/plain;charset=utf-8'}));const a=link('',url);a.download='order-'+o.id+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){$('dialog-status').textContent=e.message;}finally{download.disabled=false; download.removeAttribute('aria-busy');}});
        section.append(download);box.append(section);
      }
      if(o.refundAvailable){
        const section=el('section','','order-detail-section');section.append(el('h3','Refund and access'));section.append(el('p','A successful test refund ends the access granted by this order.','section-help'));
        const reason=el('textarea');reason.placeholder='Enter a refund or rejection reason';reason.maxLength=300;reason.setAttribute('aria-label','Refund review reason');section.append(reason);
        const actions=el('div','','order-refund-actions');
        const act=async reject=>{ if(!reason.value.trim()){$('dialog-status').textContent='Enter a reason.';return;}if(!confirm(reject?'Reject this refund request?':'Refund this test order and end its associated access?'))return;
          const buttons=[...actions.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
          try{const path='admin/payments/'+o.id+(reject?'/reject-refund-request':'/refund'+(o.refundRequest?.status==='pending'?'?approve_request=true':''));const updated=await api(path,{method:'POST',body:JSON.stringify({reason:reason.value.trim()})});renderDetail({...o,...updated});$('dialog-status').textContent='Order updated.';page=1;load();}catch(e){$('dialog-status').textContent=e.message;}finally{buttons.forEach(b=>b.disabled=false);}
        };const refund=btn(o.refundRequest?.status==='pending'?'Approve refund':'Refund test order',()=>act(false));refund.className='commerce-danger';actions.append(refund);if(o.refundRequest?.status==='pending')actions.append(btn('Reject request',()=>act(true)));section.append(actions);box.append(section);
      }
    }
    async function load(append = false, animateSort = false) {
      if (fromInput.value && toInput.value && fromInput.value > toInput.value) {
        error('Start date must be on or before end date.');
        return;
      }
      const current = ++generation; if (!hasLoaded) { notice.hidden = false; notice.dataset.state = 'ready'; notice.textContent = 'Loading orders…'; } else if ($('rows').childElementCount) notice.hidden = true; $('more').disabled = true;
      try {
        const result = await api('admin/payments?' + query(page), { signal: nextSignal() });
        if (current !== generation) return;
        if (result.summary) {
          $('orders-summary').hidden = false;
          $('ord-total').textContent = String(result.summary.orders);
          $('ord-pending').textContent = String(result.summary.pending);
          $('ord-attention').textContent = String(result.summary.attention);
          $('ord-collected').textContent = money(result.summary.collected);
        }
        const update = () => {
        if (!append) $('rows').replaceChildren();
        for (const o of result.items) {
          const open = btn(o.id.slice(0,8).toUpperCase(),()=>detail(o.id)); open.className = 'commerce-serial';
          open.setAttribute('aria-label', 'Open order ' + o.id.slice(0,8).toUpperCase());
          open.title = 'Open order ' + o.id;
          const amount = el('div', '', 'order-amount');
          amount.append(el('span', 'Total', 'order-mobile-field-label'), el('span', money(o.amount)));
          const statusWrap = el('div', '', 'row-actions');
          statusWrap.append(badge(o.status));
          if (o.refundRequest?.status === 'pending') {
            const reqBadge = badge('Refund req');
            reqBadge.dataset.status = 'pending';
            statusWrap.append(reqBadge);
          }
          const orderRow = row([open,identity(o.student,o.email),o.course,amount,o.status === 'refunded' ? money(o.amount) : 'None','Test',statusWrap,date(o.createdAt)]);
          orderRow.classList.add('order-clickable-row'); orderRow.dataset.motionKey = o.id;
          orderRow.addEventListener('click', event => {
            if (!event.target.closest('button, a, input, select, textarea')) detail(o.id);
          });
          $('rows').append(orderRow);
        }
        };
        if (animateSort && window.portalPolish) window.portalPolish.reorder($('rows'), update); else update();
        $('listing').hidden = !result.total; $('more').hidden = !result.hasNext; $('order-count').textContent = `${result.total} ${result.total===1?'order':'orders'}`;
        hasLoaded = true; notice.hidden = result.total > 0; notice.textContent = 'No orders found.';
      } catch (e) { if (e?.name !== 'AbortError' && current === generation) error(e.message); }
      finally { if (current === generation) $('more').disabled = false; }
    }
    $('order-filters').onsubmit = e => { e.preventDefault(); page = 1; load(); };
    $('sort-total').onclick = () => {
      sortDirection = sortDirection === 'asc' ? 'desc' : 'asc'; page = 1;
      const label = 'Total ' + (sortDirection === 'asc' ? '↑' : '↓');
      $('sort-total').textContent = $('mobile-sort-total').textContent = label; load(false, true);
    };
    $('mobile-sort-total').onclick = () => $('sort-total').click();
    document.querySelectorAll('[data-filter]').forEach(tab => tab.onclick = () => {
      filter = tab.dataset.filter; page = 1;
      document.querySelectorAll('[data-filter]').forEach(t=>t.setAttribute('aria-pressed',String(t===tab))); load();
    });
    [courseFilter, fromInput, toInput].forEach(ctrl => ctrl.onchange = () => { page = 1; load(); });
    search.oninput = () => { clearTimeout(timer); timer = setTimeout(()=>{page=1;load();},250); };
    $('more').onclick = () => busyAction($('more'), () => { page++; return load(true); });
    $('close-order').onclick = () => {detailGeneration++;dialog.close();};
    $('refresh-orders').onclick=()=>busyAction($('refresh-orders'),()=>{page=1;return load();});
    $('clear-order-filters').onclick=()=>{clearTimeout(timer);filter='';page=1;sortDirection='';search.value=courseFilter.value=fromInput.value=toInput.value='';$('sort-total').textContent=$('mobile-sort-total').textContent='Total ↕';document.querySelectorAll('[data-filter]').forEach(t=>t.setAttribute('aria-pressed',String(!t.dataset.filter)));load();};
    $('export').onclick = async () => {
      $('export').disabled = true; $('export').setAttribute('aria-busy', 'true');
      try {
        const all = [];
        for (let p=1; p<=10000; p++) {
          const result = await api('admin/payments?' + query(p)); all.push(...result.items);
          if (!result.hasNext) break;
        }
        const escape = v => {
          let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
          return '"' + s.replace(/"/g,'""') + '"';
        };
        const csv = [['Order','Learner','Email','Course','Amount INR','Status','Created'],...all.map(o=>[o.id,o.student,o.email,o.course,(o.amount/100).toFixed(2),o.status,o.createdAt])].map(r=>r.map(escape).join(',')).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
        const a = link('',''); a.href=url; a.download='orders.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
      } catch(e) { error(e.message); } finally { $('export').disabled = false; $('export').removeAttribute('aria-busy'); }
    };
    load();
  }
  if (document.documentElement.dataset.page === 'certificates') certificates(); else orders();
})();
