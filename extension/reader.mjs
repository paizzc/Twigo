// Only text and a fixed vocabulary of elements cross into the reading view.
const tags=new Set('p br hr h1 h2 h3 h4 h5 h6 ul ol li blockquote strong b em i del s sup sub code pre table thead tbody tr th td a u'.split(' '));
const mathTags=new Set('math mrow mi mn mo mtext mspace ms mfrac msqrt mroot msup msub msubsup munder mover munderover mmultiscripts mprescripts none mtable mtr mtd mstyle merror mpadded mphantom menclose'.split(' '));
export function safeLink(raw){
  if(!/^https?:\/\//i.test(raw))return null;
  try{return new URL(raw).href;}catch{return null;}
}
function build(dom,item,depth=0){
  if(typeof item==='string')return dom.createTextNode(item);
  const {tag,children=[],href,lang,display,start}=item;
  if(depth>60||(!tags.has(tag)&&!mathTags.has(tag)))return dom.createTextNode('');
  const el=mathTags.has(tag)?dom.createElementNS('http://www.w3.org/1998/Math/MathML',tag):dom.createElement(tag);
  if(tag==='math'&&display==='block')el.setAttribute('display','block');
  if(tag==='ol'&&Number.isInteger(start))el.start=start;
  if(tag==='pre'&&lang)el.dataset.lang=lang;
  if(tag==='a'&&safeLink(href)){
    el.href=safeLink(href);el.target='_blank';el.rel='noopener noreferrer';
  }
  for(const child of children)el.append(build(dom,child,depth+1));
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
  for(const item of data)target.append(build(dom,item));
}
