import { parseExport } from './graph.mjs';

// Convert rendered order, ChatGPT exports and legacy Synapse maps into v1.
export function normalize(raw, source = 'export') {
  if(!raw||typeof (raw.id||raw.conversation_id)!=='string')throw Error('无效的会话');
  if (raw.schema != null && raw.schema !== 1 && raw.schema !== 0) throw Error('未知数据版本');
  if (!raw.mapping && Array.isArray(raw.nodes) && raw.nodes.length) {
    if(new Set(raw.nodes.map(n=>n?.id)).size!==raw.nodes.length)throw Error('重复的节点');
    if (!raw.nodes.every(n=>typeof n?.id==='string' && n.id && (n.role == null || ['user','assistant','tool','unknown'].includes(n.role))))
      throw Error('无效的节点');
    return {id:raw.id||raw.conversation_id,title:String(raw.title||'未命名会话'),schema:1,source,active:raw.nodes.some(n=>n.id===raw.active)?raw.active:raw.nodes.at(-1).id,nodes:raw.nodes.map(n => ({
      id:n.id,parent:typeof n.parent==='string'?n.parent:null,note:n.note,card:n.card,role:n.role ?? 'unknown', text:String(n.text ?? ''), source
    })) };
  }
  const [map] = parseExport([raw]);
  map.title=String(map.title);
  map.schema = 1;
  if(source==='page'&&['light','dark'].includes(raw.theme))map.theme=raw.theme;
  map.source = source;
  for (const node of map.nodes) {
    const entry = raw.mapping[node.id];
    const message = entry.message;
    const parts = message.content?.parts ?? [];
    const files = Array.isArray(message.metadata?.attachments) ? message.metadata.attachments : [];
    node.attachments = files.map(f => String(f.name ?? '附件'));
    node.media = Array.isArray(parts) && parts.some(p => p?.content_type === 'image_asset_pointer');
    node.type = node.media ? 'image' : node.attachments.length ? 'attachment' :
      message.content?.content_type === 'code' || node.text.includes('```') ? 'code' : 'text';
    if (node.media) node.text += '\n〔图片〕';
    if (node.attachments.length) node.text += '\n附件：' + node.attachments.join('、');
    node.source = source;
    if (source === 'page') {
      node.rich = entry.rich;
      node.version = entry.version;
      node.versionControl = entry.versionControl;
      node.explicitParent = entry.explicitParent;
    }
  }
  const by = new Map(map.nodes.map(n => [n.id,n]));
  const visited = new Set();
  while (map.active && !by.has(map.active) && !visited.has(map.active)) {
    visited.add(map.active);
    map.active = raw.mapping[map.active]?.parent;
  }
  if (!by.has(map.active)) map.active = map.nodes.at(-1).id;
  if (source === 'page') {
    const ordered = [];
    for (let n = by.get(map.active); n; n = by.get(n.parent)) {
      ordered.push(n);
      by.delete(n.id);
    }
    map.nodes = ordered.reverse();
  }
  return map;
}
