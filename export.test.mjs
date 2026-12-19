import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,dataset,makeFile,md,fileBase} from './extension/export.mjs';
import {paginate,svg,pdf} from './extension/files.mjs';
import {graph} from './extension/tree.mjs';
import {example} from './extension/demo.mjs';
import {normalize} from './extension/model.mjs';
import {readFileSync} from 'node:fs';
const tree=graph(normalize(example()));
const notes=new Map([['r',{tag:'重要',memo:'private note'}]]);
const select=s=>collect(tree,'r',s,notes);
test('export scopes exclude other branches and unselected messages',()=>{
  assert.deepEqual(select('branch').map(n=>n.id),['r','q3','r3']);
  assert.deepEqual(select('marked').map(n=>n.id),['r']);
  assert.equal(select('all').length,9);
  assert.equal(select('path').length,6);
  assert.equal(select('one').length,1);
  assert.equal(collect(tree,'r','one',notes,'q2').length,2);
});
test('redact identifiers, preserve selected topology, restore optional annotations',async()=>{
  const d=dataset(select('all'),'摘录','r3',true);
  const restored=graph(normalize(JSON.parse(await (await makeFile(d,'json')).blob.text())));
  assert.equal(restored.forks,2);
  assert.equal(restored.active.size,6);
  assert.equal(restored.order.find(n=>n.note).note.memo,'private note');
  const single=dataset(select('one'),'摘录','r',false);
  assert.equal(single.nodes[0].parent,null);
  assert.ok(!JSON.stringify(single).includes('private note'));
  assert.equal(single.nodes[0].id,'n1');
  assert.match(md(d,true),/\[\[#\^zy-n1\]\]/);
});
test('safe HTML and filenames, portable DOCX ZIP and TXT',async()=>{
  const d=dataset([{id:'a',text:'<script>alert(1)</script> & 中文',role:'user'}],'标题','a',true);
  const html=await (await makeFile(d,'html')).blob.text();
  assert.ok(!html.includes('<script>'));
  assert.match(html,/&lt;script&gt;/);
  assert.match(await (await makeFile(d,'txt')).blob.text(),/中文/);
  const file=(await makeFile(d,'docx')).blob;
  assert.equal(await file.slice(0,2).text(),'PK');
  assert.match(await file.text(),/word\/document.xml/);
  assert.equal(fileBase('a:/b*?.'),'a--b--');
});
test('long CJK lines paginate without losing characters, SVG escapes user content',()=>{
  const text='中😀<>'.repeat(5000);
  const pages=paginate([{text}],{measureText:s=>({width:Array.from(s).length*24})});
  assert.ok(pages.length>1);
  assert.equal(pages.flat().map(l=>l.text).join(''),text);
  assert.ok(svg(pages[0]).includes('&lt;&gt;'));
});
test('PDF page tree and xref offsets are byte accurate',async()=>{
  const doc=pdf([new Uint8Array([255,216]),new Uint8Array([255,216])]);
  const buf=Buffer.from(await doc.arrayBuffer()),s=buf.toString('latin1');
  const pos=Number(s.match(/startxref\n(\d+)/)[1]);
  assert.ok(s.slice(pos).startsWith('xref'));
  assert.match(s,/\/Count 2/);
  for(const [i,m] of [...s.matchAll(/(\d{10}) 00000 n /g)].entries())assert.ok(s.slice(Number(m[1])).startsWith((i+1)+' 0 obj'));
});
test('reject duplicate node ids and ignore arbitrary live-only markup',()=>{
  assert.throws(()=>normalize({id:'x',nodes:[{id:'n'},{id:'n'}]}));
  assert.equal(normalize({id:'x',nodes:[{id:'n',rich:[{tag:'script'}]}]}).nodes[0].rich,undefined);
});
test('production permissions exclude automatic access and the storage API',()=>{
  const m=JSON.parse(readFileSync(new URL('./extension/manifest.json',import.meta.url)));
  assert.deepEqual(m.permissions,['activeTab','scripting','sidePanel']);
  assert.equal(m.host_permissions,undefined);
  assert.match(m.content_security_policy.extension_pages,/connect-src 'none'/);
});
