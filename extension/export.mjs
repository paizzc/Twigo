import {docx,xml,pagesFile} from './files.mjs';
const labels={user:'提问',assistant:'回答',tool:'工具',unknown:'消息'};
export const fileBase=s=>Array.from(String(s).normalize('NFC').replace(/[\x00-\x1f\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/g,'-')).slice(0,60).join('').replace(/[. ]+$/,'')||'摘录';
export function collect(tree,id,scope,notes,pair){
  const allowed=new Set();
  if(scope==='one'||scope==='branch'){
    if(pair)allowed.add(pair);
    allowed.add(id);
  }
  const nodes=[];
  for(const n of tree.order){
    const note=notes.get(n.id);
    if(scope==='branch'&&allowed.has(n.parent))allowed.add(n.id);
    if(!(scope==='all'||scope==='path'&&tree.active.has(n.id)||scope==='marked'&&note||allowed.has(n.id)))continue;
    nodes.push({id:n.id,parent:n.parent,role:n.role,text:n.text,...(note?{note}:{})});
  }
  return nodes;
}
export function dataset(nodes,title,active,includeNotes){
  if(!nodes.length)throw Error('没有选中内容');
  const ids=new Map(nodes.map((n,i)=>[n.id,'n'+(i+1)]));
  return {schema:1,id:'twigo-export',title,active:ids.get(active)??'n'+nodes.length,
    nodes:nodes.map(n=>({id:ids.get(n.id),parent:ids.get(n.parent)??null,role:n.role||'unknown',text:n.text,
      ...(includeNotes&&n.note?{note:n.note}:{}),...(n.card?{card:n.card}:{})}))};
}
function body(n){
  return [n.text,n.note?.tag?'标签 · '+n.note.tag:'',n.note?.memo?'批注 · '+n.note.memo:''].filter(Boolean).join('\n\n');
}
const heading=n=>(n.card||labels[n.role]||'消息')+' · '+n.id+(n.parent?' ← '+n.parent:'');
export function md(data,obsidian=false){
  const lines=obsidian?['---','tags: [twigo]','---','']:[];
  lines.push('# '+data.title);
  for(const n of data.nodes){
    lines.push('','## '+heading(n),'',body(n));
    if(obsidian){
      lines.push('','^zy-'+n.id);
      if(n.parent)lines.push('','上文 [[#^zy-'+n.parent+']]');
    }
  }
  return lines.join('\n')+'\n';
}
export async function makeFile(data,kind,check=()=>{}){
  const text=(s,type,ext=kind)=>({ext,blob:new Blob([s],{type:type+';charset=utf-8'})});
  if(kind==='json')return text(JSON.stringify(data,null,2),'application/json');
  if(kind==='md'||kind==='obsidian')return text(md(data,kind==='obsidian'),'text/markdown','md');
  if(kind==='html'){
    const html='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\'"><title>'+xml(data.title)+'</title><style>body{max-width:48rem;margin:auto;padding:2rem;font:16px/1.7 system-ui;overflow-wrap:anywhere}article{white-space:pre-wrap}h2{border-top:1px solid #ddd;padding-top:1rem;font-size:1.1rem}</style><h1>'+xml(data.title)+'</h1>'+
      data.nodes.map(n=>'<h2>'+xml(heading(n))+'</h2><article>'+xml(body(n))+'</article>').join('');
    return text(html,'text/html');
  }
  const lines=[{text:data.title,heading:true}];
  for(const n of data.nodes){
    lines.push({text:heading(n),heading:true});
    for(const line of body(n).split(/\r\n?|\n/))lines.push({text:line});
    lines.push({text:''});
  }
  if(kind==='txt')return text(lines.map(l=>l.text).join('\r\n'),'text/plain');
  if(kind==='docx')return {ext:kind,blob:docx(lines)};
  if(['pdf','svg','png'].includes(kind))return pagesFile(lines,kind,check);
  throw Error('格式不可用');
}
