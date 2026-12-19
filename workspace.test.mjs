import test from 'node:test';
import assert from 'node:assert/strict';
import { bounds, fit, zoomAt } from './extension/board.mjs';
import { reference, Workspace } from './extension/workspace.mjs';
test('zoom preserves world point at pointer and clamps scale',()=>{
  const cam={x:-30,y:15,z:.75};
  for(const factor of [.8,1.5,100]){
    const v=zoomAt(cam,factor,90,45);
    assert.equal((90-v.x)/v.z,160);
    assert.equal((45-v.y)/v.z,40);
    assert.ok(v.z<=4);
  }
});
test('fit includes negative coordinates and very long chains',()=>{
  const b=bounds([{id:'n',w:180,h:1000000}],new Map([['n',{x:-430,y:-600}]]));
  const v=fit(b,330,400);
  assert.ok(v.x+b.x*v.z>=0 && v.y+b.y*v.z>=0);
  assert.ok(v.y+(b.y+b.h)*v.z<=400);
});
const ref=id=>reference('page',{id,title:id},{id:'q',text:'secret body',depth:2});
test('reject unsafe IDs and unstable references and never store text',()=>{
  assert.equal(ref('a?redirect=bad'),null);
  assert.equal(reference('page',{id:'a'},{id:'local:7'}),null);
  assert.ok(!JSON.stringify(ref('x')).includes('secret body'));
});
test('reject same conversation, duplicate links, mixed sources and clear trail',()=>{
  const w=new Workspace();w.start=ref('a');
  assert.throws(()=>w.connect(ref('a'),'test'));
  assert.throws(()=>w.connect({...ref('b'),source:'export'},'test'));
  w.connect(ref('b'),'test');w.start=ref('a');
  assert.throws(()=>w.connect(ref('b'),'test'));
  w.trail.push(ref('b'));w.clear();
  assert.equal(w.links.length+w.trail.length,0);
  assert.equal(w.start,null);
});
