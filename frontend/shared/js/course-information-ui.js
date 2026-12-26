function enhanceInformationPage(page, course, preview, source = course) {
  const main=page.querySelector('main');
  main.classList.add('course-information-template');
  const intro=page.querySelector('.python-intro');
  const facts=intro.querySelector('.python-facts');
  const lessons=(course.curriculum || []).flatMap(module=>module.lessons || []);
  const minutes=lessons.reduce((sum,lesson)=>sum+(Number(lesson.minutes)||0),0);
  facts.replaceChildren(...[course.level || course.facts?.[0],informationLanguage(course.language),lessons.length ? lessons.length+(lessons.length===1?' lesson':' lessons'):'',minutes ? Math.floor(minutes/60)+'h '+minutes%60+'m':''].filter(Boolean).map(text=>courseNode('li',text)));
  if(source.publishedAt){
    const updated=courseNode('li','Updated '+new Date(source.publishedAt).toLocaleDateString(undefined,{month:'short',year:'numeric'}));
    facts.append(updated);
  }
  const summary=page.querySelector('.course-audience-summary');
  if(summary)intro.append(summary);
  const category=source.categories?.[0];
  if(category){const crumbs=intro.querySelector('nav');const link=courseNode('a',category.name);link.href='courses.html?category='+encodeURIComponent(category.id);crumbs.insertBefore(link,crumbs.lastElementChild);}
  const content=page.querySelector('.python-content');
  const description=content.querySelector('#courseDescription');
  const outcomes=content.querySelector('#pythonOutcomes');
  const curriculum=content.querySelector('#pythonCurriculum');
  const requirements=content.querySelector('#pythonRequirements');
  const audience=content.querySelector('#pythonAudience');
  const jumps=content.querySelector('.python-jumps');
  const sections=[['What you will learn',outcomes],['About this course',description],['Curriculum',curriculum],['Requirements',requirements],['Who this course is for',audience]];
  for(const [,section] of sections) if(section) content.append(section);
  if(description) {
    description.querySelector('h2').textContent='About this course';
    const plain=description.querySelector('[data-course-description]');
    if(plain && course.description && !course.descriptionBlocks.length){
      const formatted=courseNode('div');
      if(/<[a-zA-Z][^>]*>/.test(course.description)){
        formatted.innerHTML=course.description;
      }else{
        let list=null, code=null;
        for(const line of course.description.split(/\r?\n/)){
          if(line.startsWith('```')){
            if(code){code=null;}else{code=courseNode('code');const pre=courseNode('pre');pre.append(code);formatted.append(pre);}
            continue;
          }
          if(code){code.append(line+'\n');continue;}
          const heading=/^(#{1,3})\s+(.+)$/.exec(line);
          const item=/^([-*]|\d+\.)\s+(.+)$/.exec(line);
          if(item){
            const type=/\d/.test(item[1])?'ol':'ul';
            if(!list || list.localName!==type){list=courseNode(type);formatted.append(list);}
            list.append(courseInlineText(courseNode('li'),item[2]));continue;
          }
          list=null;
          const imgMatch=/^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line.trim());
          if(imgMatch){const img=document.createElement('img');img.src=imgMatch[2];img.alt=imgMatch[1]||'Course illustration';img.style.maxWidth='100%';img.style.borderRadius='8px';formatted.append(img);continue;}
          if(line.trim())formatted.append(courseInlineText(courseNode(heading?'h'+Math.min(4,heading[1].length+2):'p'),heading?heading[2]:line));
        }
      }
      plain.replaceWith(formatted);
    }else if(!plain && source.description && /<[a-zA-Z][^>]*>/.test(source.description)){
      const h2=description.querySelector('h2');
      const formatted=courseNode('div');
      formatted.innerHTML=source.description;
      description.replaceChildren(...(h2?[h2,formatted]:[formatted]));
    }
  }
  if(curriculum) curriculum.querySelector('h2').textContent='Curriculum';
  const review=courseNode('section','','information-reviews');
  review.id='courseReviews';review.append(courseNode('h2','Reviews'),courseNode('p',preview?'Reviews appear on the published course.':'Loading reviews…','information-review-status'));
  content.append(review);
  jumps.replaceChildren();
  for(const [label,section] of [['Overview',outcomes?.hidden?description:outcomes],['Curriculum',curriculum],['Requirements',requirements],['Reviews',review]]){
    if(!section || section.hidden)continue;
    const link=courseNode('a',label);link.href='#'+section.id;
    link.addEventListener('click',event=>{
      event.preventDefault();
      section.scrollIntoView({block:'start',behavior:'auto'});
      for(const item of jumps.querySelectorAll('a'))item.removeAttribute('aria-current');
      link.setAttribute('aria-current','location');
    });
    jumps.append(link);
  }
  content.prepend(jumps);
  const oldTopic=content.querySelector('[data-course-section="topics"]');
  if(oldTopic)oldTopic.remove();
  if(preview){
    for(const link of curriculum?.querySelectorAll('a[href*="learning.html"]')||[]){
      const url=new URL(link.getAttribute('href'),location.href);
      url.searchParams.delete('preview');url.searchParams.set('adminPreview','1');link.href=url.href;
    }
  }
  const price=page.querySelector('#courseAccessPrice');
  if(course.compareAtPrice>course.price && course.price>0){
    const previous=courseNode('del',coursePriceFormatter.format(course.compareAtPrice),'information-compare-price');
    price.append(previous);
  }
  if(!preview && course.access==='paid' && course.enrollment==='open'){
    const coupon=courseNode('a','Apply a coupon at checkout','information-coupon-link');
    coupon.href='checkout.html?course='+encodeURIComponent(slug);
    const start=page.querySelector('#courseStart');
    const syncCoupon=()=>{coupon.hidden=start.hidden || !['Buy course','Log in to buy'].includes(start.textContent);};
    new MutationObserver(syncCoupon).observe(start,{attributes:true,childList:true,subtree:true,characterData:true});syncCoupon();
    page.querySelector('.course-share-row')?.before(coupon);
  }
  const cover=page.querySelector('.python-cover');
  const coverImg=cover.querySelector('img');
  if(coverImg && (source.coverPosition || course.coverPosition)){
    coverImg.style.objectPosition = source.coverPosition || course.coverPosition;
  }
  if(!coverImg){
    cover.replaceChildren(courseNode('span','AOTMS / COURSE'),courseNode('strong',course.title));
  }
  const includes=page.querySelector('.python-access [data-python-includes]');
  if(includes){
    const counts={};for(const lesson of lessons){const type=lesson.type||'lesson';counts[type]=(counts[type]||0)+1;}
    const labels={
      video:['Video','Videos'],article:['Article','Articles'],pdf:['Document','Documents'],
      quiz:['Quiz','Quizzes'],exam:['Exam','Exams'],code:['Coding exercise','Coding exercises'],lesson:['Lesson','Lessons']
    };
    includes.replaceChildren(...Object.entries(counts).map(([kind,count])=>{
      const pair=labels[kind]||[kind,kind];
      return courseNode('li',count+' '+(count===1?pair[0]:pair[1]));
    }));
    if(course.completion?.certificate)includes.append(courseNode('li','Certificate on completion'));
    includes.parentElement.hidden=!includes.childElementCount;
    if(includes.childElementCount){
      const overview=courseNode('section','','information-includes');overview.append(courseNode('h2','This course includes'),includes.cloneNode(true));outcomes.after(overview);
    }
  }
  addInformationSections(page,course,source,preview);
  installCoursePreview(page,source,preview);
  if(!preview){
    const start=page.querySelector('#courseStart');
    const mobile=courseNode('div','','information-mobile-purchase');
    const price=courseNode('strong',course.price>0?coursePriceFormatter.format(course.price):'Free');
    const button=courseNode('button','Continue','btn btn-primary');button.type='button';button.addEventListener('click',()=>start.click());
    mobile.append(price,button);main.append(mobile);
    const sync=()=>{mobile.hidden=start.hidden||!start.textContent.trim();button.textContent=start.textContent;};
    new MutationObserver(sync).observe(start,{attributes:true,childList:true,subtree:true,characterData:true});sync();
  }
}
function reviewStars(rating) {
  const stars=courseNode('span','★'.repeat(rating)+'☆'.repeat(5-rating),'information-review-stars');
  stars.setAttribute('aria-label',rating+' out of 5 stars');return stars;
}
function reviewReport(root,courseId,item) {
  const dialog=courseNode('dialog','','information-review-report');
  enableCourseDialogDismiss(dialog);
  const form=document.createElement('form');form.className='information-report-form';
  const heading=courseNode('h2','Report review');heading.id='reviewReportTitle';dialog.setAttribute('aria-labelledby',heading.id);
  const category=document.createElement('select');category.setAttribute('aria-label','Report reason');
  for(const [value,label] of [['spam','Spam'],['harassment','Harassment'],['inappropriate','Inappropriate content'],['misleading','Misleading information'],['off_topic','Off topic'],['other','Other']])category.add(new Option(label,value));
  const reason=document.createElement('textarea');reason.required=true;reason.maxLength=500;reason.placeholder='Tell us why you are reporting this review';reason.setAttribute('aria-label','Report details');
  const feedback=courseNode('p');feedback.setAttribute('role','status');
  const cancel=courseNode('button','Cancel','btn btn-outline');cancel.type='button';cancel.addEventListener('click',()=>dialog.close());
  const submit=courseNode('button','Submit report','btn btn-primary');form.append(heading,category,reason,feedback,cancel,submit);
  dialog.append(form);root.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.addEventListener('submit',async event=>{event.preventDefault();submit.disabled=true; submit.setAttribute('aria-busy', 'true');try{
    await courseApi.request('courses/'+encodeURIComponent(courseId)+'/community/reports',{method:'POST',signedIn:true,body:{kind:'review',target:item.id,reason:reason.value,category:category.value}});
    feedback.textContent='Report submitted.';reason.disabled=true;category.disabled=true;
  }catch(error){feedback.textContent=error.message;submit.disabled=false; submit.removeAttribute('aria-busy');}});
  dialog.showModal();
}
function createReviewCard(root,courseId,item,state,updateVotes) {
  const article=courseNode('article','','information-review-card');
  const header=courseNode('div','','information-review-heading');
  const initials=String(item.name||'Learner').trim().split(/\s+/).slice(0,2).map(part=>part[0]?.toUpperCase()).join('');
  const avatar=courseNode('span',initials||'L','information-review-avatar');avatar.setAttribute('aria-hidden','true');
  const identity=courseNode('div','','information-review-identity');identity.append(courseNode('strong',item.name||'Learner'));
  const meta=courseNode('div','','information-review-meta');meta.append(reviewStars(Number(item.rating)),courseNode('time',new Date(item.updatedAt).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})));identity.append(meta);header.append(avatar,identity);
  if(state.enrolled&&item.id){
    const menu=courseNode('details','','information-review-menu');const summary=courseNode('summary','⋯');summary.setAttribute('aria-label','Review actions');
    const action=courseNode('button','Report review');action.type='button';action.addEventListener('click',()=>{menu.open=false;reviewReport(root,courseId,item);});menu.append(summary,action);header.append(menu);
  }
  article.append(header);
  const body=courseNode('p',item.body||'','information-review-text');article.append(body);
  if(String(item.body||'').length>240){
    body.classList.add('review-collapsed');const more=courseNode('button','More','information-review-more disclosure-link');more.type='button';more.setAttribute('aria-expanded','false');
    more.addEventListener('click',()=>{const expanded=body.classList.toggle('review-collapsed')===false;more.textContent=expanded?'Less':'More';more.setAttribute('aria-expanded',String(expanded));});article.append(more);
  }
  if(state.signedIn&&item.id){
    const votes=courseNode('div','','information-review-votes');votes.append(courseNode('span','Helpful?'));
    const message=courseNode('small');message.setAttribute('role','status');
    const buttons=[];
    for(const [label,value] of [['Helpful',true],['Not helpful',false]]){
      const button=courseNode('button','','information-review-vote');button.type='button';button.setAttribute('aria-label',label);button.title=label;
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width','16');svg.setAttribute('height','16');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.6');svg.setAttribute('aria-hidden','true');
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','M7 10h-4v11h4m0-11 5-7c1-1 3 0 3 2l-1 5h5c2 0 3 1 2 3l-2 7c-.2 1-1 1-2 1H7Z');path.setAttribute('stroke-linejoin','round');svg.append(path);if(!value)svg.style.transform='rotate(180deg)';button.append(svg);
      const count=courseNode('span',String(value?item.helpful||0:item.unhelpful||0));button.append(count);buttons.push(button);
      button.classList.toggle('is-selected',item.viewerVote===value);button.setAttribute('aria-pressed',String(item.viewerVote===value));
      button.addEventListener('click',async()=>{buttons.forEach(b=>b.disabled=true);try{
        const counts=await courseApi.request('courses/'+encodeURIComponent(courseId)+'/reviews/'+encodeURIComponent(item.id)+'/vote?helpful='+value,{signedIn:true,method:'PUT'});
        Object.assign(item,counts,{viewerVote:value});message.textContent='Vote saved';updateVotes(item);
      }catch(error){message.textContent=error.message;}finally{buttons.forEach(b=>b.disabled=false);}});
      votes.append(button);
    }
    votes.append(message);article.append(votes);
  }
  return article;
}
async function loadInformationReviews(root,course,state){
  const section=root.querySelector('#courseReviews');if(!section)return;
  const status=section.querySelector('.information-review-status');const courseId=course.id||slug;
  const endpoint='courses/'+encodeURIComponent(courseId)+'/reviews';
  try{
    const [result,votes]=await Promise.all([
      courseApi.request(endpoint+'?limit=4'),
      state.signedIn?courseApi.request(endpoint+'/my-votes',{signedIn:true}).catch(()=>({})):Promise.resolve({})
    ]);
    for(const item of result.reviews)item.viewerVote=votes[item.id];
    const count=Object.values(result.breakdown).reduce((sum,n)=>sum+Number(n),0);
    const average=count?Object.entries(result.breakdown).reduce((sum,[rating,total])=>sum+Number(rating)*Number(total),0)/count:0;
    const heading=section.querySelector('h2');heading.textContent=count?average.toFixed(1)+' course rating · '+count.toLocaleString()+' '+(count===1?'rating':'ratings'):'Reviews and ratings';
    if(count){const icon=courseNode('span','★ ','information-review-stars');icon.setAttribute('aria-hidden','true');heading.prepend(icon);}
    status.textContent=count?'':'No learner reviews yet.';status.hidden=Boolean(count);
    const preview=courseNode('div','','information-review-grid');section.append(preview);
    let modalRecords=[];let filter=0,offset=0,moreAvailable=false,generation=0;
    const dialog=courseNode('dialog','','information-reviews-dialog');dialog.setAttribute('aria-labelledby','allReviewsTitle');
    enableCourseDialogDismiss(dialog);
    const header=courseNode('header','','information-review-dialog-header');const modalTitle=courseNode('h2',heading.textContent);modalTitle.id='allReviewsTitle';
    const close=courseNode('button','×');close.type='button';close.setAttribute('aria-label','Close reviews');close.addEventListener('click',()=>dialog.close());header.append(modalTitle,close);
    const layout=courseNode('div','','information-review-dialog-layout');const sidebar=courseNode('aside','','information-review-filters');
    const breakdown=courseNode('div','','review-breakdown');
    const filterButtons=[];
    for(let stars=5;stars>=1;stars--){
      const row=courseNode('button','','information-review-filter');row.type='button';row.setAttribute('aria-pressed','false');
      const total=Number(result.breakdown[stars]||0);const percent=count?Math.round(total/count*100):0;
      row.setAttribute('aria-label',stars+' stars, '+percent+' percent');
      const meter=courseNode('span','','information-review-meter');const fill=courseNode('span');fill.style.width=percent+'%';meter.append(fill);
      row.append(meter,reviewStars(stars),courseNode('span',percent+'%'));
      row.addEventListener('click',()=>{filter=filter===stars?0:stars;filterButtons.forEach(([n,button])=>button.setAttribute('aria-pressed',String(n===filter)));load(false);});
      filterButtons.push([stars,row]);breakdown.append(row);
    }
    const search=document.createElement('input');search.type='search';search.placeholder='Search reviews';search.setAttribute('aria-label','Search reviews');search.maxLength=120;
    const sort=document.createElement('select');sort.setAttribute('aria-label','Sort reviews');
    for(const [value,label] of [['recent','Most recent'],['high','Highest rated'],['low','Lowest rated'],['helpful','Most helpful']])sort.add(new Option(label,value));
    sidebar.append(breakdown,search,sort);
    const right=courseNode('div','','information-review-results');const feedback=courseNode('p');feedback.setAttribute('role','status');
    const list=courseNode('div','','information-review-modal-list');
    const more=courseNode('button','More reviews','disclosure-link');more.type='button';more.hidden=true;more.setAttribute('aria-label','Load more reviews');more.addEventListener('click',()=>load(true));
    right.append(feedback,list,more);layout.append(sidebar,right);dialog.append(header,layout);root.append(dialog);
    function syncVote(changed){
      votes[changed.id]=changed.viewerVote;
      for(const item of [...result.reviews,...modalRecords])if(item.id===changed.id)Object.assign(item,changed);
      renderPreview();renderModal();
    }
    function renderPreview(){preview.replaceChildren(...result.reviews.map(item=>createReviewCard(root,courseId,item,state,syncVote)));}
    function renderModal(){list.replaceChildren(...modalRecords.map(item=>createReviewCard(root,courseId,item,state,syncVote)));more.hidden=!moreAvailable;}
    async function load(append){
      const token=++generation;feedback.textContent='Loading reviews…';more.disabled=true;
      if(!append){offset=0;modalRecords=[];list.replaceChildren();}
      try{
        const params=new URLSearchParams({limit:20,offset,search:search.value,rating:filter,sort:sort.value});
        const page=await courseApi.request(endpoint+'?'+params);
        if(token!==generation)return;
        for(const item of page.reviews)item.viewerVote=votes[item.id];
        modalRecords.push(...page.reviews);offset+=page.reviews.length;moreAvailable=page.hasMore;feedback.textContent=page.total? page.total+' matching '+(page.total===1?'review':'reviews'):'No reviews match these filters.';renderModal();
      }catch(error){if(token===generation)feedback.textContent='Could not load reviews. Try changing a filter.';}finally{if(token===generation)more.disabled=false;}
    }
    let timer;search.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>load(false),220);});sort.addEventListener('change',()=>load(false));
    const show=courseNode('button','Show all reviews','btn btn-outline');show.type='button';show.addEventListener('click',()=>{dialog.showModal();load(false);});section.append(show);
    renderPreview();

  }catch{status.textContent='Reviews are temporarily unavailable.';}
}

function informationLanguage(code){
  if(!code)return '';
  try { return new Intl.DisplayNames(['en'],{type:'language'}).of(code)||code; } catch { return code; }
}
function addInformationSections(page,course,source,preview){
  const content=page.querySelector('.python-content');
  const outcomes=content.querySelector('#pythonOutcomes');
  const curriculum=content.querySelector('#pythonCurriculum');
  const description=content.querySelector('#courseDescription');
  const requirements=content.querySelector('#pythonRequirements');
  const audience=content.querySelector('#pythonAudience');
  const reviews=content.querySelector('#courseReviews');
  const vis=source.sectionVisibility||course.sectionVisibility||{};
  if(vis.outcomes===false&&outcomes)outcomes.hidden=true;
  if(vis.description===false&&description)description.hidden=true;
  if(vis.requirements===false&&requirements)requirements.hidden=true;
  if(vis.audience===false&&audience)audience.hidden=true;

  const customTopics=(source.topics||course.topics||[]).filter(t=>typeof t==='string'&&t.trim());
  const tags=(source.categories||[]).filter(item=>item.name);
  if(vis.topics!==false&&(customTopics.length||tags.length)){
    const topics=courseNode('section','','information-topics');topics.append(courseNode('h2','Explore related topics'));
    const links=courseNode('div','','information-topic-links');
    if(customTopics.length){
      for(const t of customTopics){const link=courseNode('a',t);link.href='courses.html?q='+encodeURIComponent(t);links.append(link);}
    }else{
      for(const item of tags){const link=courseNode('a',item.name);link.href='courses.html?category='+encodeURIComponent(item.id);links.append(link);}
    }
    topics.append(links);
    if(outcomes&&!outcomes.hidden)outcomes.after(topics);
    else if(description&&!description.hidden)description.before(topics);
    else curriculum.before(topics);
  }
  const structuredProjects=(source.projects||course.projects||[]).filter(p=>p&&p.title);
  const projImgs=(source.projectImages||course.projectImages||[]).filter(Boolean);
  if(vis.projects!==false&&(structuredProjects.length||source.projectOverview||projImgs.length)){
    const projects=courseNode('section','','information-projects');projects.append(courseNode('h2','Practical exercises and projects'));
    if(structuredProjects.length){
      const cards=courseNode('div','','information-project-cards');
      cards.style.cssText='display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;margin-top:12px;';
      for(const proj of structuredProjects){
        const card=courseNode('article','','information-project-card');
        card.style.cssText='border:1px solid var(--line,rgba(148,163,184,.25));border-radius:10px;padding:14px;display:grid;gap:8px;background:var(--surface,transparent);';
        if(proj.image){const img=document.createElement('img');img.src=proj.image;img.alt=proj.title;img.loading='lazy';img.style.cssText='width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:6px;';card.append(img);}
        card.append(courseNode('strong',proj.title));
        if(proj.description)card.append(courseNode('p',proj.description));
        cards.append(card);
      }
      projects.append(cards);
    }else{
      if(source.projectOverview)projects.append(courseNode('p',source.projectOverview));
      if(projImgs.length){
        const gallery=courseNode('div','','information-project-gallery');
        gallery.style.cssText='display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;margin-top:12px;';
        for(const src of projImgs){const img=document.createElement('img');img.src=src;img.alt='Course project preview';img.loading='lazy';img.style.cssText='width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;';gallery.append(img);}
        projects.append(gallery);
      }
    }
    curriculum.before(projects);
  }
  if(vis.faqs!==false&&source.faqs?.length){
    const faqs=courseNode('section','','information-faqs');faqs.id='courseFaqs';faqs.append(courseNode('h2','Frequently asked questions'));
    for(const item of source.faqs){
      if(!item.question||!item.answer)continue;
      const detail=courseNode('details');detail.append(courseNode('summary',item.question),courseNode('p',item.answer));faqs.append(detail);
    }
    if(faqs.querySelector('details'))content.append(faqs);
  }
  const old=content.querySelector('#courseRelated');if(old)old.hidden=true;
  const related=courseNode('section','','information-related');related.id='informationRelated';related.hidden=true;related.append(courseNode('h2','Related courses'));
  const grid=courseNode('div','','information-related-grid');related.append(grid);content.append(related);
  const mode=source.relatedMode||(source.relatedCourses?.length?'manual':'automatic');
  if(mode!=='disabled'){
    (async()=>{
      const catalog=[];
      for(let offset=0;;offset+=100){
        const records=await courseApi.publicCourses('courses?limit=100&offset='+offset);
        catalog.push(...records);
        if(records.length<100)break;
      }
      const available=catalog.filter(item=>item.id!==slug);
      const selected=mode==='manual'?(source.relatedCourses||[]).map(id=>available.find(item=>item.id===id)).filter(Boolean):
        available.filter(item=>(item.categoryIds||[]).some(id=>(source.categoryIds||[]).includes(id)));
      for(const item of selected.slice(0,12)){
        const card=courseNode('a','','information-related-card');card.href='course.html?course='+encodeURIComponent(item.id);
        const art=courseNode('div',item.title,'information-related-cover');const image=courseImageSource(item.catalogueImage);
        if(image){const img=document.createElement('img');img.src=image;img.alt='';img.loading='lazy';img.addEventListener('error',()=>img.remove(),{once:true});art.append(img);}
        const body=courseNode('div','','information-related-body');
        const meta=[item.reviewCount? '★ '+item.averageRating:'Not yet rated',item.level||item.facts?.[0],item.lessonCount+' lessons'].filter(Boolean).join(' · ');
        body.append(courseNode('strong',item.title),courseNode('small',meta),courseNode('strong',item.access==='free'?'Free':item.price>0?coursePriceFormatter.format(item.price):'Price unavailable'));
        card.append(art,body);grid.append(card);
      }
      related.hidden=!grid.childElementCount;
    })().catch(()=>{related.hidden=true;});
  }
  // Controls remain on the information page and never call progress or grading APIs.
  const report=courseNode('a','Report a concern about this course','information-report');
  report.href='mailto:support@aotms.in?subject='+encodeURIComponent('Course concern: '+course.title);
  if(!preview)content.append(report);
  for(const [mi,module] of (source.curriculum||[]).entries()){
    const rows=curriculum?.querySelectorAll('.python-modules > details')?.[mi]?.querySelectorAll('li')||[];
    for(const [li,lesson] of (module.lessons||[]).entries()){
      const row=rows[li];if(!row||!lesson.description)continue;
      const details=courseNode('details','','information-lesson-description');details.append(courseNode('summary','Lesson description'),courseNode('p',lesson.description));row.append(details);
    }
  }
  const outcomeList=outcomes?.querySelector('ul');
  if(outcomeList?.children.length>6){
    const show=courseNode('button','More','disclosure-link');show.type='button';show.setAttribute('aria-expanded','false');
    const update=open=>{[...outcomeList.children].forEach((item,index)=>item.hidden=!open&&index>=6);show.textContent=open?'Less':'More';show.setAttribute('aria-expanded',String(open));};
    show.addEventListener('click',()=>update(show.getAttribute('aria-expanded')!=='true'));update(false);outcomes.append(show);
  }
}
function installCoursePreview(page,source,adminPreview){
  const rawSamples=(source.curriculum||[]).flatMap((module,mi)=>(module.lessons||[]).map((lesson,li)=>({lesson,mi,li}))).filter(item=>item.lesson.sample&&item.lesson.type==='video');
  const orderList=Array.isArray(source.previewOrder)?source.previewOrder:[];
  const samples=[...rawSamples].sort((a,b)=>{
    if(source.primaryPreviewId){
      if(a.lesson.id===source.primaryPreviewId)return -1;
      if(b.lesson.id===source.primaryPreviewId)return 1;
    }
    const ia=orderList.indexOf(a.lesson.id), ib=orderList.indexOf(b.lesson.id);
    if(ia>=0&&ib>=0)return ia-ib;
    if(ia>=0)return -1;
    if(ib>=0)return 1;
    return 0;
  });
  const cover=page.querySelector('.python-cover');
  if(!samples.length)return;
  const dialog=courseNode('dialog','','information-preview-dialog');dialog.setAttribute('aria-labelledby','informationPreviewTitle');
  const header=courseNode('header');const title=courseNode('h2','Course preview');title.id='informationPreviewTitle';
  const close=courseNode('button','×');close.type='button';close.setAttribute('aria-label','Close preview');close.addEventListener('click',()=>dialog.close());header.append(title,close);
  const body=courseNode('div','','information-preview-body');
  const player=courseNode('div','','information-preview-player');player.setAttribute('aria-live','polite');
  const list=courseNode('div','','information-preview-list');list.append(courseNode('h3','Free sample lessons'));
  body.append(player,list);dialog.append(header,body);page.querySelector('main').append(dialog);
  if(!adminPreview){
    const footer=courseNode('footer','','information-preview-footer');
    const action=courseNode('button','Continue learning','btn btn-primary');action.type='button';
    // FIX: QA-001 — retain the elements before the template fragment is consumed.
    const start=page.querySelector('#courseStart'), buy=page.querySelector('#courseBuy');
    const sync=()=>{
      const target=!start.hidden?start:!buy.hidden?buy:null;
      action.hidden=!target || target.disabled; if(target)action.textContent=target.textContent;
    };
    action.onclick=()=>{
      const target=!start.hidden?start:!buy.hidden?buy:null;
      if(target&&!target.disabled){dialog.close();target.click();}
    };
    footer.append(action);dialog.append(footer);dialog.addEventListener('show',sync);
    dialog.addEventListener('toggle',sync);sync();
    const observer=new MutationObserver(sync);
    for(const target of [start,buy])observer.observe(target,{attributes:true,childList:true,subtree:true,characterData:true});
  }
  let sequence=0;
  const buttons=[];
  async function openLesson(index){
    const id=++sequence;const entry=samples[index];if(!entry)return;
    buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
    player.replaceChildren(courseNode('h3',entry.lesson.title),courseNode('p','Loading preview…'));
    try{
      const lesson=adminPreview?entry.lesson:await courseApi.request('courses/'+encodeURIComponent(slug)+'/lessons/'+encodeURIComponent(entry.lesson.id)+'/preview');
      if(id!==sequence)return;
      player.replaceChildren(courseNode('h3',lesson.title));
      const mediaRoot='/api/v1/private-video/samples/'+encodeURIComponent(slug)+'/'+encodeURIComponent(lesson.id);
      if(lesson.type==='video'){
        let direct=courseHostedVideo(lesson.video);
        if ((adminPreview && lesson.streamVideoId) || lesson.sampleStreamVideo) {
          const url = adminPreview
            ? (await courseApi.request('private-video/stream/preview/'+encodeURIComponent(lesson.streamVideoId),{signedIn:true,method:'POST'})).url
            : mediaRoot+'/stream';
          if(id!==sequence)return;
          const frame=document.createElement('iframe');frame.src=url;frame.title=lesson.title;frame.allowFullscreen=true;player.append(frame);return;
        }
        if(adminPreview&&lesson.privateVideoId){const ticket=await courseApi.request('private-video/preview/'+encodeURIComponent(lesson.privateVideoId),{signedIn:true,method:'POST'});direct=ticket.url;}
        else if(lesson.samplePrivateVideo)direct=mediaRoot+'/video';
        if(id!==sequence)return;
        if(direct){const video=document.createElement('video');video.src=direct;video.controls=true;video.preload='metadata';player.append(video);}
        else if(courseVideoEmbed(lesson.video)){const frame=document.createElement('iframe');frame.src=courseVideoEmbed(lesson.video);frame.title=lesson.title;frame.allowFullscreen=true;player.append(frame);}
        else player.append(courseNode('p','Video preview unavailable.'));
      }else if(lesson.type==='pdf'){
        const resources=[];
        for(const [index,item] of (lesson.resources||[]).entries()){
          if(adminPreview&&item.privateDocumentId){
            const ticket=await courseApi.request('private-video/documents/preview/'+encodeURIComponent(item.privateDocumentId),{signedIn:true,method:'POST'});
            resources.push({url:ticket.url,label:item.label||'Document'});
          }else if(safeCourseUrl(item.url))resources.push({url:safeCourseUrl(item.url),label:item.label||'Document'});
        }
        for(const item of lesson.samplePrivateDocuments||[])resources.push({url:mediaRoot+'/documents/'+item.index,label:item.label||'Document'});
        if(id!==sequence)return;
        for(const item of resources){const title=courseNode('p',item.label);const link=courseNode('a','Open document in a new tab','btn btn-outline');link.href=item.url;link.target='_blank';link.rel='noopener noreferrer';const frame=document.createElement('iframe');frame.src=item.url;frame.title=item.label;player.append(title,link,frame);}
        if(!resources.length)player.append(courseNode('p','Document preview unavailable.'));
      }else if(lesson.type==='quiz'){
        for(const [qi,question] of (lesson.assessment?.questions||[]).entries()){
          const field=courseNode('fieldset');field.append(courseNode('legend',question.text));
          for(const [ci,choice] of (question.choices||[]).entries()){const label=courseNode('label');const input=document.createElement('input');input.type='radio';input.name='sample-question-'+qi;input.value=ci;label.append(input,choice);field.append(label);}player.append(field);
        }
        player.append(courseNode('p','Practice only. Answers and grades are not saved.'));
      }else if(lesson.type==='code'){
        player.append(courseNode('p',lesson.code?.instructions||'Example exercise'));
        const pre=courseNode('pre');pre.append(courseNode('code',lesson.code?.starter||''));player.append(pre);
        player.append(courseNode('p','Sample code. Progress is not recorded.'));
      }else{
        if(lesson.blocks?.length)renderCourseBlocks(player,lesson.blocks);
        else for(const part of String(lesson.text||'').split(/\n\n+/))player.append(courseInlineText(courseNode('p'),part));
      }
    }catch(error){if(id===sequence)player.replaceChildren(courseNode('p',error.message||'Preview unavailable.'));}
  }
  for(const [index,item] of samples.entries()){
    const button=courseNode('button',item.lesson.title+' · '+(item.lesson.minutes||0)+' min');button.type='button';button.addEventListener('click',()=>openLesson(index));list.append(button);buttons.push(button);
    const row=page.querySelectorAll('.python-modules > details')[item.mi]?.querySelectorAll('li')[item.li];
    if(row){for(const link of row.querySelectorAll('a[href*="learning.html"]'))link.remove();const preview=courseNode('button','Preview');preview.type='button';preview.addEventListener('click',()=>{dialog.showModal();openLesson(index);});row.append(preview);}
  }
  const trigger=courseNode('button','','information-preview-trigger');trigger.type='button';trigger.setAttribute('aria-haspopup','dialog');
  const play=courseNode('span','▶','information-preview-play');play.setAttribute('aria-hidden','true');
  trigger.append(play,courseNode('span','Preview this course'));
  trigger.addEventListener('click',()=>{dialog.showModal();openLesson(0);});cover.classList.add('has-video-preview');cover.append(trigger);
  dialog.addEventListener('close',()=>{sequence++;player.replaceChildren();});
}
