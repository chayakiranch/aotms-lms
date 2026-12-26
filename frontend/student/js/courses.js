const filters = document.querySelector('.catalogue-filters');
const grid = document.querySelector('#courseGrid');
const cards = [];
const empty = document.querySelector('.catalogue-empty');
const state={category:new Set(),level:new Set(),duration:new Set(),price:"",rating:"",cert:""};
const initialCategory=new URLSearchParams(location.search).get("category");
if(initialCategory)state.category.add(initialCategory);
let categories=[];
const expanded=new Set();
let page = 1;
let loaded = false;
const pageSize = 12;

let catalogueGeneration=0;

async function fetchCatalogue(){
  const result=[];
  for(let offset=0;;offset+=100){
    const page=await courseApi.publicCourses(`courses?limit=100&offset=${offset}`);result.push(...page);
    if(page.length<100)return result;
  }
}
async function loadCategories(){
  try { categories=await courseApi.publicCourses('categories'); }
  catch { categories=[]; }
  updateCatalogue();
}
function loadCatalogue() {
  const generation=++catalogueGeneration;
  loadCategories();
  return fetchCatalogue().then((courses) => {
    if(generation!==catalogueGeneration)return;
    grid.querySelectorAll('.course-card-placeholder').forEach(item => item.remove());
    for (const card of cards.splice(0)) card.remove();
    for (const course of courses) {
      const card = document.createElement('a');
      card.className = 'course-preview';
      card.href = 'course.html?course=' + encodeURIComponent(course.id);
      card.dataset.price = String(course.price);
      card.dataset.courseId = course.id;
      card.dataset.published = course.publishedAt || '';
      card.dataset.duration = String(durationHours(course.duration || course.facts?.[1]));
      card.dataset.access = course.access;
      card.dataset.categoryIds = JSON.stringify(course.categoryIds || []);
      card.dataset.level = course.level || course.facts?.[0] || "";
      card.dataset.cert = String(course.certificateAvailable === true);
      card.dataset.popularity = String(course.enrollmentCount ?? course.reviewCount ?? 0);
      if (course.reviewCount > 0 && course.averageRating != null) {
        card.dataset.rating = String(course.averageRating);
        card.dataset.reviewCount = String(course.reviewCount);
      }
      const artwork = document.createElement('div');
      artwork.className = 'course-preview-panel';
      artwork.setAttribute('aria-hidden', 'true');
      const title = document.createElement('h2');
      title.textContent = course.title;
      const intro = document.createElement('p');
      intro.textContent = course.intro;
      const access = document.createElement('span');
      access.className = 'course-type';
      access.textContent = course.access === 'free' ? 'Free' : 'Paid';
      const fallback = document.createElement('div');
      fallback.className = 'catalogue-cover-fallback';
      fallback.textContent = course.categories?.[0]?.name || course.title;
      artwork.append(fallback);
      const category = document.createElement('span');
      category.className = 'catalogue-category';
      category.textContent = course.categories?.map(item => item.name).join(' · ') || 'Course';
      const body = document.createElement('div');
      body.className = 'catalogue-card-body';
      const details = document.createElement('div');
      details.className = 'catalogue-card-details';
      const lessonCount = document.createElement('span');
      lessonCount.textContent = course.lessonCount + (course.lessonCount === 1 ? ' lesson' : ' lessons');
      details.append(lessonCount);
      const duration = course.duration || course.facts?.[1];
      if (duration) {
        const time = document.createElement('span');time.textContent = duration;details.append(time);
      }
      const badges = document.createElement('div');
      badges.className = 'catalogue-card-badges';
      const level=document.createElement('span');
      level.textContent=card.dataset.level || 'Level not specified';
      badges.append(level);
      if(course.certificateAvailable) {
        const cert=document.createElement('span');cert.className='certificate-badge';cert.textContent='✓ Certificate';badges.append(cert);
      }
      card.append(artwork,body);
      body.append(category,title,intro,details,badges,access);
      decorateCourseCard(card,course.catalogueImage);
      const meta=body.querySelector('.course-card-meta');
      const rating=meta.querySelector('.course-card-rating');
      details.prepend(rating);
      const footer=document.createElement('div');footer.className='catalogue-card-footer';
      const price=meta.querySelector('.course-price-label');
      if(price) footer.append(price);
      else { access.textContent=course.access==='free'?'Free':'Price pending';footer.append(access); }
      meta.remove();
      const action = document.createElement('span');
      action.className = 'catalogue-card-action';
      action.textContent = course.access === 'free' ? 'Explore course →' : 'View course →';
      footer.append(action);body.append(footer);
      cards.push(card);
    }
    loaded = true;
    grid.setAttribute("aria-busy", "false");
    updateCatalogue();
    updateAccess();
  }).catch(() => {
    grid.querySelectorAll('.course-card-placeholder').forEach(item => item.remove());
    grid.classList.add('catalogue-unavailable');
    grid.setAttribute('aria-busy', 'false');
    empty.textContent = 'The catalogue is temporarily unavailable. Refresh to try again.';
  });
}

function durationHours(value) {
  const text = String(value || '').toLowerCase();
  const hours = text.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/);
  const minutes = text.match(/(\d+)\s*(?:minutes?|mins?|m)\b/);
  return hours || minutes ? Number(hours?.[1] || 0) + Number(minutes?.[1] || 0) / 60 : NaN;
}

async function updateAccess() {
  if (!sessionStorage.getItem('aotmsStudentId')) return;
  try {
    const enrollments = await courseApi.enrollments();
    for (const card of cards) {
      const enrolled = enrollments.find(item => item.id === card.dataset.courseId && item.active);
      if (!enrolled) continue;
      const progress = enrolled.progress || {};
      card.querySelector('.catalogue-card-action').textContent = progress.percent === 100 ? 'Revisit course →' : 'Continue learning →';
    }
  } catch { /* Catalogue remains available if account data cannot be loaded. */ }
}

const drawer=document.querySelector('#catalogueFilterDrawer');
const filterToggle=document.querySelector('#catalogueFilterToggle');
const layout=document.querySelector('.catalogue-inline-layout');
const sort=document.querySelector('#facetSort');
const durationKey=hours=>!Number.isFinite(hours)?'':hours<5?'short':hours<10?'medium':'long';
const tests={
  category:(card,value)=>JSON.parse(card.dataset.categoryIds).includes(value),
  level:(card,value)=>card.dataset.level.toLowerCase()===value.toLowerCase(),
  duration:(card,value)=>durationKey(Number(card.dataset.duration))===value,
  price:(card,value)=>card.dataset.access===value,
  rating:(card,value)=>Number(card.dataset.rating)>=Number(value),
  cert:(card,value)=>card.dataset.cert===value
};
const options=()=>({
  rating:['4.5','4','3.5','3'].map(value=>[value,'★ '+value+' & up']),
  category:categories.map(item=>[String(item.id),item.name]),
  level:['Beginner','Intermediate','Advanced'].map(value=>[value,value]),
  duration:[['short','Under 5 hours'],['medium','5–10 hours'],['long','10 hours and above']],
  price:[['free','Free'],['paid','Paid']],
  cert:[['true','Certificate available'],['false','No certificate']]
});
function chosen(key){return state[key] instanceof Set?[...state[key]]:state[key]?[state[key]]:[];}
function pick(skip){
  const search=filters.elements.search.value.trim().toLowerCase();
  return cards.filter(card=>card.textContent.toLowerCase().includes(search)&&Object.keys(tests).every(key=>key===skip||!chosen(key).length||chosen(key).some(value=>tests[key](card,value))));
}
function renderFacets(){
  for(const [key,items] of Object.entries(options())){
    const box=document.querySelector('#facet-'+key);
    const candidates=pick(key);
    box.replaceChildren();
    for(const [value,label] of (expanded.has(key)?items:items.slice(0,4))){
      const count=candidates.filter(card=>tests[key](card,value)).length;
      const row=document.createElement('label');row.className='facet-option';
      const input=document.createElement('input');input.type=state[key] instanceof Set?'checkbox':'radio';input.name='facet-'+key;input.value=value;
      input.checked=chosen(key).includes(value);input.disabled=!count&&!input.checked;
      input.addEventListener('click',event=>{
        event.preventDefault();
        if(state[key] instanceof Set){if(state[key].has(value))state[key].delete(value);else state[key].add(value);}
        else state[key]=state[key]===value?'':value;
        page=1;updateCatalogue();
        const next=[...box.querySelectorAll('input')].find(option=>option.value===value&&!option.disabled);
        (next || box.closest('details')?.querySelector('summary'))?.focus();
      });
      const text=document.createElement('span');text.textContent=label;
      const total=document.createElement('small');total.textContent='('+count+')';
      row.append(input,text,total);box.append(row);
    }
    if(items.length>4){
      const more=document.createElement('button');more.type='button';more.className='facet-more disclosure-link';more.textContent=expanded.has(key)?'Less':'More';more.setAttribute('aria-expanded',String(expanded.has(key)));
      more.addEventListener('click',()=>{if(expanded.has(key))expanded.delete(key);else expanded.add(key);renderFacets();box.querySelector('.facet-more')?.focus();});box.append(more);
    }
  }
}
function updateCatalogue(animateSort = false){
  if(!loaded)return;
  const ordered=pick();
  const comparisons={
    name:(a,b)=>a.querySelector('h2').textContent.localeCompare(b.querySelector('h2').textContent),
    popular:(a,b)=>Number(b.dataset.popularity||0)-Number(a.dataset.popularity||0),
    rating:(a,b)=>Number(b.dataset.rating||0)-Number(a.dataset.rating||0),
    low:(a,b)=>Number(a.dataset.price)-Number(b.dataset.price),
    high:(a,b)=>Number(b.dataset.price)-Number(a.dataset.price)
  };
  ordered.sort(comparisons[sort.value]||((a,b)=>Date.parse(b.dataset.published)-Date.parse(a.dataset.published)));
  const count=ordered.length,pages=Math.max(1,Math.ceil(count/pageSize));
  page=Math.max(1,Math.min(page,pages));
  const update = () => grid.replaceChildren(...ordered.slice((page-1)*pageSize,page*pageSize));
  if (animateSort && window.portalPolish) window.portalPolish.reorder(grid, update); else update();
  document.querySelector('#catalogueCount').textContent=count+(count===1?' course':' courses');
  empty.textContent=count?'':'No courses match your filters.';
  window.portalPolish?.empty(empty);
  document.querySelector('.catalogue-pagination').hidden=pages<=1;
  document.querySelector('#cataloguePage').textContent=page+' / '+pages;
  document.querySelector('#cataloguePrev').disabled=page===1;
  document.querySelector('#catalogueNext').disabled=page===pages;
  renderFacets();
}
filterToggle.addEventListener('click',()=>{
  drawer.hidden=!drawer.hidden;
  layout.classList.toggle('facets-open',!drawer.hidden);
  filterToggle.setAttribute('aria-expanded',String(!drawer.hidden));
});
document.querySelector('#catalogueClearDrawer').addEventListener('click',()=>{
  for(const key of Object.keys(state)){if(state[key] instanceof Set)state[key].clear();else state[key]='';}
  filters.elements.search.value='';sort.value='';
  page=1;updateCatalogue();
});
sort.addEventListener('change',()=>{page=1;updateCatalogue(true);});
filters.elements.search.addEventListener('input',()=>{page=1;updateCatalogue();});
filters.addEventListener('submit',event=>{event.preventDefault();page=1;updateCatalogue();});
document.querySelector('#cataloguePrev').addEventListener('click',()=>{page--;updateCatalogue();});
document.querySelector('#catalogueNext').addEventListener('click',()=>{page++;updateCatalogue();});
loadCatalogue();
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  for(const key of courseApi.publicRequests.keys())if(key==='categories'||key.startsWith('courses?'))courseApi.publicRequests.delete(key);
  loadCatalogue();
});
