const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('frontend/shared/js/tab-motion.js');

function setup(vertical = false) {
  const frames = [];
  let mutation;
  class Element {
    constructor(rect, classes = []) {
      this.rect = rect;
      this.classes = new Set(classes);
      this.classList = {
        add: x => this.classes.add(x),
        remove: x => this.classes.delete(x),
        contains: x => this.classes.has(x),
        toggle: (x, on) => on ? this.classes.add(x) : this.classes.delete(x)
      };
      this.values = {};
      this.style = {setProperty: (key, value) => { this.values[key] = value; }};
      this.isConnected = true;
      this.clientWidth = rect.width;
      this.clientLeft = this.clientTop = this.scrollLeft = this.scrollTop = 0;
      this.children = [];
    }
    matches() { return this.active === true; }
    querySelectorAll() { return []; }
    closest() { return this; }
    getClientRects() { return [this.rect]; }
    getBoundingClientRect() { return this.rect; }
  }
  const group = new Element({left:10,top:20,width:200,height:100}, vertical ? ['settings-nav'] : []);
  group.matches = () => true;
  const a = new Element({left:10,top:20,width:vertical ? 190 : 60,height:30});
  const b = new Element({left:vertical ? 10 : 70,top:vertical ? 50 : 20,width:vertical ? 190 : 80,height:30});
  a.closest = b.closest = () => group;
  a.active = true;
  group.children = [a,b];
  class MutationObserver {
    constructor(callback) { mutation = callback; }
    observe() {}
  }
  const document = {documentElement:group,readyState:'complete'};
  vm.runInNewContext(source, {Element, document, MutationObserver,
    window:{addEventListener() {}}, getComputedStyle:() => ({position:'static'}),
    requestAnimationFrame:fn => { frames.push(fn); return frames.length; }});
  function flush() { for (let i=0; frames.length && i<20; i++) frames.shift()(); }
  flush();
  return {group,a,b,flush, change() {
    a.active = false; b.active = true;
    mutation([{type:'attributes',target:b}]); flush();
  }};
}
test('horizontal indicator follows selection', () => {
  const {group,change} = setup();
  assert.equal(group.values['--tab-x'], '3px');
  assert.equal(group.values['--tab-width'], '54px');
  change();
  assert.equal(group.values['--tab-x'], '63px');
  assert.equal(group.values['--tab-width'], '74px');
  assert.ok(group.classList.contains('motion-tabs-ready'));
});
test('vertical settings indicator follows selection', () => {
  const {group,change} = setup(true);
  assert.ok(group.classList.contains('motion-tabs-vertical'));
  change();
  assert.equal(group.values['--tab-y'], '36px');
  assert.equal(group.values['--tab-height'], '18px');
});
test('motion respects reduced motion and is included with portal loading', () => {
  assert.match(read('frontend/shared/css/tab-motion.css'), /prefers-reduced-motion:reduce/);
  for (const portal of ['student','admin']) {
    const dir = 'frontend/' + portal + '/html';
    for (const file of fs.readdirSync(path.join(root,dir)).filter(f => f.endsWith('.html'))) {
      const html = read(dir + '/' + file);
      if (!html.includes('portal-loading.css')) continue;
      assert.match(html, /tab-motion\.css/, file);
      assert.match(html, /tab-motion\.js/, file);
    }
  }
});

