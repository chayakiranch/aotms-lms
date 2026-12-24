const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const templates = read('frontend/shared/js/portal-skeleton-templates.js');
const loader = read('frontend/shared/js/portal-loading.js');
const context = {window:{}};
vm.runInNewContext(templates, context);
const build = context.window.portalSkeletonTemplates.build;

test('all declared page skeletons have a layout', () => {
  for (const portal of ['student','admin']) {
    const dir = 'frontend/' + portal + '/html';
    for (const file of fs.readdirSync(path.join(root,dir)).filter(f => f.endsWith('.html'))) {
      const html = read(dir + '/' + file);
      for (const match of html.matchAll(/data-skeleton-kind="([^"]+)"/g)) {
        const markup = build(match[1], file.replace('.html',''));
        assert.match(markup, /class="sk-/ , portal + '/' + file);
        assert.ok(markup.length > 45, portal + '/' + file);
      }
    }
  }
});
test('tables reflect the page and checkout remains compact', () => {
  const count = (html, pattern) => [...html.matchAll(pattern)].length;
  assert.equal(count(build('table','orders'), /class="sk-bar /g), 40);
  assert.equal(count(build('audit','learner-log'), /class="sk-row"/g), 5);
  assert.match(build('course-info','checkout'), /sk-checkout/);
  assert.match(build('classroom','learning'), /sk-classroom/);
});

function simulate(page, admin = false) {
  const classes = new Set(['portal-loading-state']);
  const status = {textContent:'Loading data…', dataset:{}, hidden:false, classList:{
    toggle(name, on){if(on) classes.add(name); else classes.delete(name);},
    remove(...names){names.forEach(n => classes.delete(n));}
  }};
  const editor = {hidden:true};
  const skeleton = {dataset:{skeletonKind:page === 'course' && admin ? 'editor':'list'},
    classList:{contains:()=>false}, previousElementSibling:status, isConnected:true,
    setAttribute(){}, innerHTML:''};
  let callback;
  const sandbox = {
    window:context.window, location:{pathname:'/' + (admin?'admin':'student') + '/html/' + page + '.html',search:''},
    URLSearchParams, Node:{ELEMENT_NODE:1},
    document:{readyState:'complete',documentElement:{},querySelectorAll:()=>[skeleton],
      getElementById:()=>editor,querySelector:()=>null},
    MutationObserver:class {constructor(cb){callback=cb;}observe(){}},
    matchMedia:()=>({matches:true}), requestAnimationFrame:fn=>fn(), queueMicrotask:fn=>fn()
  };
  vm.runInNewContext(loader,sandbox);
  return {status,skeleton,editor,classes,change:()=>callback([{target:{nodeType:1,closest:()=>null}}])};
}
test('loading ends on success and errors remain visible', () => {
  const state=simulate('study-planner');
  assert.equal(state.skeleton.dataset.active,'true');
  state.status.textContent='Results could not be loaded.';
  state.change();
  assert.equal(state.skeleton.dataset.active,'false');
  assert.equal(state.classes.has('portal-loading-state'),false);
  state.status.textContent='Loading results…';
  state.change();
  assert.equal(state.skeleton.dataset.active,'true');
});
test('editor placeholder disappears on ready or error', () => {
  const state=simulate('course',true);
  assert.equal(state.skeleton.dataset.active,'true');
  state.editor.hidden=false; state.change();
  assert.equal(state.skeleton.dataset.active,'false');
  state.editor.hidden=true; state.status.dataset.state='error'; state.change();
  assert.equal(state.skeleton.dataset.active,'false');
  assert.equal(state.classes.has('portal-loading-state'),false);
});
test('motion and responsive rules are present', () => {
  const css=read('frontend/shared/css/portal-loading.css');
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.match(css,/@media\(max-width:600px\)/);
  assert.match(css,/aspect-ratio:16\/9/);
});
