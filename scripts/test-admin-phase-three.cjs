const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname,'../frontend/admin/js/phase-three.js'),'utf8');

function setup() {
  class Element {
    constructor() { this.children=[]; this.events={}; this.hidden=false; }
    append(...children) { this.children.push(...children); }
    setAttribute() {}
    addEventListener(name,fn) { this.events[name]=fn; }
    querySelector() { return this.children[0]; }
  }
  const document={readyState:'complete',getElementById:()=>null,
    createElement:()=>new Element(),body:new Element()};
  const window={};
  vm.runInNewContext(source,{window,document});
  return {api:window.adminPhaseThree,body:document.body};
}
test('undo hides the notice after a successful recovery',async()=>{
  const {api,body}=setup();
  let restored=false;
  api.offerUndo('Removed',async()=>{restored=true;});
  const notice=body.children[0];
  await notice.children[1].events.click();
  assert.equal(restored,true);
  assert.equal(notice.hidden,true);
});
test('failed recovery remains visible for retry',async()=>{
  const {api,body}=setup();
  api.offerUndo('Moved',async()=>{throw Error('Order changed');});
  const notice=body.children[0];
  await notice.children[1].events.click();
  assert.equal(notice.hidden,false);
  assert.equal(notice.children[0].textContent,'Order changed');
  assert.equal(notice.children[1].disabled,false);
});
test('draft removal restores its position without duplicating items',()=>{
  const {api}=setup();
  const items=[{id:'a'},{id:'b'},{id:'c'}];
  const restore=api.takeDraftItem(items,1);
  assert.deepEqual(items.map(x=>x.id),['a','c']);
  restore(); restore();
  assert.deepEqual(items.map(x=>x.id),['a','b','c']);
});
