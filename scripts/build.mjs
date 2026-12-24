import {readFile,writeFile,mkdir,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {zip} from '../extension/files.mjs';

const pkg=JSON.parse(await readFile('package.json','utf8'));
const manifest=JSON.parse(await readFile('extension/manifest.json','utf8'));
assert.equal(manifest.name,'Twigo');
assert.equal(manifest.manifest_version,3);
assert.equal(manifest.version_name,pkg.version);
assert.equal(manifest.version,pkg.version.replace('-beta.','.'));
assert.deepEqual(manifest.permissions.slice().sort(),['activeTab','scripting','sidePanel']);
for(const key of ['host_permissions','content_scripts','optional_permissions','optional_host_permissions','externally_connectable'])
  assert.ok(!(key in manifest),key);
assert.match(manifest.content_security_policy.extension_pages,/connect-src 'none'/);
const names=('background.js board.mjs branch.mjs chatgpt-page.js demo.mjs desk.mjs export.mjs files.mjs graph.mjs history.mjs icon128.png icon16.png icon32.png icon48.png language.mjs layout.mjs manifest.json model.mjs panel.css panel.html panel.mjs reader.mjs thread.mjs tree.mjs workspace-ui.mjs workspace.mjs').split(' ');
for(const path of [manifest.background.service_worker,manifest.side_panel.default_path,...Object.values(manifest.icons),...Object.values(manifest.action.default_icon)])assert.ok(names.includes(path),path);
const files=[];
for(const name of [...names,'LICENSE','PRIVACY.md']){
  const path=names.includes(name)?'extension/'+name:name;
  assert.ok((await lstat(path)).isFile(),path);
  const data=await readFile(path);
  if(name.endsWith('.mjs'))for(const [,ref] of data.toString().matchAll(/from\s*['"]\.\/([^'"]+)['"]/g))assert.ok(names.includes(ref),ref);
  if(name.endsWith('.html'))for(const [,ref] of data.toString().matchAll(/(?:src|href)="([^"]+)"/g))assert.ok(names.includes(ref),ref);
  files.push(['Twigo/'+name,data]);
}
const bytes=Buffer.from(await zip(files).arrayBuffer());
const filename='Twigo-Edge-'+pkg.version+'.zip';
const checksum=createHash('sha256').update(bytes).digest('hex')+'  '+filename+'\n';
await mkdir('dist',{recursive:true});
await writeFile('dist/'+filename,bytes);
await writeFile('dist/'+filename+'.sha256',checksum);
console.log(checksum.trim());
