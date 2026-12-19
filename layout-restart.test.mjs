import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

test('disk localStorage survives a fresh Node process with a partial thread and changed IDs',
  {skip:!process.allowedNodeEnvironmentFlags.has('--localstorage-file')},()=>{
  const dir=mkdtempSync(join(tmpdir(),'twigo-restart-'));
  const script=`
    import {layoutMemory} from './extension/layout.mjs';
    import {threadGraph} from './extension/thread.mjs';
    import assert from 'node:assert/strict';
    const writing=process.argv[1]==='save';
    const suffix=writing?'a':'b';
    const memory=layoutMemory('test',()=>localStorage,()=>assert.fail('storage unavailable'));
    const turns=['root','answer','question','reply','[Twigo v1 id=2222222222222222 parent=t0000000000000000] 问题：test','response'];
    const nodes=turns.map((text,i)=>({id:i+suffix,parent:i?(i-1)+suffix:null,role:i%2?'assistant':'user',text}));
    if(!writing)nodes.splice(0,2);
    const result=memory.bind(threadGraph({nodes,active:'5'+suffix}),false);
    const camera={x:2,y:22,z:0.75};
    if(writing){
      assert.ok(memory.write({camera,manual:[['2a',{x:55,y:75}],['5a',{x:100,y:200}]],layouts:[]},false,'tree'));
    }else{
      assert.deepEqual(memory.saved.camera,camera);
      assert.deepEqual(new Map(result.manual),new Map([['2b',{x:55,y:75}],['5b',{x:100,y:200}]]));
    }
  `;
  try{
    for(const stage of ['save','restore']){
      const result=spawnSync(process.execPath,['--experimental-webstorage','--localstorage-file='+join(dir,'store'),'--input-type=module','-e',script,stage],
        {cwd:fileURLToPath(new URL('.',import.meta.url)),encoding:'utf8'});
      assert.equal(result.status,0,result.stderr);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

import {layoutMemory} from './extension/layout.mjs';
test('layout backup restores matching geometry only, failed imports preserve disk and memory',()=>{
  let disk,denied=false;
  const open=(id='secret-conversation')=>layoutMemory(id,()=>({
    getItem:()=>disk,setItem:(_,v)=>{if(denied)throw Error('quota');disk=v;}
  }),assert.fail);
  const tree={order:[{role:'user',id:'private-id',text:'private-text'}]};
  const a=open();
  a.bind(tree,false);
  a.write({manual:[['private-id',{x:10,y:-30}]],layouts:[],camera:{x:20,y:30,z:1}},false,'tree');
  const text=a.backup();
  assert.doesNotMatch(text,/private|secret/);
  disk=undefined;
  assert.throws(()=>open('other').importBackup(text),/conversation/);
  const b=open();
  b.importBackup(text);
  assert.deepEqual(b.bind(tree,false).manual,[['private-id',{x:10,y:-30}]]);
  const original=disk;
  for(const mutate of [l=>l.camera.z='1',l=>l.axes[0].manual[0][1]=1e10,
    l=>l.axes[0].manual.push(l.axes[0].manual[0]),l=>l.aliases.push(['raw','data'])]){
    const bad=JSON.parse(text); mutate(bad.layout);
    assert.throws(()=>b.importBackup(JSON.stringify(bad)));
    assert.equal(disk,original);
  }
  denied=true;
  assert.throws(()=>b.importBackup(text.replace('-30','-50')),/quota/);
  assert.deepEqual(JSON.parse(b.backup()),JSON.parse(text));
  assert.equal(disk,original);
});
