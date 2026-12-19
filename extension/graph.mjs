export function parseExport(input) {
  if (!Array.isArray(input)) throw new Error('请选择包含会话数组的 JSON 文件');
  const maps = input.filter(chat => chat?.mapping && (chat.id || chat.conversation_id)).map(chat => {
    const mapping = new Map(Object.entries(chat.mapping));
    const nodes = Array.from(mapping, ([id, entry]) => {
      const message = entry?.message;
      if (!message || !['user', 'assistant', 'tool'].includes(message.author?.role)) return null;
      const parts = message.content?.parts;
      const text = (Array.isArray(parts) ? parts.filter(part => typeof part === 'string').join('\n') : message.content?.text) || '〔无纯文本内容〕';
      return { id, parent: entry.parent, role: message.author.role, text };
    }).filter(Boolean);
    const visible = new Set(nodes.map(node => node.id));
    for (const node of nodes) {
      const seen = new Set([node.id]);
      let parent = node.parent;
      while (parent && !visible.has(parent) && !seen.has(parent)) {
        seen.add(parent);
        parent = mapping.get(parent)?.parent;
      }
      node.parent = visible.has(parent) && !seen.has(parent) ? parent : null;
    }
    return { id: chat.id || chat.conversation_id, title: chat.title || '未命名会话', active: chat.current_node, nodes };
  }).filter(map => map.nodes.length);
  if (!maps.length) throw new Error('文件中没有可展示的会话');
  return maps;
}
