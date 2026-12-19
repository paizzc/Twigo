import test from 'node:test';
import assert from 'node:assert/strict';
import {markdown,renderMessage,safeLink} from './extension/reader.mjs';
import {example} from './extension/demo.mjs';
test('demo contains real headings, lists, a table, quote and code',()=>{
  const ast=markdown(example().mapping.r3.message.content.parts[0]);
  assert.deepEqual(ast.map(v=>v.tag),['p','h2','ol','table','blockquote','pre']);
  assert.equal(ast[5].lang,'python');
  assert.equal(ast[2].children[0].children[0].children[1].tag,'strong');
});
test('Markdown keeps unsafe markup as text, never loads images or non-http links',()=>{
  for(const link of ['javascript:alert(1)','data:text/html,foo','file:///etc/passwd','//evil.com'])assert.equal(safeLink(link),null);
  assert.equal(safeLink('https://example.org'),'https://example.org/');
  const ast=markdown('<img src=x onerror=foo>\n![test](https://example.org/x)\n[bad](javascript:alert)');
  assert.equal(ast[0].children[0],'<img src=x onerror=foo>');
  assert.equal(ast[0].children[2].tag,'a');
});
test('page structures rebuild safe elements and MathML without copying host properties',()=>{
  const seen=[];
  function el(tag){seen.push(tag);return {append(){},replaceChildren(){},setAttribute(){}};}
  const dom={createElement:el,createElementNS:(ns,t)=>el(t),createTextNode:x=>x};
  renderMessage(el('article'),{rich:[{tag:'script'},{tag:'img'},{tag:'math',children:[{tag:'msup'}]},{tag:'p',children:['text']}]},dom);
  assert.deepEqual(seen,['article','math','msup','p']);
});
