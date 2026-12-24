// Run against a disposable browser profile and synthetic markup. No account needed.
import {chromium} from 'playwright';
import {cp,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'twigo-smoke-')),ext=join(dir,'extension');
await cp('extension',ext,{recursive:true});
const manifest=JSON.parse(await readFile(join(ext,'manifest.json')));
manifest.content_scripts=[{matches:['http://127.0.0.1/*'],js:['chatgpt-page.js']}];
await writeFile(join(ext,'manifest.json'),JSON.stringify(manifest));
const context=await chromium.launchPersistentContext(join(dir,'profile'),{
  channel:'chromium',headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext]
});
try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
  const page=context.pages()[0]||await context.newPage();
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:`
    <main><div data-message-author-role="user" data-message-id="q">Plot</div>
    <div data-message-author-role="assistant" data-message-id="a">
    <div class="markdown"><p>Diagram <button data-url="https://example.org/paper" title="Paper">Study</button></p>
    <svg width="240" height="80" viewBox="0 0 240 80"><rect width="240" height="80" fill="#008060"/><text y="40">SVG</text></svg>
    <canvas width="160" height="80"></canvas><button><img alt="Image" width="120" height="60"></button></div>
    <figure style="width:320px;height:100px;background:#008060;margin:0">
      <div style="display:flex;justify-content:center">One → Two</div>
      <svg width="80" height="40"><path d="M5 5 L50 5" stroke="white"/></svg>
    </figure>
    <div class="markdown"><pre><code class="language-python">import math
# Test
x = 12</code></pre></div>
    <a href="https://example.org/notes">Notes</a></div></main>`}));
  await page.goto('http://127.0.0.1/c/synthetic');
  await page.evaluate(async()=>{
    const c=document.querySelector('canvas'),ctx=c.getContext('2d');
    ctx.fillStyle='#008060';ctx.fillRect(0,0,c.width,c.height);
    const img=document.querySelector('img');img.src=c.toDataURL();await img.decode();
  });
  const panel=await context.newPage();
  panel.on('pageerror',err=>console.error(err.message));
  panel.setDefaultTimeout(8000);
  await panel.goto(new URL('panel.html',worker.url()).href);
  await panel.evaluate(async()=>{
    const self=await chrome.tabs.getCurrent();
    const [source]= (await chrome.tabs.query({})).filter(tab=>tab.id!==self.id);
    if(!source)throw Error('Missing fixture tab');
    chrome.tabs.query=async()=>[source];
  });
  await panel.click('#startLive');
  await panel.click('[data-node-id="a"]');
  await panel.click('#read');
  async function verify(){
    await panel.locator('#detail img').nth(3).waitFor();
    assert.equal(await panel.locator('.snippet .keyword').first().textContent(),'import');
    assert.equal(await panel.locator('.snippet .comment').textContent(),'# Test');
    assert.equal(await panel.locator('.snippet code').textContent(),'import math\n# Test\nx = 12');
    const colors=await panel.locator('#detail img').evaluateAll(imgs=>imgs.filter(img=>img.src.indexOf('foreignObject')<0).map(img=>{
      const ctx=document.createElement('canvas').getContext('2d');
      ctx.drawImage(img,0,0);return [...ctx.getImageData(10,10,1,1).data];
    }));
    console.log('Decoded pixels',colors);
    assert.deepEqual(colors,Array(3).fill([0,128,96,255]));
    assert.deepEqual(await panel.locator('.sources a').evaluateAll(links=>links.map(a=>a.href)),
      ['https://example.org/paper','https://example.org/notes']);
  }
  await verify();
  const png=await panel.locator('#detail img[alt*="One"]').screenshot();
  const pixel=await page.evaluate(async encoded=>{
    const img=new Image();img.src='data:image/png;base64,'+encoded;await img.decode();
    const ctx=document.createElement('canvas').getContext('2d');ctx.drawImage(img,0,0);
    return [...ctx.getImageData(15,50,1,1).data];
  },png.toString('base64'));
  console.log('Diagram pixel',pixel);
  assert.deepEqual(pixel,[0,128,96,255]);
  await page.evaluate(()=>document.querySelector('button[data-url]').dataset.url='https://example.org/updated');
  await panel.locator('.sources a[href="https://example.org/updated"]').waitFor();
  console.log('Live source update passed');
}finally{
  await context.close();await rm(dir,{force:true,recursive:true});
}
