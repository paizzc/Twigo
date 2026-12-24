import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('./extension/chatgpt-page.js', import.meta.url), 'utf8');

function unit(role, innerText, id = null) {
  return {
    nodeType: 1, innerText, isConnected: true, parentElement: { closest: () => null },
    closest: () => null, checkVisibility: () => true, matches: () => false,
    getAttribute: name => ({ 'data-message-author-role': role, 'data-message-id': id })[name],
    querySelector: () => null, querySelectorAll: () => [],
    scrollIntoView() { this.scrolled = true; },
    getBoundingClientRect: () => ({ top: 50, bottom: 170 })
  };
}

function start(units, pane, fixture={}) {
  let request, connect, disconnect, mutate;
  const location = { pathname: '/c/a', origin:'https://chatgpt.com' };
  const messages = [];
  const jobs = new Set();
  vm.runInNewContext(source, {
    chrome: { runtime: { id: 'test', onConnect: { addListener(fn) { connect = fn; } } } },
    ...fixture.globals,location, document: { scrollingElement: pane, title: 'Example', querySelector: () => null,...fixture.document, body: {
      querySelectorAll: selector => selector.includes('data-message-author-role') ? units : []
    } },
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_POSITION_FOLLOWING:4 },
    MutationObserver: class { constructor(fn) { mutate = fn; } observe() {} disconnect() {} },
    setInterval() {}, clearInterval() {},
    setTimeout(fn) { jobs.add(fn); return fn; }, clearTimeout(fn) { jobs.delete(fn); },
    innerHeight: 800, matchMedia: () => ({ matches: true })
  });
  connect({
    name: 'synapse:chatgpt', sender: { id: 'test' }, postMessage: msg => messages.push(msg),
    onMessage: { addListener(fn) { request = fn; } },
    onDisconnect: { addListener(fn) { disconnect = fn; } }
  });
  return {
    messages, location, disconnect, request,
    update(...next) {
      units.splice(0, units.length, ...next);
      mutate([{ target: { nodeType: 1 }, addedNodes: [] }]);
      this.tick();
    },
    locate() { request({ type: 'synapse:locate', conversationId: 'a', id: 'answer' }); },
    tick() { for (const job of [...jobs]) { jobs.delete(job); job(); } }
  };
}

test('keeps repeated prompts and answer content without thinking, hidden blocks or controls', () => {
  const answer = unit('assistant', '思考了 2 分钟\n复制示例\n复制', 'answer');
  const first = unit('assistant', '复制示例\n复制');
  const control = { ...unit('assistant', '复制'), matches: () => true };
  first.querySelector = () => control;
  first.childNodes = [{ nodeType: 3, nodeValue: '复制示例' }, control];
  const hidden = { ...unit('assistant', 'old'), checkVisibility: () => false };
  answer.querySelectorAll = sel => sel === '.markdown' ? [first, hidden, unit('assistant', '第二段')] : [];
  const { messages } = start([unit('user', '继续'), answer, unit('user', '继续')]);
  const { mapping, current_node } = JSON.parse(messages[0].data);
  assert.equal(Object.keys(mapping).length, 3);
  assert.equal(mapping[current_node].parent, 'answer');
  assert.equal(mapping.answer.message.content.parts[0], '复制示例\n\n第二段');
});

test('confirms location only after scrolling and checking the viewport', () => {
  const element = unit('assistant', 'ok', 'answer');
  const panel = start([element]);
  panel.locate();
  assert.ok(element.scrolled);
  assert.equal(panel.messages.length, 1);
  panel.tick();
  assert.equal(panel.messages.at(-1).located, true);
  panel.locate();
  element.isConnected = false;
  panel.tick();
  assert.equal(panel.messages.at(-1).located, false);
});

test('a route change clears the graph and blocks a stale click before the next scan', () => {
  const element = unit('assistant', 'ok', 'answer');
  const panel = start([element]);
  panel.location.pathname = '/c/b';
  panel.locate();
  panel.tick();
  assert.equal(panel.messages[1].status, 'loading');
  assert.equal(panel.messages.at(-1).located, false);
  assert.ok(!element.scrolled);
});

test('disconnect cancels pending location feedback', () => {
  const panel = start([unit('assistant', 'ok', 'answer')]);
  panel.locate();
  panel.disconnect();
  panel.tick();
  assert.equal(panel.messages.length, 1);
});

test('temporary blank transcript signals unmount instead of clearing the same thread', () => {
  const node = unit('user', '继续');
  const panel = start([node]);
  const id = () => JSON.parse(panel.messages.at(-1).data).current_node;
  const initial = id();
  panel.update();
  assert.equal(panel.messages.at(-1).status, 'unmounted');
  panel.update(node);
  assert.equal(id(), initial);
  panel.update(unit('user', '继续'));
  assert.notEqual(id(), initial);
});

test('stable IDs survive remounts and a delayed route change waits for fresh content', () => {
  const node = unit('user', '测试', 'q');
  const panel = start([node]);
  panel.update(unit('user', '测试', 'q'));
  assert.equal(panel.messages.length, 1);
  panel.location.pathname = '/c/b';
  panel.update(node);
  assert.equal(panel.messages.at(-1).status, 'loading');
  panel.update(unit('assistant', '新回复', 'b1'));
  panel.tick();
  const data = JSON.parse(panel.messages.at(-1).data);
  assert.equal(data.id, 'b');
  assert.deepEqual(Object.keys(data.mapping), ['b1']);
});

test('a mixed window cannot seed the new cache with an earlier unmounted message', () => {
  const early = unit('user', '旧消息', 'old1');
  const late = unit('assistant', '旧回复', 'old2');
  const fresh = unit('user', '新消息', 'new');
  const panel = start([early, late]);
  panel.update(late);
  panel.location.pathname = '/c/b';
  panel.update(early, fresh);
  panel.tick();
  assert.equal(panel.messages.at(-1).status, 'loading');
  panel.update(fresh);
  panel.tick();
  assert.deepEqual(Object.keys(JSON.parse(panel.messages.at(-1).data).mapping), ['new']);
});

function scrolling() {
  const units = [];
  const visited = new Set();
  const pane = {
    scrollTop: 400, scrollHeight: 500, clientHeight: 100, isConnected: true,
    scrollTo({ top }) {
      this.scrollTop = Math.min(400, Math.max(0, top));
      const page = Math.round(this.scrollTop / 100);
      visited.add(page);
      const message = unit('assistant', 'test', 'id-' + page);
      message.scrollIntoView = () => {};
      units.splice(0, units.length, message);
    },
    scrollBy({ top }) { this.scrollTo({ top: this.scrollTop + top }); }
  };
  pane.scrollTo({ top: 400 });
  const panel = start(units, pane);
  const run = (type, args) => panel.request({ type: 'synapse:' + type, conversationId: 'a', ...args });
  const advance = (count = 80) => { for (let i = 0; i < count; i++) panel.tick(); };
  return { pane, visited, panel, run, advance };
}

test('scan reaches both ends and returns to the initial bottom', () => {
  const { pane, visited, panel, run, advance } = scrolling();
  run('scan');
  advance();
  assert.equal(visited.size, 5);
  assert.equal(pane.scrollTop, 400);
  assert.equal(panel.messages.at(-1).operation, 'scanned');
});

test('cancel and disconnect stop all further movement', () => {
  for (const action of ['stop','disconnect','route']) {
    const { pane, panel, run, advance } = scrolling();
    run('scan');
    advance(2);
    const top = pane.scrollTop;
    if (action === 'stop') run('stop');
    if (action === 'disconnect') panel.disconnect();
    if (action === 'route') panel.location.pathname = '/c/new';
    advance();
    assert.equal(pane.scrollTop, top);
    assert.ok(!panel.messages.some(m => m.operation === 'scanned'));
  }
});

test('cached lookup checks exact ID and restores position on miss', () => {
  for (const id of ['id-1','unknown']) {
    const { pane, panel, run, advance } = scrolling();
    run('locate', { cached: true, direction: -1, id });
    advance();
    if (id === 'id-1') {
      assert.equal(panel.messages.at(-1).located, true);
      assert.equal(panel.messages.at(-1).id, id);
      assert.equal(Math.round(pane.scrollTop / 100), 1);
    } else {
      assert.equal(panel.messages.at(-1).operation, 'missing');
      assert.equal(pane.scrollTop, 400);
    }
  }
});

test('a labelled version control is only a hint and never clicked', () => {
  const answer = unit('assistant', 'body', 'a');
  let clicks = 0;
  const control = { ...unit('assistant', ''), getAttribute: () => '查看版本', click: () => clicks++ };
  const turn = { querySelectorAll: () => [control] };
  answer.closest = selector => selector.startsWith('article') ? turn : null;
  const { messages } = start([unit('user', 'q', 'q'), answer]);
  const entry = JSON.parse(messages.at(-1).data).mapping.a;
  assert.equal(entry.versionControl, true);
  assert.equal(entry.explicitParent, undefined);
  assert.equal(clicks, 0);
});

test('new lookup replaces an in-progress scan', () => {
  const { panel, run, advance } = scrolling();
  run('scan');
  advance(2);
  run('locate', { cached: true, direction: -1, id: 'id-0' });
  advance();
  assert.equal(panel.messages.at(-1).located, true);
  assert.ok(!panel.messages.some(m => m.operation === 'scanned'));
});

test('transient prompt-only render does not replace the good window', () => {
  const q = unit('user', 'first', 'q1');
  const a = unit('assistant', 'reply', 'a1');
  const b = unit('user', 'next', 'q2');
  const panel = start([q,a]);
  panel.update(q,b);
  panel.tick();
  assert.equal(panel.messages.length, 1);
  panel.update(q,a,b);
  assert.deepEqual(Object.keys(JSON.parse(panel.messages.at(-1).data).mapping), ['q1','a1','q2']);
});

test('reads a numeric version counter for a prompt or response, ignores generic toolbar arrows',()=>{
  for (const role of ['user','assistant']) {
    const message = unit(role,'hello','id');
    const button = unit('assistant','');
    button.getAttribute = ()=>'下一版本';
    button.parentElement.innerText = '2 / 3';
    const turn = {querySelectorAll:()=>[button]};
    message.closest = s=>s.startsWith('article')?turn:null;
    const entry = () => JSON.parse(start([message]).messages[0].data).mapping.id;
    assert.deepEqual(entry().version,{index:2,total:3});
    button.getAttribute=()=> 'Next';
    assert.equal(entry().versionControl,false);
    button.getAttribute=()=> 'Previous version';
    button.parentElement.innerText='9/3';
    assert.equal(entry().version,undefined);
  }
});

test('captures headings and code as structured elements without toolbar content',()=>{
  const answer=unit('assistant','Answer','answer');
  const root=unit('assistant','Title\nprint(1)');
  root.tagName='DIV';
  const tag=(tagName,text)=>({...unit('assistant',text),tagName,childNodes:[{nodeType:3,nodeValue:text}]});
  root.childNodes=[tag('H2','Title'),tag('PRE','print(1)'),tag('BUTTON','copy')];
  answer.querySelectorAll=sel=>sel==='.markdown'?[root]:[];
  const {messages}=start([answer]);
  const {rich}=JSON.parse(messages[0].data).mapping.answer;
  assert.deepEqual(rich.map(v=>v.tag),['h2','pre']);
  assert.deepEqual(rich[1].children[0].children,['print(1)']);
});

test('retains semantic markup when the page does not use a markdown wrapper',()=>{
  const answer=unit('assistant','Title','answer');
  answer.tagName='DIV';
  answer.childNodes=[{...unit('assistant','Title'),tagName:'H2',childNodes:[{nodeType:3,nodeValue:'Title'}]}];
  const {messages}=start([answer]);
  assert.equal(JSON.parse(messages[0].data).mapping.answer.rich[0].tag,'h2');
});

function forkFixture(labels=['查看版本'],role='user'){
  let count=0;
  const el=unit(role,'response','answer');
  const buttons=labels.map(label=>({...unit(role,''),getAttribute:k=>k==='aria-label'?label:k==='aria-expanded'&&count?'true':null,
    hasAttribute:()=>false,click(){count++;}}));
  el.querySelectorAll=q=>q==='button[aria-label],button[title]'?buttons:[];
  el.matches=q=>q.startsWith('article');
  const h=start([el]);
  const run=()=>{h.request({type:'twigo:preview',conversationId:'a',id:'answer',role,text:'response'});h.tick();h.tick();return h.messages.at(-1).fork;};
  return {el,h,run,count:()=>count};
}
test('only the read-only preview is allowed',()=>{
  for(const label of ['查看版本','View versions']){
    const f=forkFixture([label,'Delete','Branch in new chat']);
    assert.equal(f.run(),'preview');assert.equal(f.count(),1);
  }
  const f=forkFixture(['编辑消息','发送','更多操作'],'user');
  assert.equal(f.run(),'missing');assert.equal(f.count(),0);
});
test('preview rejects ambiguous controls, changed messages, and stale routes',()=>{
  const a=forkFixture(['查看版本','查看版本']);assert.equal(a.run(),'missing');assert.equal(a.count(),0);
  const b=forkFixture();b.el.innerText='changed';assert.equal(b.run(),'stale');assert.equal(b.count(),0);
  const c=forkFixture();c.h.location.pathname='/c/other';c.run();assert.equal(c.count(),0);
});

function sendFixture(editing=false){
  const assistant=unit('assistant','root','a');
  assistant.compareDocumentPosition=()=>4;
  const question=unit('user','old','q');
  const units=editing?[assistant,question]:[assistant];
  const clicks=[];
  let editorOpen=false,dialog=false;
  const control=(text,fn)=>({...unit('',text),dataset:{},click:fn});
  const edit=control('编辑消息',()=>{editorOpen=true;});
  question.querySelectorAll=q=>q==='button'?[edit]:[];
  class Area {
    set value(next){this.innerText=next;}
    get value(){return this.innerText;}
  }
  function field(text,isEdit){
    const send=control('发送',()=>clicks.push(isEdit?'edit':'main'));
    const cancel=control('取消',()=>{});
    return Object.assign(new Area(),unit('',text),{tagName:'TEXTAREA',id:isEdit?'edit':'prompt-textarea',
      focus(){},dispatchEvent(){},parentElement:{matches:()=>false,querySelectorAll:()=>isEdit?[cancel,send]:[send]}});
  }
  const main=field('',false),editor=field('old',true);
  const pane={scrollTop:0,scrollHeight:400,clientHeight:400};
  const h=start(units,pane,{document:{
    querySelectorAll:q=>q.startsWith('textarea')?(editorOpen?[main,editor]:[main]):[],
    querySelector:q=>q.startsWith('dialog')&&dialog?{}:null
  },globals:{HTMLTextAreaElement:Area,Event:class{}}});
  const send=(opt={})=>h.request({type:'twigo:ask',token:1,id:'a',text:'root',next:editing?'q':null,
    old:editing?'old':null,prompt:'fresh',conversationId:'a',...opt});
  const flush=async()=>{for(let i=0;i<4;i++){h.tick();await Promise.resolve();}};
  return {h,main,editor,send,flush,clicks,pane,preview(){dialog=true;}};
}
test('real send handler blocks old edit jobs and rejects replay',async()=>{
  const old=sendFixture(true);old.send();await old.flush();
  assert.equal(old.h.messages.at(-1).ask,'blocked');assert.deepEqual(old.clicks,[]);
  assert.equal(old.editor.value,'old');
  for(const edit of [false]){
    const f=sendFixture(edit);
    f.send();await f.flush();
    assert.equal(f.h.messages.at(-1).ask,'submitted',f.h.messages.at(-1).reason);
    assert.deepEqual(f.clicks,[edit?'edit':'main']);
    assert.equal(f.main.value,edit?'':'fresh');assert.equal(f.editor.value,edit?'fresh':'old');
    f.send();await f.flush();assert.equal(f.clicks.length,1);
  }
});
test('a native draft, ambiguous tail or preview cannot be overwritten',async()=>{
  for(const condition of ['draft','preview','scroll']){
    const f=sendFixture();
    if(condition==='draft')f.main.value='mine';
    if(condition==='preview')f.preview();
    if(condition==='scroll')f.pane.scrollHeight=800;
    f.send();await f.flush();assert.equal(f.h.messages.at(-1).ask,'blocked');
    assert.equal(f.main.value,condition==='draft'?'mine':'');assert.deepEqual(f.clicks,[]);
  }
});
test('a route change or disconnect between fill and submit suppresses the send',async()=>{
  for(const change of ['route','disconnect','text']){
    const f=sendFixture();f.send();
    if(change==='route')f.h.location.pathname='/c/b';
    if(change==='disconnect')f.h.disconnect();
    if(change==='text')f.main.value='user modified';
    await f.flush();assert.deepEqual(f.clicks,[]);
  }
});
test('incorrect parent or stale next question cannot submit to the tail',async()=>{
  for(const override of [{old:'different'},{id:'x'},{next:null}]){
    const f=sendFixture(true);f.send(override);await f.flush();
    assert.equal(f.h.messages.at(-1).ask,'blocked');assert.deepEqual(f.clicks,[]);
  }
});

test('composer grows after fill: align and recheck the same physical tail',async()=>{
  for(const changed of [true,false]){
    const f=sendFixture();
    f.pane.scrollTo=()=>{
      f.pane.scrollTop=90;
      if(changed)f.h.location.pathname='/c/other';
    };
    f.send();f.pane.scrollHeight=490;await f.flush();
    assert.equal(f.pane.scrollTop,90);
    assert.deepEqual(f.clicks,changed?[]:['main']);
  }
});
test('scroll before append: do not fill a new draft or send after a different tail loads',async()=>{
  for(const change of ['draft','tail','none']){
    const f=sendFixture();f.pane.scrollHeight=650;
    f.pane.scrollTo=()=>{
      f.pane.scrollTop=250;
      if(change==='draft')f.main.value='mine';
      if(change==='tail')f.h.update(unit('assistant','root','a'),unit('user','later','u'),unit('assistant','later reply','b'));
    };
    f.send();await f.flush();
    assert.equal(f.main.value,change==='draft'?'mine':change==='tail'?'':'fresh');
    assert.deepEqual(f.clicks,change==='none'?['main']:[]);
  }
});

test('capture a chart only for the requested mounted turn and preserve button citations',()=>{
  const answer=unit('assistant','Answer','answer');
  const root={...unit('assistant','Answer'),tagName:'DIV'};
  const canvas={...unit('assistant',''),tagName:'CANVAS',width:240,height:120};
  const button={...unit('assistant','Source'),tagName:'BUTTON',getAttribute:k=>k==='data-url'?'https://example.org/paper':null};
  root.childNodes=[canvas,button];
  answer.querySelectorAll=sel=>sel==='.markdown'?[root]:[];
  let draws=0;
  const {messages,request,location}=start([answer],null,{document:{createElement:()=>({
    getContext:()=>({drawImage(){draws++;}}),toDataURL:()=>'data:image/png;base64,AAAA'
  })}});
  const rich=JSON.parse(messages[0].data).mapping.answer.rich;
  assert.equal(rich[0].tag,'visual');assert.equal(rich[1].href,'https://example.org/paper');
  assert.equal(draws,0);
  const req={type:'twigo:visuals',id:'answer',conversationId:'a',token:'reader',check:JSON.stringify(rich)};
  request(req);
  assert.equal(messages.at(-1).visuals[0].src,'data:image/png;base64,AAAA');
  const count=messages.length;
  location.pathname='/c/b';request(req);
  assert.equal(draws,1);assert.equal(messages.length,count);
  location.pathname='/c/a';request({...req,check:'[]'});
  assert.equal(messages.length,count);
});

test('a blocked canvas retains the external image link without HTML or inline data',()=>{
  const answer=unit('assistant','Graph','answer');
  answer.tagName='DIV';answer.childNodes=[{...unit('assistant',''),tagName:'IMG',src:'https://example.org/plot.png',width:300,height:90}];
  const {messages,request}=start([answer]);
  const rich=JSON.parse(messages[0].data).mapping.answer.rich;
  assert.equal(rich[0].href,'https://example.org/plot.png');
  request({type:'twigo:visuals',id:'answer',conversationId:'a',check:JSON.stringify(rich)});
  assert.equal(messages.at(-1).visuals.length,0);
});

test('SVG outside the markdown wrapper is captured as an isolated image in page order',()=>{
  const answer=unit('assistant','Plot','answer');
  const root={...unit('assistant','Plot'),tagName:'DIV',childNodes:[{nodeType:3,nodeValue:'Plot'}],compareDocumentPosition:()=>4};
  const svg={...unit('assistant',''),tagName:'svg',matches:s=>s.startsWith('img,svg,canvas,'),compareDocumentPosition:()=>2,
    cloneNode:()=>({localName:'svg',attributes:[],style:{setProperty(){}},querySelectorAll:()=>[]})};
  answer.querySelectorAll=s=>s==='.markdown'?[root]:s.startsWith('img,svg,canvas,')?[svg]:[];
  const {messages,request}=start([answer],null,{globals:{
    getComputedStyle:()=>({getPropertyValue:()=>''}),XMLSerializer:class{serializeToString(){return '<svg/>';}}
  }});
  const rich=JSON.parse(messages[0].data).mapping.answer.rich;
  assert.equal(rich[1].tag,'visual');
  request({type:'twigo:visuals',id:'answer',conversationId:'a',check:JSON.stringify(rich)});
  assert.match(messages.at(-1).visuals[0].src,/^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
});
