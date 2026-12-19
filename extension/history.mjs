import {previewText} from './branch.mjs';
// One panel connection, one conversation. Edges mean observed order only.
// Disjoint windows stay separate until an overlapping window bridges them.
export class SeenPath {
  #id;
  #segments = [];

  clear() {
    this.#id = undefined;
    this.#segments = [];
  }

  merge(map) {
    if (this.#id !== map.id) this.clear();
    this.#id = map.id;
    const mounted = new Set(map.nodes.map(n => n.id));
    let path = map.nodes;
    let changed = false;
    const separate = [];
    let insertAt;
    for (const segment of this.#segments) {
      const index = new Map(path.map((n, i) => [n.id, i]));
      const first = segment.findIndex(n => index.has(n.id));
      if (first < 0) {
        separate.push(segment);
        continue;
      }
      insertAt ??= separate.length;
      const offset = first - index.get(segment[first].id);
      // Do not splice a competing answer or a reordered window into an old
      // suffix. Retain the new observation and invalidate conflicting edges.
      const compatible = segment.every((old, i) => {
        const fresh = path[i - offset];
        if (!fresh) return !index.has(old.id);
        return old.id === fresh.id && old.role === fresh.role;
      });
      if (!compatible) {
        changed = true;
        continue;
      }
      path = [
        ...segment.slice(0, Math.max(0, offset)),
        ...path,
        ...segment.slice(Math.max(0, offset + path.length))
      ];
    }
    separate.splice(insertAt ?? separate.length, 0, path);
    this.#segments = separate;
    const nodes = separate.flatMap(segment => segment.map((n, i) => ({
      ...n, parent: segment[i - 1]?.id ?? null, cached: !mounted.has(n.id)
    })));
    return { ...map, nodes, mounted: mounted.size, segments: separate.length, changed };
  }
}

// Archive observed paths independently from the currently mounted scroll windows.
// A changed order alone never proves a version relationship.
export class ObservedVersions {
  #conversation;
  #archive = new Map();
  // Called only after the web page echoes the new prompt beneath the
  // verified parent. Some renderers reuse turn IDs across edits.
  #confirmed=new Set();
  #serial=0;
  importPaths(map,groups){
    if(this.#conversation!==map.id)return 0;
    const by=new Map(map.nodes.map(n=>[n.id,n]));
    const initial=!map.nodes.some(n=>n.alternative);
    const latest=new Set();
    let added=0;
    for(const {id,parent,old,rows} of groups){
      const node=by.get(id),anchor=by.get(parent);
      if(!node||node.alternative||node.text!==old||node.parent!==parent||node.role!=='user'||
          !anchor||anchor.role!=='assistant'||anchor.alternative||!Array.isArray(rows)||!rows.length||rows.length%2||
          rows.some((r,i)=>!r?.text||typeof r.text!=='string'||r.role!==(i%2?'assistant':'user')))continue;
      if(initial)latest.add(id);
      let key=parent;
      for(const row of rows){
        const role=row.role,text=role==='user'?previewText(row.text):row.text;
        const matches=[...this.#archive.values()].filter(n=>n.parent===key&&n.role===role&&n.text===text);
        if(matches.length>1)break;
        if(matches.length){key=matches[0].id;continue;}
        this.#confirmed.add(key);
        const uid='history:'+ (++this.#serial);
        this.#archive.set(uid,{id:uid,parent:key,role,text,archived:true,source:'page',preview:true});
        key=uid;added++;
      }
    }
    // Preview pages arrive oldest first. The current (newest) version
    // should not move ahead of them on a cold open.
    for(const id of latest){
      const n=this.#archive.get(id);
      if(n){this.#archive.delete(id);this.#archive.set(id,n);}
    }
    return added;
  }
  confirmEdit(parent,oldId){
    if(this.#archive.get(oldId)?.parent!==parent)return;
    this.#confirmed.add(parent);
    const descendants=new Set([oldId]);
    const ids=new Map();
    const queue=[oldId],kids=new Map();
    for(const n of this.#archive.values()){
      if(!kids.has(n.parent))kids.set(n.parent,[]);
      kids.get(n.parent).push(n.id);
    }
    for(let i=0;i<queue.length;i++){
      for(const child of kids.get(queue[i])||[])if(!descendants.has(child)){
        descendants.add(child);queue.push(child);
      }
    }
    for(const key of descendants)ids.set(key,'history:'+ (++this.#serial));
    // Preserve first-seen order when a web turn is retired or its ID reused.
    const previous=this.#archive;
    this.#archive=new Map();
    for(const [key,node] of previous){
      if(!ids.has(key)){this.#archive.set(key,node);continue;}
      const id=ids.get(key);
      if(this.#confirmed.delete(key))this.#confirmed.add(id);
      this.#archive.set(id,{...node,id,parent:ids.get(node.parent)??node.parent,
        explicitParent:ids.get(node.explicitParent)??node.explicitParent,archived:true});
    }
    return ids;
  }

  clear() {
    this.#conversation = undefined;
    this.#archive.clear();this.#confirmed.clear();
  }
  apply(map) {
    if (this.#conversation !== map.id) this.clear();
    this.#conversation = map.id;
    const live = new Map(map.nodes.map(n => [n.id, { ...n }]));
    // A window beginning mid-path may omit its parent. A detached first
    // node must not erase a previously verified connection.
    for (const n of live.values()) {
      const old = this.#archive.get(n.id);
      if (old && !n.version && old.version && old.role === n.role) n.version = old.version;
      if (old && !n.explicitParent && old.explicitParent === n.parent) n.explicitParent = old.explicitParent;
    }
    const prior = this.#archive;
    for (const n of live.values()) {
      const old = prior.get(n.id);
      const original = n.explicitParent || old?.parent;
      if (!n.parent && original && prior.has(original) && !live.has(original)) {
        // Recover a prefix lost when SeenPath replaced a conflicting suffix.
        let parent = original;
        const chain = new Set([n.id]);
        while (parent && prior.has(parent) && !chain.has(parent) && !live.has(parent)) {
          chain.add(parent);
          parent = prior.get(parent).parent;
        }
        if (!parent) {
          n.parent = original;
          chain.delete(n.id);
          for (const id of chain) live.set(id,{...prior.get(id), cached:true});
        }
      }
      n.evidence = n.parent && n.parent === n.explicitParent ? 'parent-id' : 'order';
    }
    for (const n of live.values()) prior.set(n.id,{...n});
    const children = new Map();
    for (const n of prior.values()) {
      const group = children.get(n.parent) ?? [];
      group.push(n);
      children.set(n.parent,group);
    }
    const result = new Map(live);
    let forks = 0;
    const stack = [...live.values()];
    // A mounted edit can begin at the first prompt. Keep distinct root
    // paths without drawing an edge to an invented visible ancestor.
    const roots = children.get(null) ?? [];
    for (const root of roots) {
      if (root.role !== 'user' || !root.explicitParent) continue;
      const peers = roots.filter(s => s.role === 'user' && root.explicitParent === s.explicitParent);
      if (peers.length > 1 && result.has(root.id)) {
        Object.assign(result.get(root.id),{observed:peers.length,kind:'edit'});
      }
    }
    while (stack.length) {
      const n = stack.pop();
      const siblings = children.get(n.parent) ?? [];
      if (!n.parent || (!this.#confirmed.has(n.parent)&&(n.id.startsWith('local:')||n.parent.startsWith('local:'))) ||
          !result.has(n.parent) || result.get(n.parent).role === n.role) continue;
      const candidates = siblings.filter(s => s.id !== n.id && !result.has(s.id) &&
        !s.id.startsWith('local:') && s.role === n.role &&
        ((s.archived&&this.#confirmed.has(n.parent)) || (s.explicitParent === n.parent && n.explicitParent === n.parent) ||
         (s.version && n.version && s.version.index !== n.version.index &&
          s.version.total === n.version.total &&
          !s.explicitParent && !n.explicitParent)));
      if (candidates.length) forks++;
      for (const other of candidates) {
        const todo = [other];
        while (todo.length) {
          const item = todo.pop();
          if (result.has(item.id)) continue;
          result.set(item.id, { ...item, alternative:true, cached:true,
            evidence:item.archived?'confirmed-edit':item === other && !item.explicitParent ? 'version-control' : item.evidence });
          for (const child of children.get(item.id) ?? []) {
            if (child.archived||!child.explicitParent || child.explicitParent === item.id) todo.push(child);
          }
        }
      }
    }
    // Preserve unresolved paths as separate fragments. Never infer a
    // shared parent solely from the place at which the visible path changed.
    let detached = 0;
    for (const n of prior.values()) {
      if (result.has(n.id)) continue;
      const boundary = !n.parent || live.has(n.parent) || !prior.has(n.parent);
      if (boundary) detached++;
      result.set(n.id,{...n, parent:boundary ? null : n.parent, detached:true, alternative:true,cached:true});
    }
    const nodes = [...result.values()];
    for (const n of nodes) {
      const group = children.get(n.parent);
      if (!n.parent || n.detached || group.length < 2) continue;
      const peers = group.filter(s => !result.get(s.id)?.detached && n.role === s.role);
      if (peers.length > 1) {
        n.observed = peers.length;
        n.kind = n.role === 'user' ? 'edit' : 'regenerate';
      }
    }
    let slot=0;
    for(const id of prior.keys())result.get(id).slot=slot++;
    const leaf = map.nodes.at(-1);
    return { ...map, detached, active:map.segments === 1 ? leaf?.id ?? map.active : map.active, nodes, forks };
  }
}
