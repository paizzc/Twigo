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

import {displayVisuals} from './extension/reader.mjs';
test('source cards deduplicate URLs and never load external resources',()=>{
  function el(tag){return {tag,children:[],append(...nodes){this.children.push(...nodes);},replaceChildren(){}};}
  const target=el('article'),dom={createElement:el,createTextNode:x=>x};
  renderMessage(target,{text:'[Paper](https://example.org/p) [Again](https://example.org/p) [X](javascript:alert)'},dom);
  const section=target.children.at(-1);
  assert.equal(section.className,'sources');assert.equal(section.children.length,2);
  assert.equal(section.children[1].href,'https://example.org/p');
  assert.equal(section.children[1].rel,'noopener noreferrer');
});
test('reader accepts only snapshot images and keeps fallback until loaded',()=>{
  const wrap={textContent:'Plot · Open image',querySelector:()=>null,replaceChildren(img){this.img=img;}};
  const target={querySelector:()=>wrap};
  let created;
  const dom={createElement:()=>created={}};
  displayVisuals(target,[{slot:0,src:'https://example.org/tracker'},{slot:0,src:'data:text/html,bad'}],dom);
  assert.equal(created,undefined);
  displayVisuals(target,[{slot:0,src:'data:image/png;base64,AAA'}],dom);
  assert.equal(wrap.img,undefined);created.onload();assert.equal(wrap.img.alt,'Plot');
});
