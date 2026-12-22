function communityReportButton(course, kind, target) {
  const trigger=document.createElement('button');trigger.type='button';trigger.className='btn btn-outline';trigger.textContent='Report';
  trigger.addEventListener('click',()=>{
    const dialog=document.createElement('dialog');dialog.className='community-report-dialog';dialog.setAttribute('aria-label','Report content');
    const form=document.createElement('form');const title=document.createElement('h2');title.textContent='Report '+kind;
    const label=document.createElement('label');label.textContent='Reason';const select=document.createElement('select');
    for(const [value,text] of [['spam','Spam'],['harassment','Harassment'],['inappropriate','Inappropriate language'],['misleading','Misleading information'],['off_topic','Irrelevant content'],['other','Other']])select.append(new Option(text,value));label.append(select);
    const details=document.createElement('label');details.textContent='Additional details (optional)';const text=document.createElement('textarea');text.maxLength=500;text.rows=3;details.append(text);
    const status=document.createElement('p');status.setAttribute('role','status');const actions=document.createElement('div');actions.className='community-report-actions';const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';cancel.className='btn btn-outline';const submit=document.createElement('button');submit.type='submit';submit.textContent='Submit report';submit.className='btn btn-primary';actions.append(cancel,submit);form.append(title,label,details,status,actions);dialog.append(form);document.body.append(dialog);
    cancel.onclick=()=>dialog.close();dialog.addEventListener('close',()=>{dialog.remove();trigger.focus();});
    form.onsubmit=async event=>{event.preventDefault();submit.disabled=true; submit.setAttribute('aria-busy', 'true');try{await courseApi.request('courses/'+encodeURIComponent(course)+'/community/reports',{signedIn:true,method:'POST',body:{kind,target:String(target),category:select.value,reason:text.value.trim()||select.selectedOptions[0].textContent}});trigger.textContent='Reported';trigger.disabled=true;dialog.close();}catch(error){status.textContent=error.message;}finally{submit.disabled=false; submit.removeAttribute('aria-busy');}};
    dialog.showModal();
  });return trigger;
}
