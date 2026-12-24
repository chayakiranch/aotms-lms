(() => {
  const $ = id => document.getElementById(id);
  const shell = window.AdminRebuildShell;
  const el = (tag, text = '', cls = '') => { const n=document.createElement(tag); n.textContent=text; if(cls)n.className=cls; return n; };
  const btn=(text,fn)=>{const n=el('button',text); n.type='button'; n.onclick=async event => { if (n.getAttribute('aria-busy') === 'true') return; const result = fn(event); if (!result || typeof result.then !== 'function') return; n.setAttribute('aria-busy', 'true'); try { await result; } finally { n.removeAttribute('aria-busy'); } }; return n;};
  const api=(path,method='GET',body)=>shell.api(path,{method,...(body?{body:JSON.stringify(body)}:{})});
  const coupons=document.documentElement.dataset.page==='coupons';
  let kind=coupons?'coupon':'plan', items=[], courses=[];
  const status=el('select'), search=el('input'), list=el('div'), tabs=el('div','','course-status-tabs');
  status.setAttribute('aria-label','Filter status');
  for(const [v,l] of [['all','All statuses'],['active','Active'],['inactive','Inactive'],['scheduled','Scheduled'],['expired','Expired']])status.add(new Option(l,v));
  search.type='search';search.placeholder='Search by name or code';search.setAttribute('aria-label',coupons?'Search coupons':'Search plans and bundles');
  const controls=el('div','','course-list-filters');const filters=el('div','','rebuild-inline-filters');filters.append(status,search);controls.append(tabs,filters);$('content').append(controls,list);
  $('description').textContent=coupons?'Create and manage course discount codes.':'Manage plan and bundle definitions.';
  const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  function state(item){return !item.active?'Inactive':item.expiresAt&&item.expiresAt<today()?'Expired':item.startsAt&&item.startsAt>today()?'Scheduled':'Active';}
  function input(label,name,value='',type='text',attrs={}){const w=el('label',label);const n=el('input');n.type=type;n.name=name;if(type==='checkbox')n.checked=Boolean(value);else n.value=value??'';Object.assign(n,attrs);w.append(n);return w;}
  function select(label,name,value,options){const w=el('label',label), n=el('select');n.name=name;for(const [v,l] of options)n.add(new Option(l,v,false,value===v));w.append(n);return w;}
  function edit(item={}){
    const fields=$('fields'), form=$('edit-form'); fields.replaceChildren(); $('dialog-title').textContent=item.id?'Edit '+kind:'New '+kind; $('form-error').textContent='';
    fields.append(input('Name','name',item.name,'text',{required:true,maxLength:120}),input('Code','code',item.code,'text',{required:true,maxLength:60,pattern:'[A-Za-z0-9_-]{1,60}'}),input('Active','active',item.active??true,'checkbox'));
    if(coupons){
      fields.append(input('Description','description',item.description,'text',{maxLength:200}),select('Discount type','discountType',item.discountType||'percent',[['percent','Percentage off'],['fixed','Fixed amount (INR)']]),input('Discount value','discount',item.discount??10,'number',{min:.01,max:10000000,step:.01,required:true}),input('Starts','startsAt',item.startsAt,'date'),input('Expires','expiresAt',item.expiresAt,'date'),input('Total uses (optional)','maxUses',item.maxUses,'number',{min:1,step:1}),input('Uses per learner','perUserLimit',item.perUserLimit??1,'number',{min:1,step:1,required:true}));
      const code=fields.querySelector('[name=code]');code.parentElement.append(btn('Generate code',()=>{code.value=crypto.randomUUID().slice(0,8).toUpperCase();}));
    }else{fields.append(input('Price (INR)','price',item.price??0,'number',{min:0,step:.01,required:true}));if(kind==='plan')fields.append(select('Interval','interval',item.interval||'month',[['month','Monthly'],['year','Yearly']]),input('Trial days','trialDays',item.trialDays??0,'number',{min:0,max:365}));}
    if(coupons||kind==='bundle'){const box=el('fieldset');box.append(el('legend',coupons?'Eligible courses (none selected applies to all)':'Courses'));for(const c of courses){const f=input(c.title||c.id,'courseIds',item.courseIds?.includes(c.id),'checkbox');f.querySelector('input').value=c.id;box.append(f);}fields.append(box);}
    if (coupons) {
      const group = (title, hint, names, extraClass = '') => {
        const section=el('section','','coupon-section '+extraClass);
        const heading=el('div','','coupon-section-heading');
        heading.append(el('h3',title),el('p',hint));
        const grid=el('div','','coupon-form-grid');
        for(const name of names){const control=fields.querySelector(`[name="${name}"]`);if(control)grid.append(control.closest('label'));}
        section.append(heading,grid);
        return section;
      };
      const identity=group('Coupon details','Choose a memorable code and an internal description.',['name','code','description']);
      const discount=group('Discount','Set the value learners receive at checkout.',['discountType','discount']);
      const scope=el('section','','coupon-section');
      const scopeHeading=el('div','','coupon-section-heading');scopeHeading.append(el('h3','Eligible courses'),el('p','Select specific courses, or leave every course unselected to include all courses.'));
      const courseOptions=fields.querySelector('fieldset');courseOptions.querySelector('legend').textContent='Courses';scope.append(scopeHeading,courseOptions);
      const limits=group('Availability and limits','Set the campaign dates and redemption allowances.',['startsAt','expiresAt','maxUses','perUserLimit']);
      const activation=group('Coupon status','Enable this coupon when it is ready for learners.',['active'],'coupon-activation');
      fields.replaceChildren(identity,discount,scope,limits,activation);
      const codeLabel=identity.querySelector('[name=code]').closest('label');codeLabel.classList.add('coupon-code-field');
      const codeRow=el('div','','coupon-code-row');codeRow.append(codeLabel.querySelector('input'),codeLabel.querySelector('button'));codeLabel.append(codeRow);
      identity.querySelector('[name=description]').closest('label').classList.add('coupon-full-field');
      const editorTitle=$('dialog-title');editorTitle.textContent=item.id?'Edit coupon':'New coupon';
      form.querySelector('[type=submit]').textContent=item.id?'Save changes':'Create coupon';
      fields.scrollTop=0;
    }
    form.onsubmit=async ev=>{ev.preventDefault();const save=form.querySelector('[type=submit]');save.disabled=true; save.setAttribute('aria-busy', 'true');try{const d=Object.fromEntries(new FormData(form));d.active=form.elements.active.checked;d.courseIds=[...form.querySelectorAll('[name=courseIds]:checked')].map(n=>n.value);for(const k of ['price','discount','trialDays','perUserLimit'])if(k in d)d[k]=Number(d[k]);if(coupons){d.maxUses=d.maxUses?Number(d.maxUses):null;d.startsAt=d.startsAt||null;d.expiresAt=d.expiresAt||null;}await api('admin/commerce/'+kind+(item.id?'/'+item.id:''),item.id?'PUT':'POST',d);$('edit-dialog').close();await reload();}catch(e){$('form-error').textContent=e.message;}finally{save.disabled=false; save.removeAttribute('aria-busy');}};
    $('edit-dialog').showModal();
  }
  function render(){list.replaceChildren();const found=items.filter(i=>(status.value==='all'||state(i).toLowerCase()===status.value)&&`${i.name} ${i.code}`.toLowerCase().includes(search.value.trim().toLowerCase()));$('message').textContent=found.length?'':items.length?'No records match these filters.':`No ${kind} records yet.`;if(!found.length)return;const wrap=el('div','','course-list-table-wrap'), table=el('table','','course-list-table');const head=table.createTHead().insertRow();for(const title of coupons?['Code / Name','Status','Discount','Scope','Expires','Uses','']:['Code / Name','Status','Price',''])head.append(el('th',title));const body=table.createTBody();for(const i of found){const id=el('div');id.append(el('strong',i.code.toUpperCase()),el('small',i.name));const st=el('span',state(i),'course-status-badge');st.dataset.status=state(i)==='Active'?'paid':'archived';const cells=coupons?[id,st,i.discountType==='fixed'?'₹'+i.discount:i.discount+'%',i.courseIds?.length?`${i.courseIds.length} courses`:'All courses',i.expiresAt||'No expiry',`${i.redemptionCount||0}${i.maxUses?' / '+i.maxUses:''}`,btn('Edit',()=>edit(i))]:[id,st,'₹'+i.price,btn('Edit',()=>edit(i))];const tr=body.insertRow();for(const v of cells)tr.insertCell().append(v instanceof Node?v:String(v));}wrap.append(table);list.append(wrap);}
  let generation=0, coursesReady=false, listReady=false, courseLoad=null, courseFailure=null;
  const updateCreate=()=>{$('create').disabled=!(coursesReady&&listReady);};
  const retry=btn('Retry',()=>initialize());
  retry.hidden=true;
  $('message').after(retry);
  async function reload(){
    const current=++generation, requestedKind=kind;
    listReady=false; updateCreate(); retry.hidden=true;
    items=[]; list.replaceChildren(); $('message').textContent='Loading '+requestedKind+' records…';
    try {
      const result=await api('admin/commerce/'+requestedKind);
      if(current!==generation)return;
      items=result; listReady=true; render();
    } catch(error) {
      if(current!==generation)return;
      $('message').textContent=error.message; retry.hidden=false;
    } finally {
      if(current===generation){
        updateCreate();
        if(courseFailure){retry.hidden=false;if(listReady)$('message').textContent='Courses could not be loaded. '+courseFailure.message;}
      }
    }
  }
  $('cancel').onclick=()=>$('edit-dialog').close();if($('coupon-close'))$('coupon-close').onclick=()=>$('edit-dialog').close();$('create').textContent=coupons?'New coupon':'New '+kind;$('create').onclick=()=>edit();$('create').hidden=false;$('create').disabled=true;status.onchange=search.oninput=render;
  if(!coupons)for(const k of ['plan','bundle']){
    const tab=btn(k,()=>{
      if(kind===k)return;
      kind=k; $('create').textContent='New '+kind;
      for(const other of tabs.children)other.setAttribute('aria-pressed',String(other===tab));
      return reload();
    });
    tab.setAttribute('aria-pressed',String(k===kind)); tabs.append(tab);
  }
  const loadCourses=()=>{
    if(coursesReady)return Promise.resolve();
    if(courseLoad)return courseLoad;
    courseFailure=null;
    courseLoad=(async()=>{
      let page=1,result; const loaded=[];
      do {result=await api('admin/authoring/courses?page='+page++);loaded.push(...result.courses);}
      while(result.courses.length&&loaded.length<result.total);
      courses=loaded; coursesReady=true;
    })().catch(error=>{courseFailure=error;throw error;}).finally(()=>{courseLoad=null;});
    return courseLoad;
  };
  async function initialize(){
    retry.hidden=true;
    let courseError;
    await Promise.all([reload(),loadCourses().catch(error=>{courseError=error;})]);
    if(courseError)$('message').textContent='Courses could not be loaded. '+courseError.message;
    updateCreate();
    if(!coursesReady||!listReady)retry.hidden=false;
  }
  const dialog=$('edit-dialog');
  let outside=false;
  const isOutside=event=>{
    const r=dialog.getBoundingClientRect();
    return event.target===dialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom);
  };
  dialog.addEventListener('pointerdown',event=>{outside=isOutside(event);});
  dialog.addEventListener('click',event=>{if(outside&&isOutside(event))dialog.close();outside=false;});
  initialize();
})();
