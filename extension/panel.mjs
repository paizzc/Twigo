import { samePlan,receipt } from './branch.mjs';
import { threadGraph,appendPlan } from './thread.mjs';
import { createDesk } from './desk.mjs';
import { language } from './language.mjs';
import { renderMessage, displayVisuals } from './reader.mjs';
import { SeenPath, ObservedVersions } from './history.mjs';
import { graph, project, arrange, relatives } from './tree.mjs';
import { normalize } from './model.mjs';
import {layoutMemory} from './layout.mjs';
import { board } from './board.mjs';
import { reference } from './workspace.mjs';
import { workspaceUI } from './workspace-ui.mjs';
import { example, comparison } from './demo.mjs';

const $ = id => document.querySelector('#' + id);
const status = $('status'), thread = $('thread'), content = $('content');
const canvas = $('canvas'), viewport = $('viewport'), detail = $('detail'), scanButton = $('scan');
const historyPath = new SeenPath(), versions = new ObservedVersions();
const roles = { user:'用户', assistant:'助手', tool:'工具', unknown:'未标明角色' };
const svgNS = 'http://www.w3.org/2000/svg';
const folded = new Set(), buttons = new Map(), trail = [];
let livePort, currentId, tabId, snapshot, operation, lastMap, summary, selected, reading;
let tree, view, horizontal = false, trim = false, live = false, revision = 0;
let offline = null, generation = 0;
let previousLayout, webMode;
const cards = new Map();
const mode = () => $('mode').value || 'tree';

let pending, stagePort, context=0;
const openTabs=new Map();
const detached=typeof location!=='undefined' && location.hash.startsWith('#map-');
const edges=new Map();
const camera=board($,render,()=>selected,moveCard);
let memory, pendingCamera, layoutError=false;
function layoutStatus(text){
  const {matched,total}=memory.counts(horizontal);
  layoutNotice(text);
  if(total)$('layoutState').textContent+=' · '+t('手动位置已匹配')+' '+matched+'/'+total;
}
function layoutNotice(msg){
  $('layoutState').textContent=t(msg);
}
function remember(action){
  if(detached&&stagePort&&tree&&!snapshotLocal){
    stagePort.postMessage({...state(),update:action==='reset'?'reset':'layout'});
    return;
  }
  if(!memory||!live||offline||detached)return;
  pendingCamera=undefined;
  layoutError=false;
  if(action==='reset'){
    if(memory.reset())layoutNotice('已清除保存的布局');
  }else if(memory.write(camera.save(),horizontal,mode()))layoutStatus('已保存此会话的布局');
}
camera.onChange(remember);
function loadLayout(initial){
  $('backup').hidden=$('restoreBackup').hidden=$('layoutState').hidden=!live||detached;
  if(!live)return;
  if(initial){
    layoutNotice('拖动后自动保存到本机');
    pendingCamera=undefined;layoutError=false;
    memory=layoutMemory(currentId,()=>globalThis.localStorage,()=>{
      layoutError=true;layoutNotice('布局保存失败，请检查浏览器存储');
    });
    camera.reset();
    horizontal=memory.saved?.horizontal??false;
    $('mode').value=memory.saved?.mode??'tree';
    $('axis').textContent=horizontal?'切换为纵向布局':'切换为横向布局';
    if(memory.saved){
      camera.restore({camera:{...memory.saved.camera},manual:[]});
      pendingCamera=memory.saved.camera;
    }
  }
  camera.mergeSaved(memory.bind(tree,horizontal));
  if(memory.saved&&!layoutError)layoutStatus('已恢复此会话的布局');
}
function moveCard(id,pos){
  const p=pos.get(id),card=buttons.get(id);
  if(!card)return;
  card.style.left=p.x+'px';card.style.top=p.y+'px';
  for(const key of [id,...(view.children.get(id)??[])])edges.get(key)?.(pos);
}
const here=()=>reference(live?'page':offline?.demo?'demo':offline?'export':'',lastMap,tree?.by.get(selected),Number($('list').value));
const space=workspaceUI($,here,visit);

let snapshotLocal=false,focusId;
const actions=$('actions'),reader=$('reader');
let actionId,readingId,timer,readerText='';
function hideMenus(){
  actions.hidden=$('settings').hidden=$('options').hidden=true;
  actionId=undefined;
  for(const id of ['more','views'])$(id).setAttribute('aria-expanded','false');
}
function notice(active=false){
  if(typeof window==='undefined'||!window.setTimeout)return;
  window.clearTimeout(timer);
  status.className=content.hidden?'empty':'';
  if(!content.hidden&&!active)timer=window.setTimeout(()=>{status.className='quiet';},2400);
}
function closeReader(){
  if(reader.open)reader.close();
  readingId=undefined;readerMarkup=undefined;readerText='';detail.replaceChildren();
  buttons.get(selected)?.focus?.({preventScroll:true});
}
// Resolve the displayed parent before choosing the physical send plan.
function siblingBase(id){

  const node=tree.by.get(id);
  const q=node?.role==='assistant'?tree.by.get(node.parent):node;
  if(!q||q.role!=='user'||q.detached)return;
  const base=tree.by.get(q.parent);
  if(base?.role==='assistant'&&!base.detached)return base.id;
}
function nodeMenu(id){
  hideMenus();
  select(id,true);
  const n=view.by.get(id);
  if(!n)return;
  actionId=id;
  const reason=!live?'仅当前网页会话可定位原文':n.alternative?'历史节点，网页当前路径未改变':'';
  $('trace').disabled=!!reason;
  $('sibling').hidden=!live||!siblingBase(id)||n.role==='user';
  $('fork').hidden=(!live&&!offline&&!detached)||((live||detached&&!snapshotLocal)&&n.role==='user'&&!siblingBase(id));
  $('fork').disabled=(!detached&&!offline&&!livePort)||!['user','assistant'].includes(n.role);
  $('forkLabel').textContent=t((offline||snapshotLocal)?'新建本地分支':n.role==='user'?'新建同级分支':lastMap.active===id?'继续对话':'从这里提问');
  $('previewVersions').hidden=!live||n.role!=='user'||n.alternative||n.cached||!(n.versionControl||n.observed);
  $('focusPath').textContent=t(focusId?'返回全图':'只看这条路径');
  $('reason').hidden=!reason;
  $('reason').textContent=t(reason);
  $('fold').hidden=!n.below;
  $('annotate').textContent=t(desk.notes.has(id)?'编辑标注':'标注节点');
  ui.sync();actions.hidden=false;
  const rect=buttons.get(id).getBoundingClientRect();
  const w=viewport.clientWidth,h=viewport.clientHeight;
  const left=rect.left+(rect.width-actions.offsetWidth)/2;
  const top=rect.bottom+actions.offsetHeight+14<=h?rect.bottom+6:rect.top-actions.offsetHeight-6;
  actions.style.left=Math.max(8,Math.min(left,w-actions.offsetWidth-8))+'px';
  actions.style.top=Math.max(8,Math.min(top,h-actions.offsetHeight-8))+'px';
  (reason?$('read'):$('trace')).focus?.({preventScroll:true});
}
let visualToken,forwardVisual,readerMarkup;
function receiveVisuals(data){
  if(data.token!==visualToken||!reader.open||data.id!==readingId||data.conversationId!==currentId)return;
  displayVisuals(detail,data.visuals);
}
function showReader(id,refresh=false){
  const n=view.by.get(id);
  if(!n)return;
  const check=JSON.stringify(tree.by.get(id)?.rich||[]);
  if(refresh&&readerMarkup===check&&readerText===n.text)return;
  const top=refresh?detail.scrollTop:0;
  readerMarkup=check;
  if(!refresh)hideMenus();
  readingId=id;
  $('readerTitle').textContent=t(n.question?'问答':roles[n.role])+' · L'+(n.depth+1);
  $('copy').textContent=t('复制正文');
  readerText=n.text;
  if(n.question){
    const question=document.createElement('section'),answer=document.createElement('section');
    renderMessage(question,n.question);renderMessage(answer,tree.by.get(id));
    detail.replaceChildren(question,document.createElement('hr'),answer);
  }else renderMessage(detail,n);
  if(!refresh){reader.showModal();detail.focus?.();}
  detail.scrollTop=top;
  visualToken=undefined;
  if((live||detached&&!snapshotLocal)&&check.includes('"tag":"visual"')){
    visualToken=crypto.randomUUID();
    try{(detached?stagePort:livePort)?.postMessage({type:'twigo:visuals',conversationId:currentId,id,check,token:visualToken});}catch{}
  }
}
hideMenus();
for(const [control,panel] of [['more','options'],['views','settings']]){
  $(control).onclick=()=>{
    const open=$(panel).hidden;hideMenus();
    $(panel).hidden=!open;
    $(control).setAttribute('aria-expanded',String(open));
  };
}
$('trace').onclick=()=>{
  const id=actionId;
  if(!id||$('trace').disabled)return;
  hideMenus();select(id,false,true);focusNode(id);
};
$('read').onclick=()=>showReader(actionId);
$('closeReader').onclick=closeReader;
reader.oncancel=e=>{e.preventDefault();closeReader();};
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(readerText);$('copy').textContent='已复制';}
  catch{$('copy').textContent='请手动复制';}
};
document.addEventListener('pointerdown',event=>{
  if(!event.target.closest('.popover,#views,#more,dialog'))hideMenus();
},true);
document.addEventListener('wheel',event=>{if(event.target.closest('#viewport'))hideMenus();},{capture:true,passive:true});
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||reader.open)return;
  if(!actions.hidden||!$('options').hidden||!$('settings').hidden){
    hideMenus();event.stopImmediatePropagation();buttons.get(selected)?.focus?.({preventScroll:true});
  }
});

const ui=language($);
const t=ui.t;
const welcome=$('welcome');
let approved=detached;
for(const id of ['follow','readOnly']){
  const input=$(id),key='twigo.'+id;
  try{
    const stored=globalThis.localStorage?.getItem(key);
    if(stored==='on'||stored==='off')input.checked=stored==='on';
  }catch{}
  globalThis.addEventListener?.('storage',event=>{
    if(event.key===key)input.checked=event.newValue==='on';
  });
  input.onchange=()=>{
    try{globalThis.localStorage.setItem(key,input.checked?'on':'off');}catch{
      layoutNotice('布局保存失败，请检查浏览器存储');
    }
  };
}
function blocked(){
  if(!live||!$('readOnly').checked)return false;
  notice();status.textContent=t('仅浏览，禁用网页发送');return true;
}
try{
  approved=approved||globalThis.localStorage?.getItem('twigo.live.v1')==='yes';
  if(globalThis.localStorage?.getItem('twigo.language')==='en')ui.toggle();
}catch{}
function guide(){
  hideMenus();
  $('introLang').textContent=ui.english()?'简体中文':'English';
  $('startLive').textContent=t(approved?'返回地图':'连接当前网页');
  $('tryDemo').hidden=!!tree;
  welcome.showModal();
}
$('guide').onclick=guide;
$('introLang').onclick=()=>{
  $('lang').onclick();
  $('introLang').textContent=ui.english()?'简体中文':'English';
};
$('startLive').onclick=()=>{
  welcome.close();
  if(approved)return;
  approved=true;
  try{globalThis.localStorage.setItem('twigo.live.v1','yes');}catch{}
  if(offline)$('exit').click();else void refresh();
};
$('tryDemo').onclick=()=>{welcome.close();$('demo').click();};
welcome.oncancel=()=>{if(!approved&&!tree){status.textContent=t('通过更多操作打开使用指南，或导入本地文件。');notice();}};
$('backup').onclick=()=>{
  if(!live||!memory)return;
  if(!memory.saved)remember();
  const text=memory.backup();
  if(!text)return;
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download='Twigo-layout-'+Date.now()+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(url),15000);
};
$('restoreBackup').onclick=()=>$('layoutFile').click();
$('layoutFile').onchange=async()=>{
  const input=$('layoutFile'),file=input.files[0],owner=memory;
  input.value='';
  if(!file||!owner||!live)return;
  try{
    if(file.size>8*1024*1024)throw Error('size');
    const text=await file.text();
    if(memory!==owner||!live||!window.confirm(t('用备份覆盖当前会话的布局？')))return;
    owner.importBackup(text);
    folded.clear();trim=false;focusId=undefined;
    loadLayout(true);render();
    if(buttons.size&&!camera.hasVisibleCard())camera.fitAll();
  }catch(e){
    if(memory===owner)layoutNotice(e.message==='conversation'?'请选择当前会话的布局备份。':'恢复失败，请检查文件和本机存储。');
  }
};
function jump(id){
  if(!tree?.by.has(id))return;
  if(!buttons.has(id)){focusId=undefined;folded.clear();trim=false;$('mode').value='tree';render();}
  select(id,true);camera.center(id,true);buttons.get(id)?.focus?.({preventScroll:true});
}
const forkBox=$('forkBox');
let originId;
let sending,serial=0,waitingAnswer,livePlan,verifyTimer;
const drafts=new Map();
let reviewed,turnKey;
function previewDraft(){
  const full=(livePlan?.context||'')+$('draft').value.trim();
  $('outgoing').textContent=livePlan?.context?full:'';
  $('replay').hidden=!livePlan?.context;
  if(livePlan?.context){
    reviewed=null;
    $('forkSave').textContent=t(livePlan.switching?'核对全文':'发送');
    $('localHint').textContent=full.length>12000?'超过 12000 字符，不能发送。':t(livePlan.switching?'仅引用上轮提问，追加到当前会话末尾。旁支仍可能影响回答。':'只追加标识与新问题，不改动原消息。');
  }
  $('forkSave').disabled=!!sending||!$('draft').value.trim()||(!offline&&!livePlan)||full.length>12000;
}
function formState(message=''){
  $('localHint').textContent=message||t(offline?'仅在此地图添加节点，不会发送消息。离开前可导出 JSON。':
    '发送到当前会话末尾。');
  $('forkSave').disabled=!!sending||!$('draft').value.trim()||(!offline&&!livePlan);
  $('forkCancel').disabled=$('draft').disabled=!!sending;
}
function openComposer(n){
  originId=n.id;
  livePlan=undefined;
  if(live)turnKey=crypto.randomUUID().replaceAll('-','').slice(0,16);
  let error='';
  if(live){
    try{livePlan=appendPlan(tree,lastMap,n.id,turnKey);}catch(e){error=e.message;}
  }
  const source=tree.by.get(livePlan?.via)||n;
  $('origin').textContent=t(roles[source.role])+' · L'+(source.depth+1)+' · '+source.text.slice(0,120);
  $('draftLabel').textContent=t(offline&&n.role==='user'?'新的回答草稿':'新的追问');
  $('forkTitle').textContent=t(offline?'新建本地分支':livePlan?.switching?'新建分支':'继续对话');
  $('forkSave').textContent=t(offline?'添加到地图':'发送');
  $('draft').value=drafts.get(n.id)??'';
  formState(error);previewDraft();
  forkBox.showModal();
  const rect=buttons.get(n.id)?.getBoundingClientRect();
  if(rect&&typeof innerHeight==='number'){
    const max=innerHeight-forkBox.offsetHeight-8;
    forkBox.style.top=Math.max(8,Math.min(max,rect.bottom+10<=max?rect.bottom+10:rect.top-forkBox.offsetHeight-10))+'px';
  }
  $('draft').focus?.();
}
function failed(message){
  sending=undefined;
  if(verifyTimer)clearTimeout(verifyTimer);

  formState(message);
}
function submitQuestion(text){
  if(blocked())return;
  if(sending||!livePlan||!livePort||!forkBox.open||!text)return;
  if(operation){formState('正在定位或扫描，请等待完成。');return;}
  let current;
  try{current=appendPlan(tree,lastMap,originId,turnKey);}catch(e){formState(e.message);return;}
  if(!samePlan(current,livePlan)){livePlan=null;formState('路径已改变，请关闭输入框并重新选择。');return;}
  if(current.context){
    text=current.context+text;
    if(text.length>12000||text!==$('outgoing').textContent){previewDraft();return;}
    if(current.switching&&reviewed!==text){
      reviewed=text;
      $('forkSave').textContent=t('确认发送全文');
      $('localHint').textContent=t('请核对完整内容，确认后发送至同一会话。');
      $('outgoing').focus?.();return;
    }
  }
  if(text===current.old?.trim()){formState('请修改问题后再发送。');return;}
  const job=sending={...current,type:'twigo:ask',prompt:text,token:++serial};
  formState('正在核对分支并发送…');
  try{livePort.postMessage(job);}catch{failed('连接已中断，请重新连接。');return;}
  if(typeof setTimeout==='function')verifyTimer=setTimeout(()=>{
    if(sending!==job)return;
    livePlan=null;failed('未能确认结果。请先检查网页，避免重复发送。');
    if(job.submitted&&job.latest)showResponse(job.latest);
  },25000);
}
function observeSend(map,response){
  if(!sending||map.id!==sending.conversationId)return false;
  sending.latest=response;
  const n=receipt(map,sending);
  if(!sending.submitted||!n)return true;
  drafts.delete(originId);
  sending=undefined;
  if(verifyTimer)clearTimeout(verifyTimer);

  cancelFork();
  focusId=undefined;waitingAnswer=selected=n.id;
  folded.clear();trim=false;$('mode').value='tree';
  return false;
}

function cancelFork(){
  if(sending)return;
  livePlan=reviewed=undefined;$('outgoing').textContent='';$('replay').hidden=true;
  if(forkBox.open)forkBox.close();
  originId=undefined;$('draft').value=$('origin').textContent='';
}
function forkAt(id){
  if(blocked())return;
  const n=tree?.by.get(id);
  if(!n||!['user','assistant'].includes(n.role))return;
  hideMenus();
  if(detached){
    stagePort.postMessage({...state(),fork:id});window.close();return;
  }
  if(offline||live&&livePort)openComposer(n);
}
$('sibling').onclick=()=>{
  const base=live&&siblingBase(actionId);
  if(base)forkAt(base);
};
$('fork').onclick=()=>{if(!$('fork').disabled)forkAt(actionId);};
$('previewVersions').onclick=()=>{
  const node=tree?.by.get(actionId);hideMenus();
  if(live&&node?.role==='user'&&!node.alternative)
    livePort?.postMessage({type:'twigo:preview',id:node.id,text:lastMap.nodes.find(n=>n.id===node.id)?.text,role:node.role,conversationId:currentId});
};
$('focusPath').onclick=$('unfocus').onclick=()=>{
  focusId=focusId?undefined:actionId;
  hideMenus();folded.clear();trim=false;$('mode').value='tree';render(true);camera.fitAll();
};
$('forkCancel').onclick=()=>{drafts.delete(originId);cancelFork();};
forkBox.oncancel=e=>{e.preventDefault();cancelFork();};
$('draft').oninput=()=>{
  if(live)drafts.set(originId,$('draft').value);
  previewDraft();
};
$('draft').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){
    e.preventDefault();if(!livePlan?.switching&&!e.repeat&&!$('forkSave').disabled)$('forkSave').onclick();
  }
};
$('forkSave').onclick=()=>{
  const parent=tree?.by.get(originId),text=$('draft').value.trim();
  if(live)return submitQuestion(text);
  if(!offline||!parent||!text||!forkBox.open)return;
  let i=lastMap.nodes.length,id;
  do{id='twigo-'+(++i);}while(tree.by.has(id));
  const node={id,parent:parent.id,role:parent.role==='user'?'assistant':'user',text};
  const map={...lastMap,nodes:[...lastMap.nodes,node],active:id};
  offline[Number($('list').value)]=map;
  cancelFork();trim=false;folded.clear();$('mode').value='tree';
  draw(map,false);jump(id);
};
const desk=createDesk($,()=>({tree,id:selected,pair:view?.by.get(selected)?.question?.id,text:view?.by.get(selected)?.text}),
  ()=>render(),jump,hideMenus,t);
$('lang').onclick=()=>{hideMenus();ui.toggle();
  try{globalThis.localStorage.setItem('twigo.language',ui.english()?'en':'zh');}catch{}
  if(tree)render();};
$('wipe').onclick=()=>{
  if(!window.confirm(t('清空本次地图、卡片、标注、关联和当前会话的布局？不会删除网页会话或已导出的文件。')))return;
  if(memory&&!memory.reset())return;
  ++revision;++generation;offline=pending=null;
  disconnectLive();openTabs.clear();space.clear();desk.reset(true);
  $('list').replaceChildren();$('exit').hidden=$('list').hidden=true;
  clear(t('已清除。点击 Twigo 扩展图标重新连接。'));
};
$('quick').onclick=async()=>{
  const text=view.by.get(actionId)?.text;hideMenus();
  if(!text)return;
  try{await navigator.clipboard.writeText(text);status.textContent=t('已复制');}
  catch{status.textContent=t('请在节点全屏中手动复制。');}
  notice();
};
document.addEventListener('keydown',e=>{
  if(reader.open||desk.active()||e.altKey||e.ctrlKey||e.metaKey||!tree)return;
  if(!actions.hidden&&['ArrowDown','ArrowUp'].includes(e.key)){
    const choices=[...actions.querySelectorAll('button')].filter(b=>!b.hidden&&!b.disabled);
    const i=choices.indexOf(document.activeElement);
    choices[(i+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length]?.focus();
    e.preventDefault();return;
  }
  if(!e.target.closest('#viewport')||!actions.hidden)return;
  const keys=view.visible;
  if(e.key==='Home'||e.key==='End'||e.key==='j'||e.key==='k'){
    const i=keys.findIndex(n=>n.id===selected);
    const at=e.key==='Home'?0:e.key==='End'?keys.length-1:i+(e.key==='j'?1:-1);
    if(keys[at])jump(keys[at].id);
    e.preventDefault();
  }
});

async function visit(ref){
  pending=ref;
  if(ref.source!=='page'){
    if(!offline || (offline.demo?'demo':'export')!==ref.source)throw Error();
    $('list').value=String(ref.index);
    openLocal(ref.index);
    return;
  }
  if(live && currentId===ref.id){resolveVisit();return;}
  const known=openTabs.get(ref.id);
  if(known!=null){
    try{
      const tab=await chrome.tabs.get(known);
      if(tab.url && new URL(tab.url).origin==='https://chatgpt.com' &&
          new URL(tab.url).pathname.match(/\/c\/([a-z0-9-]+)\/?$/i)?.[1]===ref.id){
        await chrome.tabs.update(known,{active:true});return;
      }
    }catch{openTabs.delete(ref.id);}
  }
  await chrome.tabs.create({url:'https://chatgpt.com/c/'+ref.id});
  $('hint').textContent='在目标标签页点击 Twigo 扩展图标以连接原文。';
}
function resolveVisit(){
  if(!pending||pending.id!==currentId||pending.source!==(live?'page':offline?.demo?'demo':'export'))return;
  const id=pending.node;
  pending=null;
  if(!tree.by.has(id)){
    $('hint').textContent='目标消息尚未加载。请加载当前路径后再次点击关联。';return;
  }
  if(!buttons.has(id)){focusId=undefined;folded.clear();trim=false;$('mode').value='tree';render();}
  select(id,false,live);focusNode(id);
  $('hint').textContent='已返回关联节点。';
}

function progress(next, suffix = '') {
  operation = next;
  notice(!!next);
  scanButton.textContent = next ? '停止' : '加载完整路径';
  ui.sync();
  const hint = next === 'history'?'正在重建历史分支…':next === 'scan' ? '滚动加载中…' : next==='fork'?'正在打开分支入口…':next ? '正在定位原文…' : suffix;
  status.textContent = t(summary) + (hint ? ' · ' + t(hint) : '');
}

$('restoreTree').onclick=()=>{
  if(operation||sending||!livePort||!live)return;
  hideMenus();progress('history');
  livePort.postMessage({type:'twigo:history',conversationId:currentId});
};
scanButton.addEventListener('click', () => {
  hideMenus();
  if (!livePort || !currentId) return;
  livePort.postMessage({ type:operation ? 'synapse:stop' : 'synapse:scan', conversationId:currentId });
  progress(operation ? null : 'scan','已停止');
});

// Keep the current version tree only while the same tab reconnects.
// The adapter clears it on a different conversation ID.
let reconnecting=false;
function clear(message,retainVersions=false) {
  memory=undefined;focusId=undefined;reconnecting=retainVersions;
  if(verifyTimer)clearTimeout(verifyTimer);

  sending=waitingAnswer=undefined;drafts.clear();
  hideMenus();cancelFork();closeReader();desk.reset();
  context++;
  if(!retainVersions)camera.reset();
  edges.clear();
  $('exportAll').disabled=true;
  operation = null;
  $('restoreTree').hidden=scanButton.hidden = content.hidden = thread.hidden = $('controls').hidden = true;
  if(!retainVersions)versions.clear();
  historyPath.clear();
  folded.clear();
  buttons.clear();
  cards.clear();
  previousLayout = null;
  trail.length = 0;
  canvas.replaceChildren();
  thread.textContent = detail.textContent = '';
  status.textContent = t(message);notice();
  snapshot = currentId = lastMap = tree = view = selected = reading = undefined;
  trim = live = false;
  space.update();
}

function focusNode(id) {
  camera.center(id);
}

function select(id, remember = false, locate = false) {
  const n = view.by.get(id);
  if (!n || !buttons.has(id)) return;
  if (remember && selected && selected !== id) {
    trail.push(selected);
    if (trail.length > 80) trail.shift();
  }
  buttons.get(selected)?.setAttribute('aria-pressed','false');
  buttons.get(id).setAttribute('aria-pressed','true');

  selected = id;
  space.update();
  $('back').disabled = !trail.length;
  $('fold').disabled = !n.below;
  $('fold').textContent = folded.has(id) ? '展开下级' : '折叠下级';
  if (!locate || !live || !livePort) return;
  if (n.alternative) {
    livePort.postMessage({type:'synapse:stop',conversationId:currentId});
    progress(null,'历史路径 · 查看缓存');
    return;
  }
  const direction = lastMap.segments > 1 || !lastMap.mounted ? 0 :
    lastMap.nodes.findIndex(m => m.id === id) < lastMap.nodes.findIndex(m => !m.cached) ? -1 : 1;
  progress('locate');
  const request={type:'synapse:locate',conversationId:currentId,id,cached:n.cached,direction};
  livePort.postMessage(request);
}

function highlight(id, on) {
  const {parents, descendants} = relatives(view,id);
  for (const [group, value] of [[parents,'up'],[descendants,'down']]) {
    for (const key of group) {
      const b = buttons.get(key);
      if (b) b.dataset.related = on ? value : '';
    }
  }
}

function layoutFor(nodes) {
  const before = previousLayout;
  const samePrefix = before && horizontal === before.horizontal && nodes.length >= before.nodes.length &&
    before.nodes.every((p,i)=>p.id===nodes[i].id && p.parent===nodes[i].parent &&
      p.w===nodes[i].w && p.h===nodes[i].h);
  let pos;
  if (samePrefix && nodes.length===before.nodes.length) pos=before.pos;
  else if (samePrefix && before.nodes.length && !view.forks && mode()!=='detail' &&
      nodes.every((n,i)=>!i || n.parent===nodes[i-1].id)) {
    pos=before.pos;
    for (let i=before.nodes.length;i<nodes.length;i++) {
      const prior=nodes[i-1], p=pos.get(prior.id);
      pos.set(nodes[i].id,horizontal ? {x:p.x+prior.w+38,y:p.y} : {x:p.x,y:p.y+prior.h+38});
    }
  } else pos=arrange(nodes,horizontal);
  previousLayout={nodes,pos,horizontal};
  return pos;
}

function render(center = false) {
  if (!tree) return;
  const m = mode();

  if(!tree.by.has(focusId))focusId=undefined;
  const display=focusId?graph({active:focusId,nodes:tree.order},true):tree;
  $('unfocus').hidden=!focusId;
  view = project(display,focusId?'path':m,folded,trim);
  const nodes = view.visible;
  const width = m === 'compact' ? 148 : m === 'detail' ? 244 : 196;
  for (const n of nodes) {
    n.w = width;
    n.lines = m === 'detail' ? Math.min(5, Math.max(2,Math.ceil(n.text.length/16))) : m === 'pairs' ? 3 : 1;
    n.h = m === 'compact' ? 34 : 38 + 19*n.lines;
  }
  // Reuse geometry for text-only updates and extend a linear tail locally.
  const stable=(live||detached&&!snapshotLocal)&&!focusId&&!trim&&!folded.size&&['tree','compact'].includes(m)?m:null;
  const pos = camera.layout(nodes,layoutFor(nodes),stable,horizontal);
  const layer=document.createDocumentFragment?.()||canvas;
  const svg = document.createElementNS(svgNS,'svg');
  svg.setAttribute('aria-hidden','true');
  let w = 0, h = 0;
  layer.replaceChildren(svg);
  edges.clear();
  buttons.clear();
  for (const n of nodes) {
    const {x,y} = pos.get(n.id);
    w = Math.max(w,x+n.w+20);
    h = Math.max(h,y+n.h+20);
    if (pos.has(n.parent)) {
      const parent=view.by.get(n.parent);
      const edge=document.createElementNS(svgNS,'line');
      const update=positions=>{
        const p=positions.get(n.parent),child=positions.get(n.id);
        const coords=horizontal ? [p.x+parent.w,p.y+parent.h/2,child.x,child.y+n.h/2] :
          [p.x+parent.w/2,p.y+parent.h,child.x+n.w/2,child.y];
        ['x1','y1','x2','y2'].forEach((k,i)=>edge.setAttribute(k,coords[i]));
      };
      update(pos);edges.set(n.id,update);
      if (view.active.has(n.id)) edge.classList.add('active');
      svg.append(edge);
    }
    const button = cards.get(n.id) ?? document.createElement('button');
    const fresh = !cards.has(n.id);
    button.type = 'button';
    button.className = 'node' + (view.active.has(n.id) ? ' active' : '') + (n.cached ? ' cached' : '');
    Object.assign(button.dataset,{nodeId:n.id,role:n.role,view:m,alt:!!n.alternative,
      folded:folded.has(n.id), reading:view.alias.get(reading) === n.id});
    Object.assign(button.style,{left:x+'px',top:y+'px',width:n.w+'px',height:n.h+'px'});
    button.style.setProperty?.('--lines',n.lines);
    const role = button.children[0] ?? document.createElement('span');
    const text = button.children[1] ?? document.createElement('span');
    role.className = 'role';
    button.dataset.note=String(desk.notes.has(n.id));
    const info = [n.question ? '问答' : roles[n.role], 'L'+(n.depth+1)];
    if(n.unresolved)info.push('待关联');
    if(n.tag?.quote)info.push('分支');
    if(n.resumed)info.push('续接');
    if (n.type==='image'||n.text==='〔图片〕') info.push('图片');
    if (n.type==='attachment'||n.text==='〔附件〕') info.push('附件');
    if (n.type==='code') info.push('代码');
    if(!n.resumed){
      if (n.version) info.push(n.version.index+'/'+n.version.total);
      else if (n.observed) info.push((n.role === 'user' ? '编辑' : '回答')+' ×'+n.observed);
      else if (n.versionControl) info.push('版本入口');
    }
    if (n.detached) info.push('未关联');
    else if (n.alternative) info.push('历史');
    else if (n.cached) info.push('已缓存');
    if (folded.has(n.id)) info.push('+'+n.below);
    else if (n.branch) info.push('分叉');
    role.textContent = info.map(t).join(' · ');
    text.className = 'snippet';
    text.textContent = (n.question ? n.question.text.slice(0,26)+' → '+tree.by.get(n.id).text : n.questionText||n.text).slice(0,500).replace(/\s+/g,' ').trim();
    if (fresh) button.append(role,text);
    button.setAttribute('aria-pressed','false');
    if (n.below) button.setAttribute('aria-expanded',String(!folded.has(n.id)));
    else button.removeAttribute?.('aria-expanded');
    button.title = t('点击查看节点操作');
    if (fresh) {
      const id=n.id;
      button.setAttribute('aria-controls','actions');
      button.addEventListener('click',()=>nodeMenu(id));
      button.addEventListener('mouseenter',()=>highlight(id,true));
      button.addEventListener('mouseleave',()=>highlight(id,false));
      cards.set(id,button);
    }
    button.dataset.related='';
    buttons.set(n.id,button);
    layer.append(button);
  }
  if(layer!==canvas)canvas.replaceChildren(layer);
  for (const id of cards.keys()) if (!buttons.has(id)) cards.delete(id);
  canvas.style.width = w+'px';
  canvas.style.height = h+'px';
  svg.setAttribute('width',w);
  svg.setAttribute('height',h);
  $('trim').setAttribute('aria-pressed',String(trim));
  $('trim').textContent = trim ? '显示旁支' : '收起旁支';
  $('trim').disabled = m === 'path';
  const preferred = view.alias.get(selected) ?? selected;
  const first = buttons.has(preferred) ? preferred : [...view.active].find(id=>buttons.has(id)) ?? nodes[0]?.id;
  if(actionId&&!buttons.has(actionId))hideMenus();
  if (first) select(first);
  else {
    selected=undefined;space.update();

    $('fold').disabled = true;
  }

  if (center) focusNode(first);
  const count = lastMap.nodes.length;
  summary = live ? '已浏览 '+count+' 条 · 当前加载 '+lastMap.mounted+' 条' :
    (offline ? (lastMap.source === 'demo' ? '样例' : '本地导入') : lastMap.visibleOnly ? '本地测试 · 当前可见路径' : '本地测试会话')+' · '+count+' 条消息';
  if (lastMap.segments > 1) summary += ' · '+lastMap.segments+' 段待连接';
  if (lastMap.detached) summary += ' · '+lastMap.detached+' 段未关联';
  if(tree.order.some(n=>n.unresolved))summary+=' · 有待关联节点，请先加载完整路径';
  if (tree.forks) summary += ' · '+tree.forks+' 个分叉点';
  if (count !== nodes.length) summary += ' · 显示 '+nodes.length+' 节点';
  if(!nodes.length)summary='此视图没有可显示的消息，请切换地图视图。';
  progress(operation,lastMap.changed ? '路径变化，已更新片段' : '');
}

function draw(map,isLive) {
  if (currentId && currentId !== map.id) clear('');
  reconnecting=false;
  lastMap = map;
  if(map.theme && document.documentElement)document.documentElement.dataset.theme=map.theme;
  currentId = map.id;
  live = isLive;
  if(live){
    for(const [id,tab] of openTabs)if(tab===tabId&&id!==currentId)openTabs.delete(id);
    openTabs.set(currentId,tabId);
  }
  const initial=!tree;
  tree = isLive||detached&&!snapshotLocal?threadGraph(map):graph(map);
  $('exportAll').disabled=false;
  thread.textContent = map.title;
  thread.hidden = content.hidden = $('controls').hidden = false;
  scanButton.hidden = $('sync').hidden = !live;
  $('restoreTree').hidden=!live||!map.nodes.some(n=>!n.alternative&&n.role==='user'&&n.versionControl);
  loadLayout(initial);
  render(initial&&!memory?.saved);
  // A saved viewport may point entirely at legacy nodes outside the active path.
  if(live&&memory?.saved&&buttons.size){
    // A temporary fit during hydration must not replace the saved view.
    if(pendingCamera)camera.setView(pendingCamera);
    if(!camera.hasVisibleCard())camera.fitAll();
    else pendingCamera=undefined;
  }
  if(live&&livePort){
    for(const raw of map.nodes){
      const node=tree.by.get(raw.id);
      if(!raw.cached&&!raw.alternative&&node?.tag&&!node.unresolved)
        livePort.postMessage({type:'twigo:fold',conversationId:currentId,id:raw.id,full:raw.text,question:node.text});
    }
  }
  if(waitingAnswer){
    const answer=tree.order.find(n=>n.parent===waitingAnswer&&n.role==='assistant'&&!n.alternative);
    if(answer){jump(answer.id);waitingAnswer=undefined;}
    else if(buttons.has(waitingAnswer)){focusNode(waitingAnswer);status.textContent=t('等待回答…');notice(true);}
  }
  if(live&&reader.open&&readingId&&view.by.has(readingId))showReader(readingId,true);
  resolveVisit();
}

$('axis').addEventListener('click',()=>{
  camera.reset();
  horizontal = !horizontal;
  if(memory)camera.mergeSaved(memory.bind(tree,horizontal));
  $('axis').textContent = horizontal ? '切换为纵向布局' : '切换为横向布局';
  render(true);remember();
});
$('mode').addEventListener('change',()=>{ trail.length=0; render(true);remember(); });
$('fold').addEventListener('click',()=>{
  hideMenus();
  if (folded.has(selected)) folded.delete(selected);
  else folded.add(selected);
  render(true);
});
$('trim').addEventListener('click',()=>{ trim = !trim; render(true); });
$('expand').addEventListener('click',()=>{
  trim=false;
  folded.clear();
  if (mode()==='path') $('mode').value='tree';
  render(true);
});
$('back').addEventListener('click',()=>{
  const id = trail.pop();
  if (!id) return;
  if (!buttons.has(id)) {
    folded.clear(); trim=false; $('mode').value='tree'; render();
  }
  select(id,false,true);
  focusNode(id);
});

function follow(id,userScroll) {
  if (!live || !tree || operation || focusId || forkBox.open || waitingAnswer) return;
  const next = view.alias.get(id);
  if (!buttons.has(next)) return;
  buttons.get(view.alias.get(reading))?.setAttribute('data-reading','false');
  reading = id;
  buttons.get(next).setAttribute('data-reading','true');
  if(memory?.saved&&!userScroll)return;
  if(userScroll)pendingCamera=undefined;
  if ($('follow').checked && !actionId && !readingId && !desk.active()) {
    select(next,true,false);
    focusNode(next);
  }
}

function showResponse(response) {
  if (offline) return;
  if(sending&&response?.status==='unmounted'&&currentId===response.conversationId)return;
  if (response?.status === 'unmounted' && lastMap && currentId === response.conversationId) {
    snapshot = undefined;
    draw({ ...lastMap,changed:false,mounted:0,nodes:lastMap.nodes.map(n=>({...n,cached:true})) },true);
    return;
  }
  if (!response?.data) {
    const messages = {loading:'等待新会话正文加载…','no-conversation':'请打开一条已有的 ChatGPT 会话。'};
    clear(messages[response?.status] ?? '在当前 ChatGPT 标签页点击 Twigo 扩展按钮以读取可见消息。',reconnecting||live&&!response);
    return;
  }
  if (snapshot === response.data) return;
  try {
    const map = normalize(JSON.parse(response.data),response.live?'page':'fixture');
    if (currentId && currentId !== map.id) clear('');
    if(response.live&&observeSend(map,response))return;
    if (response.live) draw(versions.apply(historyPath.merge(map)),true);
    else draw({...map,visibleOnly:response.visibleOnly},false);
    snapshot = response.data;
  } catch {
    clear('当前会话没有可展示的可见消息。');
  }
}

function openLocal(index) {
  const map = normalize(offline[index],offline.demo?'demo':'export');
  clear('');
  $('mode').value='tree';
  desk.restore(map);
  draw(map,false);
  if(offline.demo)$('fit').onclick();
}
function loadLocal(items,demo=false) {
  const valid = items.filter(x=>x && (x.mapping || Array.isArray(x.nodes)) && (x.id || x.conversation_id));
  if (!valid.length) throw Error('未找到可读取的会话');
  const first = valid.findIndex(x=>{try { normalize(x); return true; } catch { return false; }});
  if (first < 0) throw Error('没有可以展示的消息');
  ++revision;
  pending=null; space.clear(); openTabs.clear();
  if (!offline) webMode = mode();
  disconnectLive();
  offline=valid;
  offline.demo=demo;
  $('exit').hidden=false;
  $('list').hidden=valid.length < 2;
  $('list').replaceChildren();
  if (valid.length>1) valid.forEach((x,i)=>{
    const option=document.createElement('option');
    option.value=String(i); option.textContent=x.title || '会话 '+(i+1);
    $('list').append(option);
  });
  $('list').value=String(first);
  openLocal(first);
}
$('demo').addEventListener('click',()=>{ ++generation; loadLocal([example(),comparison()],true); });
$('import').addEventListener('click',()=>$('file').click());
$('file').addEventListener('change',async()=>{
  const file=$('file').files[0];
  if (!file) return;
  const ticket=++generation;
  $('file').value='';
  try {
    if(file.size>64*1024*1024)throw new RangeError();
    const data=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
    if (generation===ticket) loadLocal(Array.isArray(data)?data:[data]);
  } catch { if (generation===ticket) {hideMenus();notice();status.textContent=t(file.size>64*1024*1024?'导入失败，文件超过 64 MB。':'导入失败，请选择含消息的对话 JSON。');} }
});
$('list').addEventListener('change',()=>{
  try {openLocal(Number($('list').value));} catch { clear('这条会话没有可显示的消息。'); }
});
$('exit').addEventListener('click',()=>{
  if(!approved){guide();return;}
  ++generation;
  offline=null; pending=null; space.clear();
  $('mode').value=webMode || 'tree';
  $('list').replaceChildren();
  $('exit').hidden=$('list').hidden=true;
  clear('正在返回网页…');
  void refresh();
});
function disconnectLive() {
  const previous = livePort;
  livePort = undefined;
  previous?.disconnect();
}

function connectLive() {
  if (livePort || tabId == null) return;
  const port = chrome.tabs.connect(tabId, { name: 'synapse:chatgpt', frameId: 0 });
  livePort = port;
  port.onMessage.addListener(response => {
    if (livePort !== port || offline) return;
    if(response.visuals){
      if(forwardVisual?.token===response.token){
        try{forwardVisual.port.postMessage(response);}catch{}
        forwardVisual=undefined;
      }else receiveVisuals(response);
      return;
    }
    if(response.versionsRead){
      if(operation!=='history')return;
      if(response.conversationId!==currentId||!live)return;
      // A virtualized window can omit the previous answer, even after a
      // successful walk. Use the verified overlapping path, never a guess.
      const mounted=new Map(lastMap.nodes.map(n=>[n.id,n]));
      const groups=response.groups.map(g=>g.parent==null&&!mounted.get(g.id)?.cached?
        {...g,parent:mounted.get(g.id)?.parent}:g);
      const added=versions.importPaths(lastMap,groups);
      if(added){
        if(!lastMap.nodes.some(n=>n.alternative))camera.clearAuto();
        const current={...lastMap,nodes:lastMap.nodes.filter(n=>!n.alternative)};
        draw(versions.apply(current),true);
        if(!memory?.saved)camera.fitAll();
      }
      progress(null,'读取 '+response.groups.length+' 个版本，新增 '+added+' 条消息'+(response.report?' · '+response.report:''));notice(true);
      return;
    }
    if(response.ask){
      if(!sending||response.token!==sending.token||response.conversationId!==currentId)return;
      if(response.ask==='submitted'){
        sending.submitted=true;formState('等待网页确认…');
        if(sending.latest)showResponse(sending.latest);
      }else failed(response.reason||'未发送，请检查当前版本。');
      return;
    }
    if(response.fork){
      if(response.conversationId!==currentId)return;
      const tips={preview:'正在预览历史。返回当前版本后才可发送。',
        missing:'未找到唯一入口，请在原文下方手动操作。',stale:'消息已变化，请重新选择节点。'};
      progress(null);status.textContent=t(tips[response.fork]||tips.missing);notice(true);
      return;
    }
    if (response.reading) {
      if (response.conversationId === currentId) follow(response.reading,response.userScroll);
      return;
    }
    if (response.operation || 'located' in response) {
      if (currentId !== response.conversationId) return;
      const messages = {
        scanned: '已滚动至两端', partial: '未能遍历两端，可继续加载',
        missing: '未找到原文，已保留缓存', stopped: '已停止'
      };
      if ('located' in response && canvas.querySelector('[aria-pressed="true"]')?.dataset.nodeId !== response.id) {
        progress(null, '路径已更新，请重新选择节点');
        return;
      }
      progress(null, messages[response.operation] ?? (response.located ? '已定位' : '未能定位'));
      return;
    }
    showResponse(response);
  });
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    if (livePort === port) {
      livePort = undefined;
      showResponse();
    }
  });
}

async function refresh() {
  if (!approved || offline || detached) return;
  const requested = ++revision;
  const [tab] = await chrome.tabs.query({ currentWindow: true, active: true }).catch(()=>[]);
  if (requested !== revision) return;
  if (tabId !== tab?.id) {
    disconnectLive();
    clear('正在读取当前会话…');
  }
  tabId = tab?.id;
  if (livePort) return;
  const response = tabId == null ? undefined
    : await chrome.tabs.sendMessage(tabId, { type: 'synapse:read' }, { frameId: 0 }).catch(() => undefined);
  if (requested !== revision) return;
  if (response) {
    showResponse(response);
    return;
  }
  // Refresh replaces the page's isolated world. Reattach only to the
  // previously connected conversation while its activeTab grant survives.
  const cid=tab?.url?.match(/^https:\/\/chatgpt\.com\/(?:[^?#]*\/)?c\/([a-z0-9-]+)\/?(?:[?#]|$)/i)?.[1];
  if(reconnecting&&cid&&openTabs.get(cid)===tabId&&chrome.scripting){
    try{
      await chrome.scripting.executeScript({target:{tabId},files:['chatgpt-page.js']});
    }catch{ /* The user can renew access with the toolbar button. */ }
    if(requested!==revision||offline||detached)return;
  }
  showResponse();
  connectLive();
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (!approved || offline || detached) return;
  if (message?.type === 'synapse:changed' && (sender.tab?.id === tabId || tabId == null)) void refresh();
  if (message?.type === 'synapse:attached' && message.tabId === tabId) {
    ++revision;
    disconnectLive();
    connectLive();
  }
});
chrome.tabs.onActivated.addListener(() => { void refresh(); });
chrome.tabs.onUpdated.addListener((id, change) => {
  if (!approved || offline || detached || id !== tabId) return;
  if (change.status === 'loading') {
    disconnectLive();revision++;
    clear('正在读取当前会话…',live||reconnecting);
  } else if (change.status === 'complete') void refresh();
});
// Edge side panels can leave requestFullscreen pending indefinitely.
// A separate extension window then receives a one-time in-memory snapshot.
function state(){
  return {id:currentId,selected,mode:mode(),horizontal,trim,folded:[...folded],layout:camera.save()};
}
function restore(data){
  if(!tree||data.id!==currentId)return;
  selected=data.selected; horizontal=data.horizontal;trim=data.trim;
  $('axis').textContent=horizontal?'切换为纵向布局':'切换为横向布局';
  $('mode').value=data.mode;
  folded.clear();for(const id of data.folded)folded.add(id);
  camera.restore(data.layout);
  if(memory)memory.bind(tree,horizontal);
  render(false);
  if(buttons.size&&!camera.hasVisibleCard())camera.fitAll();
}
function mountFull(){
  if(detached){
    for(const id of ['more','import','demo','space','scan','sync','annotate','card'])$(id).hidden=true;
    $('full').textContent='返回侧栏';
    stagePort=chrome.runtime.connect({name:location.hash});
    stagePort.onMessage.addListener(data=>{
      if(data.visuals){receiveVisuals(data);return;}
      if(data.en!==ui.english())ui.toggle();
      snapshotLocal=data.local;draw(data.map,false);restore(data);
      status.textContent='全屏快照 · '+tree.order.length+' 条消息';
    });
    stagePort.onDisconnect.addListener(()=>window.close());
    const send=()=>{if(tree)stagePort.postMessage(state());};
    $('full').onclick=()=>{send();window.close();};
    window.addEventListener('pagehide',send);
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!reader.open&&!desk.active())$('full').click();});
    return;
  }
  $('full').onclick=async()=>{
    if(!tree)return;
    const key='#map-'+crypto.randomUUID();
    const map=lastMap, saved=state(), owner=context;
    const accept=port=>{
      if(port.name!==key||port.sender?.id!==chrome.runtime.id)return;
      cleanup();
      if(owner!==context){port.disconnect();return;}
      port.onMessage.addListener(data=>{if(owner!==context||currentId!==map.id)return;
        if(data.type==='twigo:visuals'){
          if(livePort&&data.conversationId===currentId){
            forwardVisual={port,token:data.token};
            try{livePort.postMessage(data);}catch{forwardVisual=undefined;}
          }
          return;
        }
        if(data.update==='reset'){
          camera.reset();remember('reset');render(true);return;
        }
        if(data.update==='layout'){
          if(memory&&memory.write(data.layout,data.horizontal,data.mode))layoutStatus('已保存此会话的布局');
          return;
        }
        restore(data);remember();
        if(data.fork&&data.fork===data.selected&&lastMap.nodes.find(n=>n.id===data.fork)?.text===map.nodes.find(n=>n.id===data.fork)?.text)forkAt(data.fork);});
      port.postMessage({...saved,map,local:!!offline,en:ui.english()});
    };
    const cleanup=()=>{chrome.runtime.onConnect.removeListener(accept);clearTimeout(timer);};
    const timer=setTimeout(()=>{
      cleanup();
      if(owner===context)progress(null,'全屏窗口连接超时，请重新打开。');
    },15000);
    chrome.runtime.onConnect.addListener(accept);
    try{await chrome.windows.create({url:chrome.runtime.getURL('panel.html'+key),type:'popup',state:'fullscreen'});}
    catch{
      try{await chrome.windows.create({url:chrome.runtime.getURL('panel.html'+key),type:'popup',state:'maximized'});}
      catch{cleanup();progress(null,'无法打开地图窗口，请检查浏览器设置。');}
    }
  };
}
$('exportAll').disabled=true;
if(typeof window!=='undefined')mountFull();
if(!approved){status.textContent=t('通过更多操作打开使用指南，或导入本地文件。');guide();}
void refresh();
