const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../frontend/shared/js/portal-polish.js'),'utf8');

function setup(reduce = false) {
  let id = 0, frames = new Map();
  const document = {
    addEventListener() {},
    createElement() { return {setAttribute(){}, textContent:'', className:''}; }
  };
  const window = {matchMedia:() => ({matches:reduce})};
  vm.runInNewContext(source,{window,document,performance:{now:()=>0},
    requestAnimationFrame(fn){frames.set(++id,fn);return id;},
    cancelAnimationFrame(n){frames.delete(n);}});
  return {api:window.portalPolish, flush(time) {
    const work=[...frames.values()]; frames.clear(); work.forEach(fn=>fn(time));
  }};
}
test('counter settles on the actual formatted value', () => {
  const {api,flush}=setup();
  const el={isConnected:true,replaceChildren(...children){this.children=children;}};
  api.count(el,42,n=>'#'+n);
  assert.equal(el.children[1].textContent,'#42');
  flush(260);
  assert.notEqual(el.children[0].textContent,'#42');
  flush(600);
  assert.equal(el.textContent,'#42');
});
test('reduced motion renders immediately', () => {
  const {api}=setup(true);
  const el={};
  api.count(el,12);
  assert.equal(el.textContent,'12');
  let updated=false;
  api.reorder({children:[]},()=>{updated=true;});
  assert.equal(updated,true);
});
test('sorting animates matching keys after update', () => {
  const {api}=setup();
  let animation;
  const make=(key,left)=>({dataset:{motionKey:key},getBoundingClientRect:()=>({left,top:0}),
    animate:(frames,options)=>{animation={frames,options};return {cancel(){}};}});
  const container={children:[make('a',0),make('b',100)]};
  api.reorder(container,()=>{container.children=[make('b',0),make('a',100)];});
  assert.equal(animation.options.duration,240);
  assert.match(animation.frames[0].transform,/translate\(-100px,0px\)/);
});
test('directional transitions use the requested direction', () => {
  const {api}=setup();
  let animation;
  api.slide({animate(frames){animation=frames;return {cancel(){}};}},-1);
  assert.equal(animation[0].transform,'translateX(-10px)');
});
