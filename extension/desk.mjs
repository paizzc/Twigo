import {collect,dataset,makeFile,fileBase} from './export.mjs';

export function createDesk($,get,refresh,jump,hide,t=s=>s,dom=document){
  const notes=new Map(),cards=[];
  const dialog=$('desk'),msg=$('feedback'),scope=$('scope'),format=$('format');
  let editing,target,preview,serial=0,version=0;
  const urls=new Set();
  function clear(){
    version++;editing=target=preview=null;
    for(const id of ['memo','cardName','tag'])$(id).value='';
    for(const id of ['preview','feedback','count'])$(id).textContent='';
    $('library').replaceChildren();$('annotations').replaceChildren();
    $('withNotes').checked=false;lock(false);
  }
  function close(){if(dialog.open)dialog.close();clear();}
  function reset(all=false){
    close();notes.clear();
    if(all){cards.length=0;for(const url of urls)URL.revokeObjectURL(url);urls.clear();}
  }
  function start(section,title){
    hide();clear();
    for(const key of ['shelf','editBox','output'])$(key).hidden=key!==section;
    $('deskTitle').textContent=t(title);
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  function edit(node,card){
    start('editBox',node?'标注节点':'知识卡片');
    target=node;editing=card;
    $('tagLine').hidden=!node;$('nameLine').hidden=!!node;
    $('removeEntry').hidden=node?!notes.has(node.id):!cards.includes(card);
    $('bodyLabel').textContent=t(node?'批注':'卡片正文');
    $('cardName').value=card?.card||'';
    $('tag').value=notes.get(node?.id)?.tag||'';
    $('memo').value=node?notes.get(node.id)?.memo||'':card?.text||'';
    $('memo').focus?.();
  }
  function row(list,title,open,action,fn){
    const div=dom.createElement('div');div.className='item';
    for(const [label,click] of [[title,open],[t(action),fn]]){
      const b=dom.createElement('button');b.textContent=label;b.onclick=click;div.append(b);
    }
    $(list).append(div);
  }
  function shelf(){
    start('shelf','标注与知识卡片');
    for(const [id,note] of notes){
      const n=get().tree?.by.get(id);if(!n)continue;
      row('annotations','L'+(n.depth+1)+' · '+(note.tag||note.memo||n.text).slice(0,56),()=>edit(n),'定位',()=>{close();jump(id);});
    }
    for(const c of cards)row('library',c.card,()=>edit(null,c),'导出',()=>output('card',c));
    if(!notes.size)$('annotations').textContent=t('点击地图节点添加标注。');
    if(!cards.length)$('library').textContent=t('可从节点摘录，也可以新建空白卡片。');
    $('sendCards').disabled=!cards.length;
  }
  $('saveEntry').onclick=()=>{
    const memo=$('memo').value.trim();
    if(target){
      notes.set(target.id,{tag:$('tag').value.trim(),memo});refresh();
    }else{
      if(!memo){msg.textContent=t('请填写卡片正文。');return;}
      const changes={text:memo,card:$('cardName').value.trim()||memo.slice(0,36)};
      if(cards.includes(editing))Object.assign(editing,changes);
      else cards.push({id:'card'+(++serial),role:'user',parent:null,...changes});
    }
    shelf();
  };
  $('removeEntry').onclick=()=>{
    if(target){notes.delete(target.id);refresh();}
    else if(cards.includes(editing))cards.splice(cards.indexOf(editing),1);
    shelf();
  };
  function update(){
    const {tree,id,pair}=get();
    const items=scope.value==='cards'?cards:scope.value==='card'?[editing]:
      tree?collect(tree,id,scope.value,notes,pair):[];
    const isCard=scope.value.startsWith('card');
    $('withNotes').disabled=isCard;
    preview=items.length?dataset(items,isCard?t('知识卡片'):t('对话摘录'),id,!isCard&&$('withNotes').checked):null;
    $('count').textContent=t('将导出')+' '+items.length+' '+t('条')+' · '+t('仅限已读取内容');
    $('preview').textContent=preview?preview.nodes.slice(0,40).map(n=>
      [n.card||n.id,n.text.slice(0,160)+(n.text.length>160?'…':''),n.note?.tag,n.note?.memo?.slice(0,80)].filter(Boolean).join('\n')).join('\n\n')+
      (items.length>40?'\n…':''):t('没有选中内容');
    $('formatTip').textContent=t(({pdf:'图片型 PDF，文字不可选中。',png:'多页图片会打包为 ZIP。',svg:'多页图片会打包为 ZIP。',json:'可重新导入。文件不含原会话 ID。',obsidian:'保存到 Obsidian 仓库，包含块引用。'})[format.value]||'文件保存在浏览器下载目录。');
    $('saveFile').disabled=!preview;
    msg.textContent='';
  }
  function output(kind,card){
    start('output','选择内容并导出');
    editing=card;
    for(const opt of scope.options)opt.disabled=opt.value==='card'?!card:opt.value==='cards'?!cards.length:!get().tree;
    scope.value=kind;format.value='md';update();
  }
  function lock(on){
    for(const el of [scope,format,$('saveFile')])el.disabled=on;
    $('withNotes').disabled=on||scope.value.startsWith('card');
  }
  $('saveFile').onclick=async()=>{
    if(!preview)return;
    const ticket=++version;
    const check=()=>{if(ticket!==version)throw Error('cancel');};
    const title=preview.title;
    lock(true);msg.textContent=t('正在生成文件…');
    try{
      const {ext,blob}=await makeFile(preview,format.value,check);
      check();
      const a=dom.createElement('a'),url=URL.createObjectURL(blob);
      urls.add(url);a.href=url;a.download=fileBase('Twigo-'+title)+'-'+Date.now()+'.'+ext;
      setTimeout(()=>{URL.revokeObjectURL(url);urls.delete(url);},30000);
      a.click();msg.textContent=t('已请求下载，请在浏览器下载列表中查看。');
    }catch(e){if(version===ticket)msg.textContent=t(e.message.startsWith('超过')?e.message:'生成失败，请缩小范围后重试。');}
    finally{if(ticket===version)lock(false);}
  };
  scope.onchange=format.onchange=$('withNotes').onchange=update;
  $('leave').onclick=close;
  dialog.oncancel=e=>{e.preventDefault();close();};
  $('collection').onclick=shelf;
  $('blank').onclick=()=>edit(null,null);
  $('sendCards').onclick=()=>output('cards');
  $('annotate').onclick=()=>edit(get().tree.by.get(get().id));
  $('card').onclick=()=>edit(null,{text:get().text});
  $('exportNode').onclick=$('exportAll').onclick=()=>output('one');
  return {notes,reset,active:()=>!!dialog.open,restore(map){
    for(const n of map.nodes){
      if(n.note&&typeof n.note.tag==='string'&&typeof n.note.memo==='string')notes.set(n.id,{tag:n.note.tag,memo:n.note.memo});
      if(typeof n.card==='string'&&n.card&&n.text&&!cards.some(c=>c.card===n.card&&c.text===n.text))cards.push({id:'card'+(++serial),card:n.card,text:n.text,parent:null,role:'user'});
    }
  }};
}
