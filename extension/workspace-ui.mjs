import { Workspace, same } from './workspace.mjs';

export function workspaceUI($,reference,visit,dom=document){
  const session=new Workspace();
  const name=r=>r.title+' · L'+r.level;
  const hint=$('hint');
  function go(target,back=false){
    const here=reference();
    if(here && !back){
      session.trail.push(here);
      if(session.trail.length>40)session.trail.shift();
    }
    present();
    visit(target).catch(()=>{hint.textContent='未能打开目标，请检查会话是否仍可访问。';});
  }
  function update(){
    const here=reference();
    $('start').disabled=!here;
    $('branch').hidden=here?.source!=='page';
    $('finish').hidden=$('cancel').hidden=!session.start;
    $('connect').disabled=!session.start||!here||same(session.start,here);
    $('returnLink').disabled=!session.trail.length;
    $('empty').disabled=!session.links.length&&!session.start&&!session.trail.length;
  }
  function present(){
    update();
    hint.textContent=session.start?'起点 · '+name(session.start)+'。打开另一会话，选中目标节点后关联。':
      '选择地图节点设为起点，或新建空白聊天后手动关联。不会自动复制或发送内容。';
    $('links').replaceChildren();
    const button=(title,click)=>{
      const b=dom.createElement('button');b.textContent=title;b.title=title;b.onclick=click;return b;
    };
    for(const link of session.links){
      const row=dom.createElement('article');
      const actions=dom.createElement('div');actions.className='tools';
      const input=dom.createElement('input');input.value=link.label;input.maxLength=40;
      input.setAttribute('aria-label','修改关系名称');
      actions.append(input,button('更新',()=>{
        link.label=input.value.trim()||link.label;present();hint.textContent='已更新关系名称。';
      }),button('解除',()=>{session.remove(link);present();}));
      row.append(button('从  '+name(link.from),()=>go(link.from)),actions,
        button('↳  '+name(link.to),()=>go(link.to)));
      $('links').append(row);
    }
    $('space').textContent='关联其他会话'+(session.links.length?' · '+session.links.length:'');
  }
  $('space').onclick=()=>{
    $('workspace').hidden=!$('workspace').hidden;
    $('space').setAttribute('aria-expanded',String(!$('workspace').hidden));present();
  };
  $('start').onclick=()=>{session.start=reference();present();};
  $('branch').onclick=async()=>{
    const here=reference();
    if(here?.source!=='page')return;
    session.start=here;present();
    try{await chrome.tabs.create({url:'https://chatgpt.com/'});}
    catch{hint.textContent='请手动打开新聊天，起点仍保留。';}
  };
  $('cancel').onclick=()=>{session.start=null;$('label').value='';present();};
  $('connect').onclick=()=>{
    try{session.connect(reference(),$('label').value);$('label').value='';present();}
    catch(e){hint.textContent=e.message;}
  };
  $('returnLink').onclick=()=>{if(session.trail.length)go(session.trail.pop(),true);};
  function clear(){session.clear();$('label').value='';present();}
  $('empty').onclick=clear;
  present();
  return {update,clear};
}
