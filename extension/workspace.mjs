// Only explicit references, never the message text or the original map.
export function reference(source,map,node,index){
  if(!map?.id||!node?.id || !['page','demo','export'].includes(source))return null;
  if(source==='page' && (!/^[a-z0-9-]+$/i.test(map.id)||node.id.startsWith('local:')))return null;
  return {source,id:map.id,title:String(map.title||'未命名会话').slice(0,100),
    node:node.id,level:node.depth+1,index:source==='page'?null:index};
}
export const same=(a,b)=>a.source===b.source&&a.id===b.id&&a.index===b.index;
export class Workspace {
  links=[];
  trail=[];
  start=null;
  clear(){this.links=[];this.start=null;this.trail=[];}
  connect(to,label){
    const from=this.start;
    if(!from||!to||from.source!==to.source||same(from,to))throw Error('请在同一来源中选择另一条会话。');
    if(this.links.some(l=>same(l.from,from)&&same(l.to,to)&&l.from.node===from.node&&l.to.node===to.node))
      throw Error('这两个节点已关联。');
    this.links.push({from,to,label:label.trim().slice(0,40)||'延伸'});
    this.start=null;
  }
  remove(link){this.links=this.links.filter(l=>l!==link);}
}
