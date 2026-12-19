// Runs in the extension panel only. Persist geometry, never the graph.
// Historic preview IDs are sequential and can change between visits.
function digest(value){
  let a=2166136261,b=0x9e3779b9;
  for(const c of value){
    const k=c.codePointAt(0);
    a=Math.imul(a^k,16777619);
    b=Math.imul(b^k,2246822519);
  }
  return [a,b].map(v=>(v>>>0).toString(16).padStart(8,'0')).join('');
}
function identities(tree){
  const keys=new Map(),seen=new Map();
  for(const n of tree.order){
    // Missing ancestry changes edges, not the identity of a marked turn.
    // A provisional local id is never itself used as a persistent key.
    let identity;
    if(n.tag)identity='tag:'+n.tag.key;
    else if(n.anchor?.startsWith('t'))identity='answer:'+n.anchor;
    else if(!/^(?:local|history):/.test(n.id))identity='web:'+n.id;
    else if(n.role==='assistant'&&n.anchor)identity='pair:'+n.anchor;
    else identity='fallback:'+JSON.stringify([keys.get(n.parent),n.role,n.text]);
    const key=digest(n.role+':'+identity);
    if(seen.has(key)){keys.delete(seen.get(key));continue;}
    keys.set(n.id,key);seen.set(key,n.id);
  }
  // Keep the original v1 keys. A unique Q/A fingerprint is a secondary
  // match when the page changes from turn ids to permanent message ids.
  const pairs=new Map(),ambiguous=new Set();
  for(const n of tree.order){
    if(n.role!=='assistant'||!n.anchor||n.anchor.startsWith('t'))continue;
    for(const id of [n.id,n.parent]){
      if(!keys.has(id))continue;
      if(pairs.has(id))ambiguous.add(id);
      pairs.set(id,digest('pair:'+tree.by.get(id).role+':'+n.anchor));
    }
  }
  for(const id of ambiguous)pairs.delete(id);
  return {keys,pairs};
}
const coord=v=>Number.isFinite(v)&&Math.abs(v)<1e8;
const valid=p=>p&&coord(p.x)&&coord(p.y);
const modes=['tree','path','questions','pairs','compact','detail'];
function points(rows){
  const map=new Map();
  if(Array.isArray(rows))for(const row of rows){
    if(!Array.isArray(row))continue;
    const [key,x,y]=row;
    if(typeof key==='string'&&/^[a-f0-9]{16}$/.test(key)&&coord(x)&&coord(y))map.set(key,{x,y});
  }
  return map;
}
function pack(map){return [...map].map(([id,p])=>[id,p.x,p.y]);}
function empty(){return {manual:new Map(),tree:new Map(),compact:new Map()};}
export function layoutMemory(cid,storage,onError){
  const key='twigo.layout.v1.'+digest(cid);
  const aliases=new Map();
  let pairs=new Map(),saved,keys=new Map(),axes=[empty(),empty()];
  try{
    const raw=JSON.parse(storage()?.getItem(key)||'null');
    if(raw?.v===1&&valid(raw.camera)&&Number.isFinite(raw.camera.z)&&raw.camera.z>=.00001&&raw.camera.z<=4&&
       typeof raw.horizontal==='boolean'&&modes.includes(raw.mode)){
      saved={v:1,camera:{x:raw.camera.x,y:raw.camera.y,z:raw.camera.z},horizontal:raw.horizontal,mode:raw.mode};
      if(Array.isArray(raw.aliases))for(const row of raw.aliases){
        if(Array.isArray(row)&&row.length===2&&row.every(k=>typeof k==='string'&&/^[a-f0-9]{16}$/.test(k)))aliases.set(...row);
      }
      for(const [i,axis] of axes.entries())for(const kind of Object.keys(axis))
        axis[kind]=points(raw.axes?.[i]?.[kind]);
    }
  }catch{onError();}
  function serialize(){
    if(!saved)return null;
    return JSON.stringify({...saved,aliases:[...aliases],axes:axes.map(a=>({
      manual:pack(a.manual),tree:pack(a.tree),compact:pack(a.compact)
    }))});
  }
  function commit(){
    try{
      const store=storage();
      if(!store){onError();return false;}
      if(!saved)store.removeItem(key);
      else store.setItem(key,serialize());
      return true;
    }catch{onError();return false;}
  }
  return {
    get saved(){return saved;},
    backup(){
      if(!saved)return null;
      return JSON.stringify({format:'twigo-layout-1',conversation:key,layout:JSON.parse(serialize())});
    },
    importBackup(text){
      // Validate the complete replacement before the single storage write.
      if(typeof text!=='string'||text.length>8*1024*1024)throw Error('size');
      const data=JSON.parse(text),next=data?.layout;
      if(data?.format!=='twigo-layout-1'||data.conversation!==key)throw Error('conversation');
      if(!Array.isArray(next?.axes)||next.axes.length!==2)throw Error('axes');
      for(const axis of next.axes)for(const kind of Object.keys(empty())){
        const rows=axis?.[kind];
        if(!Array.isArray(rows)||rows.some(r=>!Array.isArray(r)||r.length!==3)||points(rows).size!==rows.length)throw Error('points');
      }
      const trial=layoutMemory(cid,()=>({getItem:()=>JSON.stringify(next)}),()=>{});
      if(!trial.saved)throw Error('view');
      const clean=JSON.parse(trial.backup()).layout;
      if(!Array.isArray(next.aliases)||next.aliases.length!==clean.aliases.length)throw Error('aliases');
      storage().setItem(key,JSON.stringify(clean));
      saved=trial.saved;
      aliases.clear();
      for(const pair of clean.aliases)aliases.set(...pair);
      axes=clean.axes.map(axis=>({manual:points(axis.manual),tree:points(axis.tree),compact:points(axis.compact)}));
    },
    counts(horizontal){
      const pinned=axes[+horizontal].manual;
      let matched=0;
      for(const k of keys.values())if(pinned.has(k))matched++;
      return {matched,total:pinned.size};
    },
    bind(tree,horizontal){
      ({keys,pairs}=identities(tree));
      const occupied=new Set(keys.values());
      for(const [id,pair] of pairs){
        const prior=aliases.get(pair);
        if(prior&&!occupied.has(prior)&&!axes.some(a=>a.manual.has(keys.get(id)))){
          keys.set(id,prior);
          occupied.add(prior);
        }
      }
      const axis=axes[+horizontal];
      const translate=map=>{
        const rows=[];
        for(const [id,k] of keys)if(map.has(k))rows.push([id,map.get(k)]);
        return rows;
      };
      return {manual:translate(axis.manual),layouts:['tree','compact'].map(k=>[k,translate(axis[k])])};
    },
    write(state,horizontal,mode){
      const axis=axes[+horizontal];
      const update=(map,rows)=>{
        for(const [id,p] of rows){
          const k=keys.get(id);
          if(k&&valid(p))map.set(k,{x:p.x,y:p.y});
        }
      };
      update(axis.manual,state.manual);
      for(const [id,pair] of pairs)aliases.set(pair,keys.get(id));
      // Remember the surrounding lanes too, so siblings don't fill a
      // dragged card's former space after a cold start.
      if(axis.manual.size)for(const [k,rows] of state.layouts)
        if(k==='tree'||k==='compact')update(axis[k],rows);
      const {x,y,z}=state.camera;
      saved={v:1,horizontal,mode,camera:{x,y,z}};
      return commit();
    },
    reset(){aliases.clear();saved=undefined;axes=[empty(),empty()];return commit();}
  };
}
