// Camera translation is in screen pixels. Card positions are in graph units.
export function zoomAt({x,y,z}, factor, px, py) {
  const next = Math.max(.00001,Math.min(4,z*factor));
  return {x:px-(px-x)*next/z,y:py-(py-y)*next/z,z:next};
}
export function bounds(nodes,pos) {
  let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity;
  for (const n of nodes) {
    const p=pos.get(n.id);
    x=Math.min(x,p.x); y=Math.min(y,p.y);
    r=Math.max(r,p.x+n.w); b=Math.max(b,p.y+n.h);
  }
  return nodes.length ? {x,y,w:r-x,h:b-y} : {x:0,y:0,w:1,h:1};
}
export function fit(box,w,h,pad=16) {
  const z=Math.min(1,(w-2*pad)/box.w,(h-2*pad)/box.h);
  const scale=Math.max(.00001,z);
  return {z:scale,x:w/2-(box.x+box.w/2)*scale,y:h/2-(box.y+box.h/2)*scale};
}
export function board($, redraw, current, move, Observer=ResizeObserver) {
  const area=$('viewport'), canvas=$('canvas'), mini=$('mini');
  let camera, drag, nodes=[], pos=new Map(), box, overview, skip=false;
  const manual=new Map(), layouts=new Map(), savedSlots=new Map();
  const ctx=mini.getContext('2d');
  let frame,changed=()=>{};
  function userFit(){fitAll();changed();}
  function fitAll(){camera=fit(box,area.clientWidth,Math.max(50,area.clientHeight-110),14);camera.y+=55;paint();}
  function paint(){
    const {x,y,z}=camera;
    canvas.style.transform='translate('+x+'px,'+y+'px) scale('+z+')';
    area.style.backgroundPosition=x+'px '+y+'px';
    $('zoom').textContent=(z<.01?'<1':Math.round(z*100))+'%';
    if(mini.hidden || !box) return;
    if(typeof requestAnimationFrame==='undefined')drawMini();
    else if(frame==null)frame=requestAnimationFrame(()=>{frame=null;if(box&&!mini.hidden)drawMini();});
  }
  function drawMini(){
    const {x,y,z}=camera;
    const w=mini.width,h=mini.height;
    overview=fit(box,w,h,8);
    const m=overview;
    ctx.clearRect(0,0,w,h);
    ctx.strokeStyle='#929292';ctx.lineWidth=1.5;
    ctx.beginPath?.();
    for(const n of nodes){
      const p=pos.get(n.id),parent=pos.get(n.parent);
      if(!parent)continue;
      ctx.moveTo?.(m.x+(parent.x+n.w/2)*m.z,m.y+(parent.y+15)*m.z);
      ctx.lineTo?.(m.x+(p.x+n.w/2)*m.z,m.y+(p.y+15)*m.z);
    }
    ctx.stroke?.();
    ctx.fillStyle='#929292';
    for(const n of nodes){
      const p=pos.get(n.id);
      ctx.fillRect(m.x+p.x*m.z,m.y+p.y*m.z,Math.max(2,n.w*m.z),Math.max(2,n.h*m.z));
    }
    ctx.strokeStyle='#777777'; ctx.lineWidth=2;
    const left=Math.max(1,m.x-x*m.z/z),top=Math.max(1,m.y-y*m.z/z);
    const right=Math.min(w-1,m.x+(area.clientWidth-x)*m.z/z);
    const bottom=Math.min(h-1,m.y+(area.clientHeight-y)*m.z/z);
    if(right>left && bottom>top) ctx.strokeRect(left,top,right-left,bottom-top);
  }
  function reset(){
    camera={x:0,y:0,z:1}; manual.clear(); layouts.clear();savedSlots.clear(); drag=null; box=null; nodes=[];pos=new Map();paint();
  }
  function center(id,force=false){
    const p=pos.get(id), n=nodes.find(v=>v.id===id);
    if(!p||!n)return;
    const {x,y,z}=camera,w=area.clientWidth,h=Math.max(1,area.clientHeight-50);
    if(!force && x+p.x*z>=0 && y+p.y*z>=56 && x+(p.x+n.w)*z<=w && y+(p.y+n.h)*z<=h)return;
    camera={x:w/2-(p.x+n.w/2)*z,y:h/2-(p.y+n.h/2)*z,z};paint();
  }
  function resize(){if(box)paint();}
  new Observer(resize).observe(area);
  function zoom(factor,x=area.clientWidth/2,y=area.clientHeight/2){
    camera=zoomAt(camera,factor,x,y);paint();changed();
  }
  $('plus').onclick=()=>zoom(1.25);
  $('minus').onclick=()=>zoom(.8);
  $('zoom').onclick=()=>zoom(1/camera.z);
  $('fit').onclick=userFit;
  $('center').onclick=()=>{center(current(),true);changed();};
  $('reset').onclick=()=>{reset();redraw(true);changed('reset');};
  $('overview').onclick=()=>{mini.hidden=!mini.hidden;$('overview').textContent=mini.hidden?'显示缩略图':'隐藏缩略图';$('overview').setAttribute('aria-pressed',String(!mini.hidden));paint();};
  area.addEventListener('wheel',e=>{
    e.preventDefault();
    const region=area.getBoundingClientRect();
    if(e.ctrlKey||e.metaKey) zoom(Math.exp(-e.deltaY*.01),e.clientX-region.left,e.clientY-region.top);
    else {
      camera.x-=e.shiftKey?e.deltaY:e.deltaX;
      camera.y-=e.shiftKey?0:e.deltaY;paint();changed();
    }
  },{passive:false});
  area.addEventListener('pointerdown',e=>{
    if(e.button!==0||drag)return;
    skip=false;
    const id=e.target.closest('.node')?.dataset.nodeId;
    drag={key:e.pointerId,id,x:e.clientX,y:e.clientY,start:{...(id?pos.get(id):camera)}};
  });
  area.addEventListener('pointermove',e=>{
    if(drag?.key!==e.pointerId)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!skip && Math.hypot(dx,dy)<4)return;
    if(!skip){area.setPointerCapture(e.pointerId);skip=true;}
    const {id,start}=drag;
    if(id){
      manual.set(id,{x:start.x+dx/camera.z,y:start.y+dy/camera.z});
      pos.set(id,manual.get(id));
      move(id,pos);
      box=bounds(nodes,pos);paint();
    }else{camera.x=start.x+dx;camera.y=start.y+dy;paint();}
  });
  const end=e=>{if(drag?.key===e.pointerId){drag=null;if(skip)changed();}};
  for(const event of ['pointerup','pointercancel','lostpointercapture'])area.addEventListener(event,end);
  area.addEventListener('pointerleave',e=>{if(!area.hasPointerCapture(e.pointerId))end(e);});
  area.addEventListener('click',e=>{if(skip&&e.detail){e.stopPropagation();skip=false;}},true);
  area.addEventListener('keydown',e=>{
    if(e.key==='+'||e.key==='=')zoom(1.25);
    else if(e.key==='-')zoom(.8);
    else if(e.key==='0')$('fit').click();
    else if(e.key.startsWith('Arrow')){
      camera.x+=e.key==='ArrowLeft'?50:e.key==='ArrowRight'?-50:0;
      camera.y+=e.key==='ArrowUp'?50:e.key==='ArrowDown'?-50:0;paint();changed();
    }else return;
    e.preventDefault();
  });
  function navigate(e){
    if(!overview)return;
    const r=mini.getBoundingClientRect();
    camera.x=area.clientWidth/2-((e.clientX-r.left)*mini.width/r.width-overview.x)/overview.z*camera.z;
    camera.y=area.clientHeight/2-((e.clientY-r.top)*mini.height/r.height-overview.y)/overview.z*camera.z;
    paint();changed();
  }
  mini.onpointerdown=e=>{mini.setPointerCapture(e.pointerId);navigate(e);};
  mini.onpointermove=e=>{if(mini.hasPointerCapture(e.pointerId))navigate(e);};
  reset();
  function hasVisibleCard(){
    const {x,y,z}=camera;
    return nodes.some(n=>{
      const p=pos.get(n.id),left=x+p.x*z,top=y+p.y*z;
      return left<area.clientWidth&&left+n.w*z>0&&top<area.clientHeight-50&&top+n.h*z>56;
    });
  }
  return {reset,center,fitAll,hasVisibleCard,
    setView(view){camera={...view};paint();},
    onChange(fn){changed=fn;},
    mergeSaved(data){
      for(const [id,p] of data.manual)manual.set(id,p);
      for(const [kind,rows] of data.layouts){
        if(!layouts.has(kind))layouts.set(kind,new Map());
        const slots=layouts.get(kind);
        const fixed=new Set();
        for(const [id,p] of rows){slots.set(id,p);fixed.add(id);}
        savedSlots.set(kind,fixed);
      }
    },
    clearAuto(){layouts.clear();savedSlots.clear();},
    remap(ids){
      for(const map of [manual,...layouts.values()]){
        for(const [old,id] of ids)if(map.has(old)){
          map.set(id,map.get(old));map.delete(old);
        }
      }
    },
    save:()=>({camera:{...camera},manual:[...manual],layouts:[...layouts].map(([key,map])=>[key,[...map]])}),
    restore(data){layouts.clear();savedSlots.clear();for(const [k,v] of data.layouts||[])layouts.set(k,new Map(v));camera=data.camera;manual.clear();for(const [key,value] of data.manual)manual.set(key,value);},
    layout(items,auto,stable,horizontal){
    nodes=items;pos=new Map(auto);
    if(stable){
      const slots=layouts.get(stable)||new Map();
      layouts.set(stable,slots);
      // Reserve existing cards first. Only newly created cards need a free lane.
      const across=horizontal?'y':'x',along=horizontal?'x':'y';
      // A window of messages can start halfway down a saved tree. Keep
      // its coordinates in the original space as earlier rows reappear.
      const fixed=savedSlots.get(stable);
      const anchor=items.find(n=>fixed?.has(n.id)&&slots.has(n.id));
      const offset=anchor?slots.get(anchor.id)[along]-auto.get(anchor.id)[along]:0;
      const gap=(horizontal?items[0]?.h:items[0]?.w)+18;
      const bands=new Map();
      const band=p=>Math.round(p[along]/(horizontal?234:95));
      function reserve(p){
        const k=band(p);
        if(!bands.has(k))bands.set(k,new Set());
        bands.get(k).add(Math.round(p[across]/gap*2));
      }
      for(const n of items){
        if(!fixed?.has(n.id)&&slots.get(n.id)?.[along]!==auto.get(n.id)[along]+offset)slots.delete(n.id);
        const p=manual.get(n.id)||slots.get(n.id);
        if(p){pos.set(n.id,p);reserve(p);}
      }
      for(const n of items){
        if(slots.has(n.id)||manual.has(n.id))continue;
        const p={...auto.get(n.id)},parent=pos.get(n.parent);
        p[along]+=offset;
        if(parent)p[across]=parent[across];
        const used=bands.get(band(p));
        if(used)for(;;){
          const i=Math.round(p[across]/gap*2);
          if(!used.has(i)&&!used.has(i-1)&&!used.has(i+1))break;
          p[across]+=gap;
        }
        slots.set(n.id,p);pos.set(n.id,p);reserve(p);
      }
    }
    for(const [id,p] of manual)if(pos.has(id))pos.set(id,p);
    box=bounds(nodes,pos);paint();return pos;
  }};
}
