(() => {
  if (globalThis.synapseVisiblePathAttached) return;
  globalThis.synapseVisiblePathAttached = true;

  const legacy = '[data-message-author-role="user"], [data-message-author-role="assistant"]';
  const modern = '[data-content-search-unit-key$=":user"], [data-content-search-unit-key$=":assistant"]';
  const messageSelector = modern + ', ' + legacy;
  const mainSelector = 'main, [role="main"]';
  const headings = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  const hidden = '[hidden], [aria-hidden="true"], dialog, [role="dialog"]';
  const roleByHeading = new Map([
    ['你说', 'user'],['你說','user'],['Vous avez dit','user'],['Du','user'],['Dijiste','user'],['あなた','user'],['ChatGPT','assistant'],['ChatGPT a dit','assistant'],['ChatGPT dijo','assistant'], ['You said', 'user'], ['ChatGPT 说', 'assistant'], ['ChatGPT said', 'assistant']
  ]);

  function getConversationId() {
    return location.pathname.match(/\/c\/([a-z0-9-]+)\/?$/i)?.[1] ?? null;
  }

  function turnRole(element) {
    return roleByHeading.get(element.textContent.trim().replace(/[:：]\s*$/, ''));
  }

  function visible(element) {
    if(element.closest(hidden))return false;
    return element.checkVisibility?element.checkVisibility({checkVisibilityCSS:true}):!!element.getClientRects().length&&getComputedStyle(element).visibility!=='hidden';
  }

  function contentId(role, text) {
    let hash = 2166136261;
    for (const character of text) hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
    return role + ':' + (hash >>> 0).toString(36) + ':' + text.length;
  }

  function messageText(unit, role, label) {
    // Search wrappers can include a thinking summary, role label and toolbar.
    const blocks = role === 'assistant'
      ? [...unit.querySelectorAll('.markdown')].filter(el =>
          visible(el) && !el.parentElement.closest('.markdown') && !el.closest('button,[role="button"]'))
      : [];
    const sources = blocks.length ? blocks : [unit];
    const noise = 'button,[role="button"],[role="toolbar"],[role="status"],.sr-only';
    // Exclude controls by identity. Removing their captions from a string
    // can erase an identical word in a paragraph or code sample.
    function readBody(node) {
      if (node.nodeType === Node.TEXT_NODE) return node.nodeValue;
      if (node.nodeType !== Node.ELEMENT_NODE || node === label || node.matches(noise) || !visible(node)) return '';
      if (node.tagName === 'BR') return '\n';
      if (!node.querySelector(noise) && !(label && node.contains(label))) return node.innerText;
      let text = '';
      for (const child of node.childNodes) {
        const part = readBody(child);
        if (!part) continue;
        const block = child.nodeType === Node.ELEMENT_NODE && !getComputedStyle(child).display.startsWith('inline');
        if (block && text && !text.endsWith('\n')) text += '\n';
        text += part;
        if (block && !text.endsWith('\n')) text += '\n';
      }
      return text;
    }
    return sources.map(source => readBody(source).trim()).filter(Boolean).join('\n\n');
  }

  function labelledTurns(root) {
    const labels = [...root.querySelectorAll(headings)].filter(element => visible(element) && !element.closest('.markdown,pre,nav,aside') && turnRole(element));
    const shared=new Set(),occupied=new Set();
    for(const label of labels)for(let p=label.parentElement;p&&p!==root;p=p.parentElement){
      if(occupied.has(p))shared.add(p);
      occupied.add(p);
    }
    const turns = [];
    for (const label of labels) {
      let boundary = label.parentElement;
      while (boundary && boundary !== root) {
        if (shared.has(boundary)) break;
        const text = messageText(boundary, turnRole(label), label);
        if (text) {
          turns.push({ role: turnRole(label), text, stableId: null, element: boundary });
          break;
        }
        boundary = boundary.parentElement;
      }
    }
    return turns;
  }

  function turnIdentity(element, role) {
    const turn = element.closest('[data-turn-key], [data-turn-id]');
    const key = turn?.getAttribute('data-turn-key') ?? turn?.getAttribute('data-turn-id');
    return key && !key.startsWith('fallback-') ? key + ':' + role : null;
  }

  function versionInfo(turn, role) {
    if (!turn) return {};
    const selector = 'button[aria-label],button[title]';
    let hint = false;
    for (const button of turn.querySelectorAll(selector)) {
      if (!visible(button)) continue;
      const name = (button.getAttribute('aria-label') || button.title || '').trim();
      if (!/^(?:查看版本|上(?:一|一个)|下(?:一|一个)|previous |next |view )(?:版本|回答|回复|消息|versions?|responses?|answers?|messages?)?(?:$|[\s,，:：])/i.test(name)) continue;
      if (/^(上一|下一|previous|next|view)$/i.test(name)) continue;
      if (/回答|回复|responses?|answers?/i.test(name) && role !== 'assistant') continue;
      const own = button.closest('[data-message-author-role]')?.getAttribute('data-message-author-role');
      if (own && own !== role) continue;
      const group = button.parentElement?.innerText?.trim() || '';
      const match = (name + ' ' + (group.length < 70 ? group : '')).match(/(?:^|\D)(\d{1,4})\s*(?:\/|of|／)\s*(\d{1,4})(?!\d)/i);
      if (match && +match[1] >= 1 && +match[1] <= +match[2] && +match[2] > 1) {
        return { versionControl:true, version:{ index:+match[1], total:+match[2] } };
      }
      hint = true;
    }
    return { versionControl:hint };
  }

  // Capture semantic markup already rendered by ChatGPT. No HTML, attributes
  // or event handlers from the host page are inserted into the extension.
  // Only capture a displayed graphic when the reader requests this turn.
  // The map, history cache and exports never receive image bytes.
  function snapshotImage(el,tag){
    if(tag==='svg'||tag==='diagram'){
      const clone=el.cloneNode(true);
      const src=[el,...el.querySelectorAll('*')],dst=[clone,...clone.querySelectorAll('*')];
      if(src.length>5000)return;
      for(let i=0;i<src.length;i++){
        const out=dst[i];
        if(/^(script|style|image|iframe|object|embed|audio|video|animate.*|set|link|meta|base|form|input|button|template)$/i.test(out.localName)){out.remove();continue;}
        if(tag==='diagram'&&src[i].namespaceURI==='http://www.w3.org/1999/xhtml'){
          if(i&&src[i].matches('[hidden],.sr-only,[role=toolbar]')){out.remove();continue;}
          for(const attr of [...out.attributes])out.removeAttributeNode(attr);
        }
        for(const attr of [...out.attributes]){
          if(/^on|^style$|^src|^action$|^formaction$|^target$|^class$/i.test(attr.name)||
            (attr.localName==='href'&&!attr.value.startsWith('#')))out.removeAttributeNode(attr);
        }
        const css=getComputedStyle(src[i]);
        for(const key of ['fill','stroke','stroke-width','color','font-size','font-family','font-weight','text-anchor','opacity','background-color','white-space','line-height','display','stroke-dasharray','stroke-linejoin','stroke-linecap','letter-spacing','text-align','box-sizing','padding','border','border-radius','margin','align-items','justify-content','flex-direction','flex-wrap','grid-template-columns','grid-template-rows','gap','vertical-align','position','top','left','right','bottom','transform','transform-origin','width','height']){
          const value=css.getPropertyValue(key);
          if(value&&!value.includes('url('))out.style.setProperty(key,value);
        }
      }
      const box=el.getBoundingClientRect();
      if(tag==='diagram'){
        const w=Math.ceil(box.width),h=Math.ceil(box.height);
        if(!w||!h||w*h>10000000)return;
        Object.assign(clone.style,{margin:'0',position:'relative',inset:'auto',transform:'none'});
        const xml=new XMLSerializer().serializeToString(clone);
        const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><foreignObject width="100%" height="100%">'+xml+'</foreignObject></svg>';
        return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
      }
      if(box.width&&box.height){
        clone.setAttribute('width',Math.ceil(box.width));clone.setAttribute('height',Math.ceil(box.height));
        clone.style.maxWidth='none';clone.style.width=Math.ceil(box.width)+'px';clone.style.height=Math.ceil(box.height)+'px';
      }
      // Standalone image context, never inject markup into the extension.
      return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(clone));
    }
    const w=el.naturalWidth||el.width,h=el.naturalHeight||el.height;
    if(!w||!h||el.complete===false)return;
    const scale=Math.min(1,1800/Math.max(w,h));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    canvas.getContext('2d').drawImage(el,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/png');
  }

  const diagramSelector='[role=img],figure,[data-diagram],[data-testid*=diagram],div[style]';
  const extras='img,svg,canvas,a[href],[data-url],[data-href]';
  function diagram(el){
    if(!el.matches(diagramSelector)||el.matches('svg,img,canvas')||!el.innerText?.trim()||
       el.querySelector('a[href],pre,table,iframe,canvas,img,video,input,button,.markdown')||
       el.closest('.katex,pre,code,[role=toolbar]'))return false;
    const box=el.getBoundingClientRect();
    if(box.width<100||box.height<55||box.height>3200)return false;
    return el.matches('[role=img],figure,[data-diagram],[data-testid*=diagram]')||
      (!!el.querySelector('svg')||/[↓→↑←]/.test(el.innerText))&&el.querySelectorAll('div[style]').length>=2;
  }
  function richAnswer(unit,images) {
    let remaining=8*1024*1024,index=0;
    function visual(el,tag){
      if(el.closest('.katex,nav,[role=toolbar]')||!visible(el))return [];
      const rect=el.getBoundingClientRect();
      if(rect.width<40&&rect.height<40)return [];
      const alt=(tag==='diagram'?el.innerText.trim().slice(0,500):'')||el.getAttribute('alt')||el.getAttribute('aria-label')||el.querySelector('title')?.textContent||'图像';
      const href=tag==='img'&&/^https?:\/\//i.test(el.currentSrc||el.src)?el.currentSrc||el.src:undefined;
      const slot=index++;
      if(images&&slot<20&&remaining>0)try{
        const src=snapshotImage(el,tag);
        if(src&&src.length<=remaining){images.push({slot,src});remaining-=src.length;}
      }catch{} // A cross-origin canvas may not be read. Keep the original link.
      return [{tag:'visual',slot,alt,href,loaded:tag==='img'?!!el.complete&&el.naturalWidth>0:undefined}];
    }
    function source(el){
      const href=el.href||el.getAttribute('data-url')||el.getAttribute('data-href');
      if(typeof href!=='string'||!/^https?:\/\//i.test(href))return [];
      const title=el.getAttribute('title')||el.getAttribute('aria-label')||'';
      return [{tag:'a',href,title,children:[el.innerText?.trim()||title||href]}];
    }
    const roots=[...unit.querySelectorAll('.markdown')].filter(el=>
      visible(el)&&!el.parentElement.closest('.markdown')&&!el.closest('button,[role="button"]'));
    const allowed=/^(p|br|hr|h[1-6]|[uo]l|li|blockquote|strong|b|em|i|del|s|sup|sub|code|pre|table|thead|tbody|tr|th|td|a|u)$/;
    function read(el,depth=0,math=false){
      if(depth>50)return [];
      if(el.nodeType===Node.TEXT_NODE)return [el.nodeValue];
      if(!el.tagName)return [];
      const tag=el.tagName.toLowerCase();
      if(!math&&/^(img|canvas|svg)$/.test(tag))return visual(el,tag);
      if(!math&&diagram(el)&&visible(el))return visual(el,'diagram');
      if(!math&&(tag==='button'||el.matches('[role=button],[data-url],[data-href]'))&&visible(el)){
        const links=source(el);
        if(links.length&&!el.querySelector('img,canvas,svg'))return links;
        return [...links,...[...el.querySelectorAll(extras)].filter(x=>visible(x)&&!x.closest('svg *')).flatMap(x=>
          x.matches('img,svg,canvas')?visual(x,x.localName):source(x))];
      }
      if(/^(script|style|button|svg|annotation|annotation-xml|iframe|template)$/.test(tag))return [];
      if(!math&&el.matches('[hidden],[aria-hidden=true],[role=button],[role=toolbar],.sr-only,.katex-html'))return [];
      if(!math&&tag!=='math'&&!el.matches('.katex-mathml')&&el.checkVisibility&&
          !el.checkVisibility({checkVisibilityCSS:true})&&el.getClientRects?.().length===0&&
          getComputedStyle(el).display!=='contents')return [];
      if(/^h[1-6]$/.test(tag)&&el.textContent&&turnRole(el))return [];
      if(tag==='pre'&&!el.querySelector('svg[role=img],canvas')){
        const code=el.querySelector('code,.cm-content')||el;
        return [{tag,lang:code.getAttribute('data-language')||el.getAttribute('data-language')||code.className?.match?.(/language-([\w+#-]+)/)?.[1],
          children:[{tag:'code',children:[code.innerText||code.textContent||'']}]}];
      }

      const children=Array.from(el.childNodes).flatMap(x=>read(x,depth+1,math||tag==='math'));
      if(tag==='math')return [{tag,children,display:el.closest('.katex-display')?'block':'inline'}];
      if(tag==='semantics'||(!math&&!allowed.test(tag)))return children;
      const item={tag,children};
      if(tag==='a'&&/^https?:/.test(el.href)){
        item.href=el.href;item.title=el.getAttribute('title')||el.getAttribute('aria-label')||'';
        if(!children.length)children.push(item.title||el.href);
      }
      if(tag==='ol')item.start=el.start;
      return [item];
    }
    const parts=roots.length?[...roots]:[unit];
    if(roots.length){
      const outside=[];
      for(const extra of unit.querySelectorAll(extras+','+diagramSelector)){
        if(!extra.matches(extras)&&!diagram(extra))continue;
        if(outside.some(parent=>parent.contains(extra)))continue;
        if(extra.closest('.markdown,nav,[role=toolbar],svg *')||!visible(extra))continue;
        if(extra.closest('a[href]')!==extra&&extra.closest('a[href]'))continue;
        outside.push(extra);parts.push(extra);
      }
      if(parts.length>roots.length)parts.sort((a,b)=>a.compareDocumentPosition(b)&4?-1:1);
    }
    const result=parts.flatMap(el=>read(el));
    return result.some(v=>typeof v==='object')?result:undefined;
  }

  function snapshot(conversationId, localIds) {
    const main = document.querySelector(mainSelector)||document.body;
    const mapping = Object.create(null);
    const elements = new Map();
    const routeIds = [];
    const roles = [];
    let units = [...main.querySelectorAll(messageSelector)];
    if(!units.length&&main!==document.body)units=[...document.body.querySelectorAll(messageSelector)];
    const turns = [];
    let parent = null;
    for (const unit of units) {
      if (unit.parentElement.closest(messageSelector)) continue;
      if (!visible(unit)||unit.closest('aside,nav,[role=navigation],[contenteditable=true]')) continue;
      const role = unit.getAttribute('data-message-author-role')
        ?? unit.getAttribute('data-content-search-unit-key')?.split(':').at(-1);
      const text = messageText(unit, role) || ([...unit.querySelectorAll('img,canvas,svg')].some(el=>{
        const box=el.getBoundingClientRect();
        return visible(el)&&(box.width>=40||box.height>=40);
      }) ? '〔图片〕' :
        unit.querySelector('[data-file-name]') ? '〔附件〕' :
        role==='assistant'&&unit.querySelector('a[href],[data-url],[data-href]')?'〔参考来源〕':'');
      if (!text) continue;
      const modernId = unit.getAttribute('data-chatgpt-search-message-ids')?.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i)?.[0];
      const stableId = unit.getAttribute('data-message-id') || modernId || turnIdentity(unit, role);
      turns.push({ role, text, stableId, element: unit });
    }
    for (const { role, text, stableId, element } of turns.length ? turns : labelledTurns(main)) {
      const identity = stableId || turnIdentity(element, role);
      // A repeated sentence is not an identity. Reuse a weak ID only for
      // the same rendered element and text, never across unrelated mounts.
      const fingerprint = identity || contentId(role, text);
      let id = identity;
      if (!id) {
        const previous = localIds.elements.get(element);
        id = previous?.fingerprint === fingerprint ? previous.id : 'local:' + (++localIds.sequence);
        localIds.elements.set(element, { fingerprint, id });
      }
      const explicitParent = element.getAttribute('data-parent-message-id') ||
        element.closest('[data-parent-message-id]')?.getAttribute('data-parent-message-id');
      const turn = element.closest('article, [data-turn-id], [data-turn-key]');
      const {versionControl, version} = versionInfo(turn, role);
      if (version && identity && identity === turnIdentity(element,role)) id += ':v' + version.index;
      if (Object.hasOwn(mapping, id)) continue;
      routeIds.push(fingerprint);
      roles.push(role);
      const attachments = [...element.querySelectorAll('[data-file-name]')]
        .filter(visible).map(e => ({ name:e.getAttribute('data-file-name') }));
      mapping[id] = { rich:role==='assistant'?richAnswer(element):undefined, parent, explicitParent, version, versionControl: !!versionControl,
        message: { author: { role }, metadata:{ attachments }, content: { parts: [text] } } };
      elements.set(id, element);
      parent = id;
    }
    const title = document.title.trim() || 'ChatGPT 当前对话';
    return {
      ids: routeIds, elements, roles,
      incomplete: roles.some((role, i) => role === 'user' && roles[i-1] === 'user'),
      data: routeIds.length ? JSON.stringify({ id: conversationId, title,
        theme:document.documentElement?.classList.contains('dark')?'dark':
          document.documentElement?.classList.contains('light')?'light':undefined, current_node: parent, mapping }) : null,
      diagnostics: { candidates: units.length, roleHeadings: [...main.querySelectorAll(headings)].filter(turnRole).length }
    };
  }

  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'synapse:chatgpt' || port.sender?.id !== chrome.runtime.id) return;
    let conversationId = getConversationId();
    const localIds = { elements: new WeakMap(), sequence: 0 };
    let previousIds;
    let previousStable;
    const stableSeen = new Set();
    let lastReady;
    let candidate = null;
    let scan;
    let lastSent;
    let targets;
    let locating;
    let walk;
    let pendingWindow;
    let pendingCount = 0;
    let mountedRoles = [];
    function endWalk(result) {
      if (!walk) return;
      const job = walk;
      walk = undefined;
      clearTimeout(job.timer);
      for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
        document.removeEventListener?.(type, cancelWalk, true);
      }
      if (result && job.conversationId === getConversationId()) {
        port.postMessage({ operation: result, conversationId: job.conversationId });
      }
    }
    function cancelWalk() {
      endWalk('stopped');
    }

    function scrollContainer(element) {
      for (let p = element?.parentElement; p; p = p.parentElement) {
        if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
      }
      return document.scrollingElement;
    }

    function startWalk(request, onFound) {
      const pane = scrollContainer(targets?.values().next().value);
      if (!pane) {
        port.postMessage({ operation: 'partial', conversationId });
        return;
      }
      const origin = pane.scrollTop;
      const anchor = [...(targets ?? [])].find(([, el]) => el.getBoundingClientRect().bottom > 0);
      const anchorTop = anchor?.[1].getBoundingClientRect().top;
      const atBottom = pane.scrollHeight - origin - pane.clientHeight < 8;
      const job = walk = { conversationId, timer: null };
      const seeking = !!onFound;
      let direction = request.direction === 1 ? 1 : -1;
      let passes = 0;
      let steps = 0;
      let unchanged = 0;
      let last;
      const limit = seeking ? 96 : 220;
      for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
        document.addEventListener?.(type, cancelWalk, { capture: true, passive: true });
      }
      function finish(result) {
        if (walk !== job) return;
        pane.scrollTo({ top: atBottom ? pane.scrollHeight : origin, behavior: 'instant' });
        job.timer = setTimeout(() => {
          if (walk !== job) return;
          read();
          const restored = targets?.get(anchor?.[0]);
          if (walk !== job) return;
          if (!atBottom && restored) {
            pane.scrollBy({ top: restored.getBoundingClientRect().top - anchorTop, behavior: 'instant' });
          }
          endWalk(result);
        }, 450);
      }
      function advance() {
        if (walk !== job) return;
        checkRoute();
        if (walk !== job) return;
        if (!pane.isConnected || document.hidden) return endWalk('stopped');
        read();
        if (walk !== job) return;
        if (pendingWindow && pendingCount < 9 && ++steps <= limit) {
          job.timer = setTimeout(advance, 320);
          return;
        }
        if (seeking && targets?.get(request.id)?.isConnected) {
          endWalk(null);
          onFound();
          return;
        }
        if (++steps > limit) return finish(seeking ? 'missing' : 'partial');
        const items = [...(targets?.values() ?? [])];
        const stamp = [Math.round(pane.scrollTop), pane.scrollHeight, ...(targets?.keys() ?? [])].join('|');
        unchanged = stamp === last ? unchanged + 1 : 0;
        last = stamp;
        const distance = direction < 0 ? pane.scrollTop : pane.scrollHeight - pane.clientHeight - pane.scrollTop;
        if (unchanged >= 3 && distance <= 3) {
          if (passes++ || (seeking && request.direction)) {
            return finish(seeking ? 'missing' : items.length ? 'scanned' : 'partial');
          }
          direction *= -1;
          last = null;
          unchanged = 0;
        } else if (unchanged >= 6) return finish(seeking ? 'missing' : 'partial');
        // Jump to a mounted boundary, then advance by a partial screen if
        // the item is taller than the viewport or the boundary hasn't moved.
        // The first answer is a better overlap anchor than a short prompt
        // when the renderer virtualizes entire turns.
        const firstAnswer = mountedRoles.indexOf('assistant');
        const edge = direction < 0 ? items[firstAnswer === 1 ? 1 : 0] : items.at(-1);
        const bounds = pane.getBoundingClientRect?.();
        const top = pane === document.scrollingElement ? 0 : bounds?.top ?? 0;
        const box = edge?.getBoundingClientRect();
        const ahead = box && (direction < 0 ? box.top < top - 4 : box.bottom > top + pane.clientHeight + 4);
        if (ahead && !unchanged) {
          edge.scrollIntoView({ block: direction < 0 ? 'start' : 'end', behavior: 'instant' });
        } else {
          pane.scrollBy({ top: direction * pane.clientHeight * 0.78, behavior: 'instant' });
        }
        job.timer = setTimeout(advance, 620);
      }
      advance();
    }
    // Restrict the action to one message's toolbar. Never activate a menu
    // item, edit the composer, or send a message for the user.
    function openFork(request,element){
      const reply=fork=>port.postMessage({fork,id:request.id,conversationId:request.conversationId});
      if(!element||document.hidden||getConversationId()!==request.conversationId)return reply('stale');
      const fresh=snapshot(conversationId,localIds);
      if(fresh.elements.get(request.id)!==element)return reply('stale');
      const message=JSON.parse(fresh.data).mapping[request.id].message;
      const names=message.metadata.attachments.map(f=>f.name||'附件');
      const text=message.content.parts[0]+(names.length?'\n附件：'+names.join('、'):'');
      if(message.author.role!==request.role||text!==request.text)return reply('stale');
      if(request.type!=='twigo:preview'||request.role!=='user')return reply('missing');
      const match=/^(查看版本|檢視版本|See versions|View versions)$/i;
      const stop='main, [role="main"], body';
      const peers=[...fresh.elements.values()].filter((other,i)=>other!==element&&fresh.roles[i]===request.role);
      for(let box=element;box&&!box.matches(stop);box=box.parentElement){
        if(peers.some(other=>box.contains(other)))break;
        const options=[...box.querySelectorAll('button[aria-label],button[title]')].filter(b=>
          match.test((b.getAttribute('aria-label')||b.title||'').trim())&&visible(b)&&
          !b.disabled&&b.getAttribute('aria-disabled')!=='true'&&!b.closest('.markdown,pre,code,nav,aside,[contenteditable=true]')&&
          ![...fresh.elements.values()].some(other=>other!==element&&other.contains(b)));
        if(options.length>1)break;
        if(options.length===1){
          const control=options[0];
          control.scrollIntoView({block:'center',behavior:'instant'});
          control.click();return reply('preview');
        }
        if(box.matches('article,[data-testid^="conversation-turn-"]'))break;
      }
      reply('missing');
    }
    let collecting=false,stopRead=false;
    const versionLabel=/^(查看版本|檢視版本|See versions|View versions)$/i;
    const buttonName=b=>(b.getAttribute('aria-label')||b.title||b.innerText||'').trim();
    function versionButton(snap,id){
      const unit=snap.elements.get(id);
      for(let box=unit;box&&!box.matches('main,body,[role="main"]');box=box.parentElement){
        if([...snap.elements.values()].some((other,i)=>other!==unit&&snap.roles[i]==='user'&&box.contains(other)))break;
        const buttons=[...box.querySelectorAll('button')].filter(b=>versionLabel.test(buttonName(b))&&visible(b)&&!b.disabled&&!b.closest('.markdown,pre,code,nav,aside'));
        if(buttons.length)return buttons.length===1?buttons[0]:null;
        if(box.matches('article,[data-testid^="conversation-turn-"]'))break;
      }
    }
    function previewRows(dialog){
      const shown=el=>!el.closest('[hidden],[aria-hidden="true"]')&&!!el.getClientRects().length;
      const readNodes=selector=>[...dialog.querySelectorAll(selector)].filter(el=>shown(el)&&!el.parentElement.closest(selector)&&!el.closest('button,header,footer'));
      let parts=readNodes(messageSelector);
      if(!parts.length)parts=readNodes('.user-message-bubble,.whitespace-pre-wrap,.markdown');
      const rows=parts.map(el=>{
        const role=el.getAttribute('data-message-author-role')||el.getAttribute('data-content-search-unit-key')?.split(':').at(-1)||
          (el.matches('.markdown')?'assistant':'user');
        return {role,text:el.innerText.trim()};
      });
      // Some version dialogs expose only styled message bubbles. Only
      // accept groups that alternate right-hand prompts and answer blocks.
      const header=dialog.querySelector('h1,h2,h3,[role="heading"]');
      const leaves=[...dialog.querySelectorAll('*')].filter(el=>shown(el)&&el!==header&&
        !el.closest('button,header,footer,svg,h1,h2,h3,[role="heading"],[role="button"]')&&
        [...el.childNodes].some(n=>n.nodeType===3&&n.nodeValue.trim())&&
        !/^(版本|Version)\s*\d+$/i.test(el.innerText.trim()));
      const bubbles=[];
      const isRight=el=>el.matches('.user-message-bubble,.self-end,.items-end,.justify-end,.ml-auto,.text-right,[class*="bg-token-message-surface"]')||
        getComputedStyle(el).textAlign==='right';
      for(const el of leaves){
        let role,box;
        for(let p=el;p&&p!==dialog;p=p.parentElement){
          if(p.matches('.markdown,[data-message-author-role=assistant]')){role='assistant';box=p;break;}
          if(isRight(p)||p.matches('[data-message-author-role=user]')){role='user';box=p;break;}
        }
        if(role&&box&&!bubbles.some(b=>b.box===box))bubbles.push({role,box});
      }
      const parsed=bubbles.map(({role,box})=>({role,text:box.innerText.trim()}));
      if(parsed.length&&parsed.length%2===0&&parsed.every((n,i)=>n.text&&n.role===(i%2?'assistant':'user'))&&
        leaves.every(l=>bubbles.some(b=>b.box.contains(l))))return parsed;
      if(leaves.length>=2){
        let common=leaves[0].parentElement;
        while(common&&common!==dialog&&!leaves.every(el=>common.contains(el)))common=common.parentElement;
        if(common&&common!==dialog){
          const cells=[];
          function split(box){
            const here=leaves.filter(el=>box.contains(el));
            if(!here.length)return;
            const side=here.map(el=>{
              for(let p=el;p&&p!==common;p=p.parentElement)if(isRight(p))return true;
              return false;
            });
            if(side.some(Boolean)&&!side.every(Boolean)){
              for(const child of box.children)split(child);
            }else cells.push(box);
          }
          split(common);
          const pairs=cells.map(box=>{
            const question=leaves.some(el=>{
              if(!box.contains(el))return false;
              for(let p=el;p&&p!==common;p=p.parentElement)if(isRight(p))return true;
              return false;
            });
            return {role:question?'user':'assistant',text:box.innerText.trim()};
          });
          if(leaves.every(l=>cells.some(c=>c.contains(l)))&&pairs.length&&pairs.length%2===0&&pairs.every((n,i)=>n.text&&n.role===(i%2?'assistant':'user'))&&
             cells.every(el=>!el.querySelector('button,input,textarea,img,video,iframe')))return pairs;
        }
      }
      if(!rows.length||rows.some((n,i)=>!n.text||n.role!==(i%2?'assistant':'user'))||rows.length%2)return [];
      return rows;
    }
    async function readVersions(req){
      const cid=conversationId;
      if(collecting||asking||walk||!cid||cid!==req.conversationId)return;
      collecting=true;stopRead=false;
      const groups=[];
      let report='',opened=null;
      const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const valid=()=>!closed&&!stopRead&&!document.hidden&&cid===getConversationId()&&cid===conversationId;
      const check=()=>{if(!valid())throw Error('读取已停止');};
      const modal=()=>[...document.querySelectorAll('dialog[open],[role="dialog"]')].find(el=>el.getClientRects().length);
      const find=(box,re)=>[...box.querySelectorAll('button')].find(b=>re.test(buttonName(b))&&b.getClientRects().length&&!b.closest('.markdown,pre,code'));
      const back=/^(返回当前版本|返回目前版本|Back to current version|Return to current version|Go back to current version)$/i;
      const next=/^(下一个版本|下一版本|下一個版本|Next version)$/i;
      const closeOwn=()=>{
        if(opened?.isConnected&&opened===modal())find(opened,back)?.click();
        opened=null;
      };
      try{
        check();
        if(modal()||document.querySelector('[data-testid="stop-button"]'))throw Error('请关闭对话框并等待回答完成');
        const initial=snapshot(cid,localIds);
        let snap=initial, mapping=JSON.parse(snap.data).mapping;
        for(const [id] of initial.elements){
          check();
          const entry=mapping[id];
          if(entry?.message.author.role!=='user')continue;
          const trigger=versionButton(snap,id);
          if(!trigger)continue;
          if(modal())throw Error('网页已打开其他窗口');
          trigger.click();
          const seenPaths=new Set();
          let previous='';
          pages:while(true){
            let result=null,stable='';
            for(let i=0;i<36;i++){
              await sleep(110);check();
              const d=modal();
              if(!d||!find(d,back))continue;
              if(opened&&opened!==d)throw Error('预览已改变');
              opened=d;
              const forward=find(d,next);
              if((forward?.disabled||forward?.getAttribute('aria-disabled')==='true')&&
                /(?:^|\n)\s*(当前版本|目前版本|Current version)\s*(?:\n|$)/i.test(d.innerText))break pages;
              const rows=previewRows(d);
              const key=JSON.stringify(rows);
              if(!rows.length||key===previous){stable='';continue;}
              if(stable===key){result=rows;break;}
              stable=key;
            }
            if(!result)throw Error(opened?'无法可靠区分版本中的提问和回答':'未找到可读取的版本预览');
            const key=JSON.stringify(result);
            if(seenPaths.has(key))break;
            seenPaths.add(key);previous=key;
            groups.push({id,parent:entry.parent,old:entry.message.content.parts[0],rows:result});
            const more=find(opened,next);
            if(!more||more.disabled||more.getAttribute('aria-disabled')==='true')break;
            more.click();
          }
          closeOwn();await sleep(260);check();
          snap=snapshot(cid,localIds);mapping=JSON.parse(snap.data).mapping;
        }
      }catch(e){report=/^[\u4e00-\u9fff]/.test(e.message)?e.message:'网页已变化，请重新读取';}
      finally{
        closeOwn();collecting=false;
        if(!closed&&cid===getConversationId()){
          port.postMessage({versionsRead:true,conversationId:cid,groups,report});
          schedule(250);
        }
      }
    }
    let asking,closed=false,lastToken=0;
    async function ask(req){
      const answer=(ask,reason)=>{if(!closed)port.postMessage({ask,reason,token:req.token,conversationId:req.conversationId});};
      const check=(value,reason='会话或消息已变化，请重新选择节点。')=>{if(!value)throw Error(reason);};
      const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
      const all=(box,sel)=>[...box.querySelectorAll(sel)].filter(visible);
      const label=b=>(b.getAttribute('aria-label')||b.title||b.innerText||'').trim();
      const value=el=>(el.value??el.innerText??'').replace(/\r\n/g,'\n').trim();
      const current=()=>{
        check(!closed&&!document.hidden&&location.origin==='https://chatgpt.com'&&
          req.conversationId===conversationId&&getConversationId()===conversationId&&!previousIds&&!walk);
        check(!document.querySelector('dialog[open],[role="dialog"][aria-modal="true"],[data-testid="stop-button"]'),
          '请关闭预览或等待当前回答完成。');
        const snap=snapshot(conversationId,localIds);
        check(snap.data);
        const data=JSON.parse(snap.data),node=data.mapping[req.id];
        check(node?.message.author.role==='assistant'&&node.message.content.parts[0]===req.text);
        return {data,snap};
      };
      const editorSelector='textarea,[contenteditable="true"]';
      const editBoxes=()=>all(document,editorSelector).filter(el=>el.id!=='prompt-textarea'&&
        !el.closest('nav,aside,.markdown,pre,code,[role="dialog"]'));
      const sendNames=/^(?:发送|傳送|Send|Send message|发送消息|发送提示|Send prompt)$/i;
      const submit=(field,editing)=>{
        for(let box=field.parentElement;box&&!box.matches('main,body,[role="main"]');box=box.parentElement){
          const buttons=all(box,'button');
          if(editing&&!buttons.some(b=>/^(取消|Cancel)$/i.test(label(b))))continue;
          const found=buttons.filter(b=>(sendNames.test(label(b))||b.dataset.testid==='send-button')&&!b.closest('.markdown,pre,code'));
          if(found.length>1)return;
          if(found.length===1)return found[0];
        }
      };
      if(asking||!Number.isSafeInteger(req.token)||req.token<=lastToken)return answer('blocked','已有发送请求，请勿重复提交。');
      lastToken=req.token;asking=true;
      try{
        check(typeof req.prompt==='string'&&req.prompt.trim()&&req.prompt.length<=12000);
        check(req.next===null,'仅允许在会话末尾追加消息。');
        current();
        const fieldsOnPage=all(document,editorSelector);
        const main=fieldsOnPage.filter(el=>el.id==='prompt-textarea'||el.matches('.ProseMirror')||
          /^(询问 ChatGPT|Ask ChatGPT|Ask anything|給 ChatGPT 傳送訊息)$/i.test(el.getAttribute('aria-label')||''));
        check(main.length===1,'未找到唯一的网页输入框（'+main.length+'/'+fieldsOnPage.length+'），请检查。');
        check(!value(main[0]),'网页有草稿，请先处理。');
        check(!main[0].closest('form')?.querySelector('[data-testid*="attachment"],[data-testid*="remove-file"],[data-file-name],[aria-label*="移除"],[aria-label*="Remove file"]'),'请先移除网页附件或引用。');
        let field=main[0];
        const before=editBoxes();
        check(!before.some(e=>submit(e,true)),'请先完成网页中的编辑。');
        const tail=(restore=false)=>{

          const {data,snap}=current();
          const pane=scrollContainer(snap.elements.get(req.id));
          check(data.current_node===req.id&&pane);
          // A multi-line draft grows the composer. Re-align the viewport
          // only after verifying the anchor and before rechecking it.
          if(restore&&pane.scrollHeight-pane.clientHeight-pane.scrollTop>=12&&pane.scrollTo){
            pane.scrollTo({top:pane.scrollHeight,behavior:'instant'});
            return true;
          }
          check(pane.scrollHeight-pane.clientHeight-pane.scrollTop<12,
            '请将 ChatGPT 滚动到底部，确认这是最后一条回答后再发送。');
        };
        // The user can start a branch while the page is scrolled up.
        // Do not fill if scrolling materializes a different, later turn.
        if(tail(true)){
          await pause(400);
          tail();
          check(!value(field)&&!editBoxes().some(e=>submit(e,true)),'网页出现草稿或编辑框，未发送。');
        }
        check(field.isConnected);
        field.focus();
        if(field.tagName==='TEXTAREA'){
          const setter=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;
          setter.call(field,req.prompt);
          field.dispatchEvent(new Event('input',{bubbles:true}));
        }else{
          check(field.isContentEditable&&document.activeElement===field,'输入框不可编辑。');
          const range=document.createRange();range.selectNodeContents(field);
          const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
          document.execCommand('insertText',false,req.prompt);
        }
        await pause(180);
        if(tail(true)){await pause(150);tail();}
        check(!field.closest('form')?.querySelector('[data-testid*="attachment"],[data-testid*="remove-file"],[data-file-name],[aria-label*="移除"],[aria-label*="Remove file"]'),'请先移除网页附件或引用。');
        const btn=submit(field,false);
        check(field.isConnected&&value(field)===req.prompt&&btn&&!btn.disabled&&btn.getAttribute('aria-disabled')!=='true',
          '无法确认网页输入或发送按钮，请检查网页草稿。');
        btn.click();
        answer('submitted');
      }catch(e){
        answer('blocked',/^[\u4e00-\u9fff]/.test(e.message)?e.message:'网页输入状态异常，请检查草稿。');
      }finally{asking=false;}
    }
    // Collapse only a verified, plain-text user bubble. The original DOM
    // remains readable to the adapter and is restored on disconnect.
    const folds=new Map();
    function clearFolds(){
      for(const release of [...folds.values()])release();
    }
    function compactTurn({id,full,question,conversationId:cid}){
      if(cid!==conversationId||cid!==getConversationId()||!full.startsWith('[Twigo v1 id=')||
         !question||!full.endsWith(question))return;
      const unit=targets?.get(id);
      if(!unit||!unit.isConnected)return;
      const el=[...unit.querySelectorAll('.whitespace-pre-wrap,.user-message-bubble'),unit].find(e=>
        e.innerText.trim()===full&&!e.querySelector('button,img,pre,code,textarea,[contenteditable=true]'));
      if(!el||folds.has(el))return;
      const button=document.createElement('button');
      button.type='button';
      button.style.cssText='display:block;text-align:start;white-space:pre-wrap;overflow-wrap:anywhere;color:inherit;cursor:pointer;max-width:100%;font:inherit;';
      const oldHeight=el.style.maxHeight,oldOverflow=el.style.overflow;
      function show(expanded){
        el.style.maxHeight=expanded?oldHeight:'0px';
        el.style.overflow=expanded?oldOverflow:'hidden';
        button.setAttribute('aria-expanded',String(expanded));
        button.textContent=expanded?'收起 Twigo 标识':question+'  ·  查看发送全文';
      }
      button.onclick=e=>{e.preventDefault();e.stopPropagation();show(button.getAttribute('aria-expanded')!=='true');};
      el.after(button);show(false);
      folds.set(el,()=>{el.style.maxHeight=oldHeight;el.style.overflow=oldOverflow;button.remove();folds.delete(el);});
    }
    port.onMessage.addListener(request => {
      if(request?.type==='twigo:visuals'){
        const el=targets?.get(request.id);
        if(!el?.isConnected||request.conversationId!==conversationId||getConversationId()!==conversationId)return;
        const images=[];
        try{
          const rich=richAnswer(el,images);
          if(JSON.stringify(rich||[])!==request.check)return;
          port.postMessage({visuals:images,id:request.id,conversationId,token:request.token});
        }catch{}
        return;
      }
      if(request?.type==='twigo:fold'){compactTurn(request);return;}
      if(request?.type==='twigo:history'){void readVersions(request);return;}
      if(collecting){
        if(request.type==='synapse:stop')stopRead=true;
        if(request.type==='twigo:ask')port.postMessage({ask:'blocked',conversationId,token:request.token,reason:'正在读取历史，请稍后再发送。'});
        return;
      }
      if(request?.type==='twigo:ask'){void ask(request);return;}
      if (!['synapse:scan','synapse:stop','synapse:locate','twigo:preview'].includes(request?.type)) return;
      checkRoute();
      clearTimeout(locating);
      endWalk(null);
      if (request.type === 'synapse:stop') return;
      if (request.type === 'synapse:scan') {
        if (conversationId === request.conversationId && !previousIds) startWalk(request);
        return;
      }
      const target = () => {
        const element = targets?.get(request.id);
        if (request.conversationId === getConversationId() && element?.isConnected && visible(element)) return element;
      };
      // A virtualized transcript may remount the target or shift its position.
      function position(retry) {
        const element = target();
        if (element) {
          element.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
        locating = setTimeout(() => {
          const current = target();
          if(request.type==='twigo:preview')return openFork(request,current);
          const box = current?.getBoundingClientRect();
          const located = !!box && box.top < innerHeight && box.bottom > 0 && box.top >= -2;
          if (!located && current && retry) return position(false);
          if (located && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
            current.animate([{ backgroundColor: '#49b79244' }, { backgroundColor: 'transparent' }], 1500);
          }
          port.postMessage({ located, id: request.id, conversationId: request.conversationId });
        }, 420);
      }
      if (request.cached && !target() && request.conversationId === conversationId && !previousIds) {
        startWalk(request, () => position(true));
      } else position(true);
    });

    function send(response) {
      if (!response.data) targets = null;
      const stamp = JSON.stringify(response);
      if (stamp === lastSent) return;
      lastSent = stamp;
      port.postMessage(response);
    }

    function checkRoute() {
      const next = getConversationId();
      if (next === conversationId) return;
      reading = undefined;
      previousIds = new Set([...(previousIds ?? lastReady?.ids ?? []), ...(candidate?.ids ?? [])]);
      previousStable ??= new Set(stableSeen);
      stableSeen.clear();
      candidate = null;
      endWalk(null);
      clearTimeout(locating);
      pendingWindow = null;
      pendingCount = 0;
      localIds.elements = new WeakMap();
      clearFolds();conversationId = next;
      send({ live: true, status: next ? 'loading' : 'no-conversation' });
      schedule();
    }

    function read() {
      checkRoute();
      if(collecting)return;
      if (!conversationId) {
        send({ live: true, status: 'no-conversation' });
        return;
      }
      for(const [el,release] of folds)if(!el.isConnected||!el.innerText.startsWith('[Twigo v1 id='))release();
      const current = snapshot(conversationId, localIds);
      // ChatGPT may mount a row of prompts before rendering their answers.
      // Do not treat the intermediate order as a branch change. Bound the
      // wait so legitimate consecutive user turns can still be displayed.
      if (current.incomplete && lastReady?.conversationId === conversationId && !previousIds) {
        const stamp = current.ids.join('|');
        pendingCount = stamp === pendingWindow ? pendingCount + 1 : 1;
        pendingWindow = stamp;
        if (pendingCount < 9) {
          schedule(280);
          return;
        }
      } else {
        pendingWindow = null;
        pendingCount = 0;
      }
      if (!current.data) {
        candidate = null;
        if (lastReady?.conversationId === conversationId && !previousIds) {
          send({ live: true, status: 'unmounted', conversationId });
        } else send({ live: true, status: 'loading', diagnostics: current.diagnostics });
        return;
      }
      if (previousIds) {
        // The address can already point to B while the page still renders A.
        // Accept a changed thread only after fresh message IDs appear and settle.
        const hasFreshId = current.ids.some(id => !previousIds.has(id));
        const returnedToLoadedBody = lastReady?.conversationId === conversationId
          && current.ids.length === lastReady.ids.length
          && current.ids.every((id, index) => id === lastReady.ids[index]);
        // A transition can mount B before A is removed. A single fresh
        // item must not carry the rest of A into B's accumulated history.
        const mixed = lastReady?.conversationId !== conversationId &&
          current.ids.some(id => previousStable.has(id));
        if (mixed || (!hasFreshId && !returnedToLoadedBody)) {
          candidate = null;
          send({ live: true, status: 'loading' });
          return;
        }
        if (candidate?.data !== current.data) {
          candidate = current;
          schedule(260);
          return;
        }
      }
      mountedRoles = current.roles;
      targets = current.elements;
      lastReady = { conversationId, ids: current.ids };
      for (const id of targets.keys()) if (!id.startsWith('local:')) stableSeen.add(id);
      previousIds = previousStable = candidate = null;
      send({ live: true, visibleOnly: true, data: current.data });
    }

    function schedule(delay = 120) {
      if (scan != null) return;
      scan = setTimeout(() => {
        scan = null;
        read();
      }, delay);
    }

    let cursorTimer;
    let reading;
    // Browser restoration and history traversal also fire scroll events.
    const gestures=['wheel','touchmove','pointerdown','keydown'];
    let lastGesture=-Infinity;
    function gesture(e){
      if(!e.isTrusted)return;
      if(e.type==='keydown'&&!['ArrowUp','ArrowDown','Home','End','PageUp','PageDown',' '].includes(e.key))return;
      lastGesture=Date.now();
    }
    for(const type of gestures)document.addEventListener?.(type,gesture,true);
    function scroll() {
      const userScroll=Date.now()-lastGesture<1200;
      clearTimeout(cursorTimer);
      cursorTimer = setTimeout(() => {
        if (walk || !targets || getConversationId() !== conversationId) return;
        const line = innerHeight * 0.34;
        let best, score = Infinity;
        for (const [id, element] of targets) {
          if (!element.isConnected || !visible(element)) continue;
          const {top,bottom} = element.getBoundingClientRect();
          if (bottom <= 0 || top >= innerHeight) continue;
          const d = Math.max(0,top-line,line-bottom);
          if (d < score) { best = id; score = d; }
        }
        if (best && (best !== reading || userScroll)) {
          reading = best;
          port.postMessage({ reading, conversationId, userScroll });
        }
      }, 130);
    }
    document.addEventListener?.('scroll',scroll,true);
    function imageReady(event){
      if(event.target?.tagName==='IMG'&&event.target.closest(messageSelector))schedule();
    }
    document.addEventListener?.('load',imageReady,true);
    const observer = new MutationObserver(records => {
      checkRoute();
      const hasMain = document.querySelector(mainSelector);
      if (records.some(({ target, addedNodes }) => {
        const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
        return !hasMain || element?.closest(mainSelector) || [...addedNodes].some(node =>
          node.nodeType === Node.ELEMENT_NODE && (node.matches(mainSelector) || node.querySelector(mainSelector)));
      })) schedule();
    });
    observer.observe(document.body, {
      childList: true, characterData: true, subtree: true, attributes: true,
      attributeFilter: ['href','src','srcset','data-url','data-href','aria-label','title','data-parent-message-id', 'data-message-id', 'data-turn-key', 'data-turn-id', 'data-chatgpt-search-message-ids', 'hidden', 'aria-hidden', 'data-message-author-role', 'data-content-search-unit-key']
    });
    let ticks = 0;
    const timer = setInterval(() => {
      checkRoute();
      // Some layouts reveal an already mounted conversation through CSS alone.
      if (++ticks % 8 === 0 && conversationId && (!lastReady || previousIds)) schedule();
    }, 120);
    port.onDisconnect.addListener(() => {
      closed=true;
      endWalk(null);
      for(const type of gestures)document.removeEventListener?.(type,gesture,true);
      document.removeEventListener?.('scroll',scroll,true);
      clearTimeout(cursorTimer);
      document.removeEventListener?.('load',imageReady,true);
      observer.disconnect();clearFolds();
      clearInterval(timer);
      clearTimeout(scan);
      clearTimeout(locating);
      targets = candidate = lastSent = null;
    });
    read();
  });
})();
