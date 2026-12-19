// Canonical graph v1. A v0 node list is accepted for the 0.1.x adapter.
export function graph(map, projected = false) {
  if ((map.schema ?? 0) > 1) throw new Error('不支持的地图版本');
  const by = new Map();
  for (const item of map.nodes) {
    if (!item.id || by.has(item.id)) continue;
    by.set(item.id, { ...item, source: item.source ?? map.source ?? 'page' });
  }
  const done = new Set();
  for (const n of by.values()) {
    const trail = new Set();
    for (let p = n; p && !done.has(p.id); p = by.get(p.parent)) {
      trail.add(p.id);
      if (!by.has(p.parent) || trail.has(p.parent)) {
        p.parent = null;
        break;
      }
    }
    for (const id of trail) done.add(id);
  }
  const children = new Map([[null, []]]);
  const edges = [];
  for (const n of by.values()) {
    const group = children.get(n.parent) ?? [];
    group.push(n.id);
    children.set(n.parent, group);
    if (n.parent) edges.push({ from:n.parent, to:n.id, evidence:n.evidence ??
      (n.source === 'page' ? 'order' : 'mapping') });
  }
  const active = new Set();
  for (let n = by.get(map.active); n; n = by.get(n.parent)) active.add(n.id);
  const order = [];
  const stack = [...children.get(null)].reverse();
  while (stack.length) {
    const id = stack.pop();
    const n = by.get(id);
    n.depth = n.parent ? by.get(n.parent).depth + 1 : 0;
    order.push(n);
    const kids = children.get(id) ?? [];
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const n = order[i];
    const kids = children.get(n.id) ?? [];
    n.below = kids.reduce((sum, id) => sum + 1 + by.get(id).below, 0);
    n.branch = kids.length > 1;
    if (n.branch) {
      const roles = new Set(kids.map(k=>by.get(k).role));
      for (const k of kids) {
        const node = by.get(k);
        if (!projected && roles.size === 1 && node.source !== 'page') {
          node.observed = kids.length;
          node.kind = node.role === 'user' ? 'edit' : 'regenerate';
          node.alternative = !active.has(k);
        }
      }
    }
  }
  return { schema:1, by, children, edges, order, active,
    forks:order.filter(n => n.branch).length };
}

export function relatives(tree, id) {
  const parents = new Set(), descendants = new Set();
  for (let n = tree.by.get(id); n?.parent; n = tree.by.get(n.parent)) parents.add(n.parent);
  const stack = [...(tree.children.get(id) ?? [])];
  while (stack.length) {
    const key = stack.pop();
    descendants.add(key);
    for (const c of tree.children.get(key) ?? []) stack.push(c);
  }
  return { parents, descendants };
}

export function project(tree, mode, folded = new Set(), trim = false) {
  const projected = [], alias = new Map(), hidden = new Set();
  const allowed = n => (mode !== 'path' && !trim) || tree.active.has(n.id);
  for (const n of tree.order) {
    if (!allowed(n)) continue;
    const parent = alias.get(n.parent) ?? null;
    if (mode === 'questions' && n.role !== 'user') {
      alias.set(n.id, parent);
      continue;
    }
    if (mode === 'pairs' && n.role === 'user' &&
        tree.children.get(n.id)?.some(id => allowed(tree.by.get(id))) &&
        tree.children.get(n.id).every(id => tree.by.get(id).role === 'assistant')) {
      alias.set(n.id, parent);
      continue;
    }
    const q = mode === 'pairs' && n.role === 'assistant' && tree.by.get(n.parent);
    const paired = q?.role === 'user' && alias.get(q.id) !== q.id;
    projected.push({ ...n, parent, question:paired ? q : undefined,
      text:paired ? q.text + '\n\n' + n.text : n.text });
    alias.set(n.id,n.id);
  }
  const result = graph({ nodes:projected, active:alias.get([...tree.active][0]) },true);
  for (const n of result.order) {
    if (hidden.has(n.parent) || folded.has(n.parent)) hidden.add(n.id);
  }
  const visible = result.order.filter(n => !hidden.has(n.id));
  for (const n of visible) if (n.question && (!alias.get(n.question.id) || tree.active.has(n.id) ||
      !result.by.get(alias.get(n.question.id))?.question)) alias.set(n.question.id,n.id);
  return { ...result, visible, alias, hidden };
}

// Each subtree occupies contiguous leaf lanes, so sibling subtrees never overlap.
export function arrange(nodes, horizontal = false) {
  const children = new Map(), pos = new Map(), offsets = [20];
  const sizes = [];
  for (const n of nodes) {
    const list = children.get(n.parent) ?? [];
    list.push(n.id);
    children.set(n.parent, list);
    sizes[n.depth] = Math.max(sizes[n.depth] || 0, horizontal ? n.w : n.h);
  }
  for (const size of sizes) offsets.push(offsets.at(-1) + size + 38);
  // Reserve the largest of the parent and all its child footprints.
  // This also prevents tall interior cards from overlapping adjacent lanes.
  const spans = new Map(), starts = new Map(), gap = 18;
  for (let i=nodes.length-1; i>=0; i--) {
    const n = nodes[i], kids = children.get(n.id) ?? [];
    const inner = kids.reduce((s,k)=>s+spans.get(k)+gap,-gap);
    spans.set(n.id,Math.max(horizontal ? n.h : n.w,inner));
  }
  function distribute(parent, start, width) {
    const keys = children.get(parent) ?? [];
    const inner = keys.reduce((s,k)=>s+spans.get(k)+gap,-gap);
    let cursor = start + ((width ?? inner)-inner)/2;
    for (const k of keys) {
      starts.set(k,cursor);
      cursor += spans.get(k)+gap;
    }
  }
  distribute(null,20);
  for (const n of nodes) {
    const along=offsets[n.depth], lane=starts.get(n.id)+spans.get(n.id)/2;
    pos.set(n.id,horizontal ? {x:along,y:lane-n.h/2} : {x:lane-n.w/2,y:along});
    distribute(n.id,starts.get(n.id),spans.get(n.id));
  }
  return pos;
}
