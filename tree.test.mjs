import test from 'node:test';
import assert from 'node:assert/strict';
import { graph, project, arrange, relatives } from './extension/tree.mjs';
import { normalize } from './extension/model.mjs';
import { example } from './extension/demo.mjs';
import { SeenPath, ObservedVersions } from './extension/history.mjs';

const raw = example();
const tree = graph(normalize(raw));
const ids = v => v.visible.map(n=>n.id);
test('export retains two branch points, paths, descendants and original metadata',()=>{
  assert.equal(tree.forks,2);
  assert.equal(tree.edges.length,8);
  assert.equal(tree.active.size,6);
  assert.equal(tree.by.get('a').below,7);
  assert.deepEqual([...relatives(tree,'q2').parents],['a','q']);
  assert.equal(relatives(tree,'q2').descendants.size,4);
  assert.ok(tree.edges.every(e=>e.evidence==='mapping'));
});
test('all six views keep the expected nodes and group alternate answers independently',()=>{
  for(const [mode,size] of Object.entries({tree:9,path:6,questions:4,pairs:5,compact:9,detail:9})){
    const v=project(tree,mode);
    assert.equal(v.visible.length,size,mode);
    assert.ok(v.visible.every(n=>!n.parent || ids(v).includes(n.parent)));
  }
  const pairs=project(tree,'pairs');
  assert.equal(pairs.by.get('alt').question.id,'q2');
  assert.equal(pairs.by.get('r').question.id,'q2');
  assert.equal(pairs.alias.get('q2'),'r');
  assert.equal(project(tree,'questions').by.get('q3').parent,'q2');
});
test('fold and trim do not mutate the raw tree',()=>{
  assert.equal(project(tree,'tree',new Set(['q2'])).hidden.size,4);
  assert.equal(project(tree,'tree',new Set(),true).visible.length,6);
  assert.equal(tree.order.length,9);
});
test('long chains, orphans, duplicate IDs and cycles are bounded',()=>{
  const nodes=Array.from({length:10000},(_,i)=>({id:String(i),parent:String(i-1)}));
  nodes[0].parent='9999';
  const t=graph({nodes:[...nodes,{id:'x',parent:'ghost'},{id:'x'}],active:'9999'});
  assert.equal(t.order.length,10001);
  assert.equal(t.by.get('x').parent,null);
  assert.equal(t.edges.length,9999);
});
test('two orientations keep variable height node rectangles separate',()=>{
  for(const horizontal of [true,false]){
    const nodes=tree.order.map((n,i)=>({...n,w:192,h:48+13*i}));
    const positions=arrange(nodes,horizontal);
    for (const a of nodes) for(const b of nodes) if(a!==b){
      const p=positions.get(a.id), q=positions.get(b.id);
      assert.ok(p.x+a.w<=q.x || q.x+b.w<=p.x || p.y+a.h<=q.y || q.y+b.h<=p.y);
    }
  }
});
test('legacy records, attachment metadata, image markers and future schemas',()=>{
  assert.equal(normalize({id:'a',nodes:[{id:'q',text:'ok'}]}).schema,1);
  assert.throws(()=>normalize({schema:2}));
  const item=example();
  item.mapping.q.message.metadata={attachments:[{name:'figure.png'}]};
  item.mapping.q.message.content.parts.push({content_type:'image_asset_pointer'});
  const first=normalize(item).nodes[0];
  assert.match(first.text,/figure.png/);
  assert.equal(first.type,'image');
});
function session(){
  const windows=new SeenPath(), versions=new ObservedVersions();
  return (keys,version)=>versions.apply(windows.merge({ id:'x', active:keys.at(-1),
    nodes:keys.map((id,i)=>({id,role:id.startsWith('q')?'user':'assistant',text:id,
      explicitParent:version?undefined:keys[i-1], version:version && i===2?{index:version,total:2}:undefined})) }));
}
test('editing an earlier question retains both downstream answers and nested alternative',()=>{
  const visit=session();
  visit(['q','a','q2','r','q3','s']);
  visit(['q','a','q2','alt']);
  const result=visit(['q','a','q4','new']);
  const g=graph(result);
  assert.equal(g.forks,2);
  assert.equal(g.by.get('q2').kind,'edit');
  assert.equal(g.by.get('s').parent,'q3');
  assert.equal(g.by.get('r').alternative,true);
  assert.equal(g.by.get('q4').kind,'edit');
  assert.ok(!g.active.has('q2'));
});
test('different version indices on a shared predecessor retain the old path',()=>{
  const visit=session();
  visit(['q','a','q2','r'],1);
  const old=visit(['q','a','q4','new'],2);
  assert.equal(graph(old).forks,1);
  assert.equal(graph(old).by.get('q2').evidence,'version-control');
});

test('switching back restores all nested branches but marks only the chosen route active',()=>{
  const visit=session();
  visit(['q','a','q2','r','q3','s']);
  visit(['q','a','q2','alt']);
  visit(['q','a','q4','new']);
  const g=graph(visit(['q','a','q2','r','q3','s']));
  assert.equal(g.forks,2);
  assert.equal(g.active.size,6);
  assert.equal(g.by.get('new').alternative,true);
  assert.equal(g.by.get('s').alternative,undefined);
});

test('unproven path changes stay readable but do not claim a shared parent',()=>{
  const cache=new SeenPath(), archive=new ObservedVersions();
  const visit=ids=>archive.apply(cache.merge({id:'c',active:ids.at(-1),
    nodes:ids.map((id,i)=>({id,role:i%2?'assistant':'user'}))}));
  visit(['q','a','follow','reply']);
  const map=visit(['q','b']);
  assert.equal(map.detached,1);
  const g=graph(map);
  assert.equal(g.by.get('a').parent,null);
  assert.equal(g.by.get('reply').parent,'follow');
  assert.equal(g.forks,0);
});
