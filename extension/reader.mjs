// Only text and a fixed vocabulary of elements cross into the reading view.
const tags=new Set('p br hr h1 h2 h3 h4 h5 h6 ul ol li blockquote strong b em i del s sup sub code pre table thead tbody tr th td a u'.split(' '));
const mathTags=new Set('math mrow mi mn mo mtext mspace ms mfrac msqrt mroot msup msub msubsup munder mover munderover mmultiscripts mprescripts none mtable mtr mtd mstyle merror mpadded mphantom menclose'.split(' '));
export function safeLink(raw){
  if(!/^https?:\/\//i.test(raw))return null;
  try{return new URL(raw).href;}catch{return null;}
}
function codeBlock(dom,lang,text){
  const box=dom.createElement('div'),bar=dom.createElement('div'),copy=dom.createElement('button');
  const pre=dom.createElement('pre'),code=dom.createElement('code');
  const english=dom.documentElement?.lang==='en';
  box.className='snippet';bar.className='snippetBar';
  const python=/^(python[23]?|py)$/i.test(lang)||(!lang&&/^(?:from \w+ import |import \w+|def \w+\()/m.test(text));
  bar.textContent=python?'Python':lang||(english?'Code':'代码');
  copy.textContent=english?'Copy':'复制';
  copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(text);copy.textContent=english?'Copied':'已复制';}
    catch{copy.textContent=english?'Select manually':'请手动复制';}
  };
  bar.append(copy);
  if(python&&text.length<60000){
    const tokens=/#.*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\b(?:import|from|as|def|class|for|while|if|else|elif|in|not|is|and|or|return|with|try|except|raise|lambda|True|False|None|pass|break|continue|yield)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\s*[.(=])/g;
    let at=0;
    for(const match of text.matchAll(tokens)){
      const word=match[0],part=dom.createElement('span');
      code.append(text.slice(at,match.index));
      part.className=word.startsWith('#')?'comment':/^['"]/.test(word)?'string':/^\d/.test(word)?'number':
        /^\s*[.(=]/.test(text.slice(match.index+word.length))?'name':'keyword';
      part.textContent=word;code.append(part);at=match.index+word.length;
    }
    code.append(text.slice(at));
  }else code.textContent=text;
  pre.append(code);box.append(bar,pre);return box;
}

function build(dom,item,links,depth=0){
  if(typeof item==='string')return dom.createTextNode(item);
  const {tag,children=[],href,lang,display,start}=item;
  if(tag==='pre'&&children.length===1&&children[0]?.tag==='code'&&typeof children[0].children?.[0]==='string')
    return codeBlock(dom,lang,children[0].children[0]);
  if(tag==='visual'&&Number.isInteger(item.slot)){
    const wrap=dom.createElement('span');
    wrap.className='visual';wrap.dataset.slot=String(item.slot);
    const url=safeLink(href);
    const fallback=dom.createElement(url?'a':'span');
    const english=dom.documentElement?.lang==='en';
    fallback.textContent=item.alt+' · '+(url?(english?'Open image':'打开原图'):(english?'View in original message':'请在原文中查看'));
    if(url){fallback.href=url;fallback.target='_blank';fallback.rel='noopener noreferrer';}
    wrap.append(fallback);return wrap;
  }
  if(depth>60||(!tags.has(tag)&&!mathTags.has(tag)))return dom.createTextNode('');
  const el=mathTags.has(tag)?dom.createElementNS('http://www.w3.org/1998/Math/MathML',tag):dom.createElement(tag);
  if(tag==='math'&&display==='block')el.setAttribute('display','block');
  if(tag==='ol'&&Number.isInteger(start))el.start=start;
  if(tag==='pre'&&lang)el.dataset.lang=lang;
  if(tag==='a'&&safeLink(href)){
    const url=safeLink(href);
    const label=children.filter(v=>typeof v==='string').join('').trim();
    const title=item.title||label||new URL(url).hostname;
    if(!links.has(url))links.set(url,title);
    el.title=title+' · '+new URL(url).hostname;
    el.href=url;el.target='_blank';el.rel='noopener noreferrer';
  }
  for(const child of children)el.append(build(dom,child,links,depth+1));
  return el;
}
const part=(tag,children,attrs={})=>({tag,children,...attrs});
function inline(src,level=0){
  if(level>5)return [src];
  const result=[];
  const token=/(`+)([^`\n]+?)\1|(!?)\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)|(\*\*|__|~~|\*)([^\n]+?)\6|\n/g;
  let at=0;
  for(const m of src.matchAll(token)){
    if(m.index>at)result.push(src.slice(at,m.index));
    if(m[1])result.push(part('code',[m[2]]));
    else if(m[5])result.push(part('a',[m[4]||'图片'],{href:m[5]}));
    else if(m[6])result.push(part(m[6]==='*'?'em':m[6]==='~~'?'del':'strong',inline(m[7],level+1)));
    else result.push(part('br',[]));
    at=m.index+m[0].length;
  }
  if(at<src.length)result.push(src.slice(at));
  return result;
}
const block=/^ {0,3}(?:#{1,6} |>{1}|[-+*] |\d+[.)] |```|~~~|---+$|\*\*\*+$)/;
const cells=s=>s.trim().replace(/^\||\|$/g,'').split(/(?<!\\)\|/).map(x=>x.trim().replace(/\\\|/g,'|'));
export function markdown(value,depth=0){
  if(depth>10)return [value];
  const lines=value.replace(/\r\n?/g,'\n').split('\n'),result=[];
  let i=0;
  while(i<lines.length){
    const line=lines[i++],s=line.trim();
    if(!s)continue;
    let m;
    if((m=s.match(/^(`{3,}|~{3,})\s*([^\s]*)/))){
      const body=[];
      while(i<lines.length&&!lines[i].trim().startsWith(m[1]))body.push(lines[i++]);
      i++;
      result.push(part('pre',[part('code',[body.join('\n')])],{lang:m[2].slice(0,32)}));
    }else if((m=s.match(/^(#{1,6})\s+(.+)/))){
      result.push(part('h'+m[1].length,inline(m[2])));
    }else if(/^(?:-{3,}|\*{3,}|_{3,})$/.test(s)){
      result.push(part('hr',[]));
    }else if(s.startsWith('>')){
      const quote=[s.slice(1).trimStart()];
      while(i<lines.length&&/^\s*>/.test(lines[i]))quote.push(lines[i++].replace(/^\s*> ?/,''));
      result.push(part('blockquote',markdown(quote.join('\n'),depth+1)));
    }else if((m=s.match(/^(\d+[.)]|[-+*])\s+/))){
      const ordered=/^\d/.test(m[1]),items=[];
      const marker=ordered?/^\d+[.)]\s+/:/^[-+*]\s+/;
      i--;
      while(i<lines.length&&marker.test(lines[i].trimStart())){
        const body=[lines[i++].trimStart().replace(marker,'')];
        while(i<lines.length&&/^ {2,}\S|^ {3,}/.test(lines[i]))body.push(lines[i++].slice(2));
        items.push(part('li',markdown(body.join('\n'),depth+1)));
      }
      result.push(part(ordered?'ol':'ul',items,{start:ordered?parseInt(m[1],10):undefined}));
    }else if(s.includes('|')&&i<lines.length&&cells(lines[i]).every(x=>/^:?-{3,}:?$/.test(x))){
      i++;
      const row=(text,tag)=>part('tr',cells(text).map(x=>part(tag,inline(x))));
      const data=[];
      while(i<lines.length&&lines[i].includes('|'))data.push(row(lines[i++],'td'));
      result.push(part('table',[part('thead',[row(s,'th')]),part('tbody',data)]));
    }else{
      const paragraph=[line];
      while(i<lines.length&&lines[i].trim()&&!block.test(lines[i]))paragraph.push(lines[i++]);
      result.push(part('p',inline(paragraph.join('\n'))));
    }
  }
  return result;
}
export function renderMessage(target,node,dom=document){
  const data=node.rich?.length?node.rich:markdown(node.text);
  target.replaceChildren();
  const links=new Map();
  for(const item of data)target.append(build(dom,item,links));
  if(!links.size)return;
  const sources=dom.createElement('section'),heading=dom.createElement('strong');
  sources.className='sources';
  heading.textContent=(dom.documentElement?.lang==='en'?'Sources':'参考来源')+' · '+links.size;
  sources.append(heading);
  for(const [url,title] of links){
    const link=dom.createElement('a'),host=dom.createElement('small'),label=dom.createElement('span');
    link.href=url;link.target='_blank';link.rel='noopener noreferrer';
    host.textContent=new URL(url).hostname;label.textContent=title;
    link.append(host,label);sources.append(link);
  }
  target.append(sources);
}

export function displayVisuals(target,images,dom=document){
  for(const {slot,src} of images){
    if(!Number.isInteger(slot)||!/^data:image\/(?:png;base64,|svg\+xml;charset=utf-8,)/.test(src))continue;
    const wrap=target.querySelector('.visual[data-slot="'+slot+'"]');
    if(!wrap)continue;
    const img=dom.createElement('img');
    img.alt=wrap.textContent.split(' · ')[0];
    img.onload=()=>{
      const link=wrap.querySelector('a');
      if(link)link.replaceChildren(img);else wrap.replaceChildren(img);
    };
    img.src=src;
  }
}
