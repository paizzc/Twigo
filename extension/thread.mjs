// The physical page remains chronological. Only this projection re-parents
// messages. Never use the projected parent to locate the web composer.
import {graph} from './tree.mjs';
import {displayLinks} from './branch.mjs';

const marker=/^\[Twigo v1 id=([a-f0-9]{16}) parent=([at][a-f0-9]{16})\] /;
const intro='接续原提问（仅作引用）';
const instruction='。请沿该分支回答，忽略旁支。当前问题：';
export function parseTurn(text){
  const m=marker.exec(text);
  if(!m)return;
  let question=text.slice(m[0].length),quote;
  if(question.startsWith(intro)){
    const json=/^"(?:[^"\\]|\\.)*"/.exec(question.slice(intro.length))?.[0];
    if(!json)return;
    try{quote=JSON.parse(json);}catch{return;}
    const end=intro.length+json.length;
    if(!quote.trim()||!question.startsWith(instruction,end))return;
    question=question.slice(end+instruction.length);
  }else if(question.startsWith('问题：'))question=question.slice(3);
  else return;
  if(question.trim())return {key:'t'+m[1],parent:m[2],question,quote};
}

// Older, untagged turns have no Twigo ID. Anchor the question/answer pair
// by content because preview IDs are temporary. Reject ambiguous matches.
function fingerprint(q,a){
  let x=2166136261,y=0x9e3779b9;
  for(const c of JSON.stringify([q,a])){
    x=Math.imul(x^c.codePointAt(0),16777619);
    y=Math.imul(y^c.codePointAt(0),2246822519);
  }
  return 'a'+[x,y].map(v=>(v>>>0).toString(16).padStart(8,'0')).join('');
}
export function threadGraph(map){
  const raw=graph(map),legacy=displayLinks(raw);
  const nodes=map.nodes.map(n=>({... (legacy.get(n.id)||n)}));
  const by=new Map(nodes.map(n=>[n.id,n])),answers=new Map(),tags=new Map();
  const order=new Map(nodes.map((n,i)=>[n.id,i]));
  for(const n of nodes){
    if(n.role!=='user')continue;
    const tag=parseTurn(n.text);
    if(tag){
      n.tag=tag;n.text=tag.question;
      tags.set(tag.key,(tags.get(tag.key)||0)+1);
    }else if(n.resumed)n.text=n.questionText;
  }
  for(const a of nodes){
    const q=by.get(a.parent);
    if(a.role!=='assistant'||q?.role!=='user')continue;
    const key=q.tag?.key||fingerprint(q.text,a.text);
    a.anchor=key;
    answers.set(key,answers.has(key)||tags.get(key)>1?null:a);
  }
  for(const n of nodes){
    if(n.anchor&&answers.get(n.anchor)!==n)n.anchor=undefined;
    if(!n.tag)continue;
    const a=answers.get(n.tag.parent);
    const q=by.get(a?.parent);
    if(!a||a.detached||tags.get(n.tag.key)!==1||
       (!a.alternative&&order.get(a.id)>=order.get(n.id))||
       (n.tag.quote!==undefined&&n.tag.quote!==q?.text)){
      n.parent=null;n.unresolved=true;continue;
    }
    n.parent=a.id;n.evidence='twigo';
  }
  // Validate chronological references before sorting into stable map lanes.
  nodes.sort((a,b)=>(a.slot??0)-(b.slot??0));
  const result=graph({...map,nodes},true);
  for(const n of result.order){
    if(n.tag&&!n.parent||result.by.get(n.parent)?.unresolved)n.unresolved=true;
  }
  return result;
}

export function appendPlan(tree,map,id,key){
  const selected=tree.by.get(id);
  const a=selected?.role==='user'?tree.by.get(selected.parent):selected;
  const q=tree.by.get(a?.parent),tail=tree.by.get(map.active);
  if(!a||a.role!=='assistant'||a.detached||a.unresolved||!a.anchor||q?.role!=='user')
    throw Error('缺少唯一的上轮问答，请先加载完整路径。');
  if(!tail||tail.role!=='assistant'||tail.cached||tail.alternative||map.segments>1)
    throw Error('请等待回答完成，将网页滚动到底部再试。');
  const switching=a.id!==tail.id;
  if(switching&&(q.media||q.attachments?.length||!q.text||/^〔(图片|附件)〕$/.test(q.text)))
    throw Error('无法只用原提问还原附件，请选择文字问答。');
  const header='[Twigo v1 id='+key+' parent='+a.anchor+'] ';
  const context=header+(switching?intro+JSON.stringify(q.text)+instruction:'问题：');
  return {conversationId:map.id,id:tail.id,text:tail.text,next:null,via:a.id,context,switching};
}
