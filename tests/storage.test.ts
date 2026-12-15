import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProjectStore, hash, safePath, inside } from '../server/storage.ts';
import { projectSchema } from '../src/shared/project.ts';

const manifest={schemaVersion:1,id:'fixture',name:'Fixture',canvas:{width:1600,height:900},hosts:[{id:'root',name:'Root',active:true,script:'main.lua',children:[]}],templates:[],seed:1};
async function fixture(t:TestContext) {
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'miliastra-test-'));
  t.after(async()=>{assert(inside(os.tmpdir(),base));await fs.rm(base,{recursive:true,force:true});});
  const source=path.join(base,'original');await fs.mkdir(source);await fs.writeFile(path.join(source,'project.json'),JSON.stringify(manifest));await fs.writeFile(path.join(source,'main.lua'),'local original = true\n');
  const store=new ProjectStore(path.join(base,'workspace'));await store.init();return{base,source,store};
}
test('project import copies bytes, protects originals, saves with compare-and-swap',async t=>{
  const {source,store}=await fixture(t);const sourceHash=hash(await fs.readFile(path.join(source,'main.lua')));
  const loaded=await store.importDirectory(source,'copied');assert.equal(loaded.project.id,'copied');
  const before=await store.read('copied','main.lua');await store.write('copied','main.lua','local changed = true\n',before.revision);
  await assert.rejects(store.write('copied','main.lua','stale',before.revision),/外部修改/);
  assert.equal(hash(await fs.readFile(path.join(source,'main.lua'))),sourceHash);
  const reopened=await store.open('copied');assert.equal(reopened.project.name,'Fixture');
  await assert.rejects(store.write('copied','provenance/source.json','{}',null),/只允许/);
});
test('traversal, absolute paths, junctions, invalid manifests and overlapping imports fail',async t=>{
  const {base,source,store}=await fixture(t);await store.importDirectory(source,'copied');
  for(const p of ['../original/main.lua','copied/../../original/main.lua','C:/any.lua','/any.lua','copied\\main.lua','copied/./main.lua','copied//main.lua'])await assert.rejects(safePath(store.root,p,true));
  await fs.symlink(source,path.join(store.root,'linked'),'junction');await assert.rejects(safePath(store.root,'linked/main.lua'),/链接/);
  await assert.rejects(store.importDirectory(base,'overlap'),/互相包含/);
  await assert.rejects(store.importDirectory(source,'copied'),/已存在/);
  assert.equal(projectSchema.safeParse({...manifest,hosts:[{id:'root',name:'Root',script:'../outside.lua'}]}).success,false);
  const original=await store.read('copied','project.json');await assert.rejects(store.write('copied','project.json','{"schemaVersion":2}',original.revision));
});
test('concurrent saves cannot both consume the same revision',async t=>{
  const {source,store}=await fixture(t);await store.importDirectory(source,'copied');const f=await store.read('copied','main.lua');
  const results=await Promise.allSettled([store.write('copied','main.lua','one',f.revision),store.write('copied','main.lua','two',f.revision)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);
});
test('project export copies all bytes with hashes and can be imported under a new id',async t=>{
  const {source,store}=await fixture(t);const binary=Buffer.from([0,255,7,128]);await fs.writeFile(path.join(source,'blob.bin'),binary);
  await store.importDirectory(source,'copied');const exported=await store.exportDirectory('copied');
  assert(inside(path.join(path.dirname(store.root),'exports'),exported.directory));
  for(const file of exported.files)assert.equal(hash(await fs.readFile(path.join(exported.directory,file.path))),file.sha256);
  assert.deepEqual(await fs.readFile(path.join(exported.directory,'blob.bin')),binary);
  const imported=await store.importSource(exported.directory,'roundtrip');assert.equal(imported.project.id,'roundtrip');assert.equal(imported.project.hosts[0].script,'main.lua');
  assert.equal((await store.read('roundtrip','main.lua')).content,(await store.read('copied','main.lua')).content);
  await assert.rejects(store.exportDirectory('../original'),/无效项目ID/);
});
test('single Lua import creates named template project without modifying or executing source',async t=>{
  const {source,store}=await fixture(t),file=path.join(source,'main.lua'),before=await fs.readFile(file);
  const loaded=await store.importSource(file,'single');assert.equal(loaded.project.hosts[0].script,'main.lua');assert.equal(loaded.project.templates.length,5);assert(loaded.project.templates.every(t=>t.realIds.length===0));
  assert.deepEqual(await fs.readFile(file),before);assert.equal((await store.read('single','main.lua')).content,before.toString());
  await assert.rejects(store.importSource(path.join(source,'project.json'),'bad'),/仅支持/);
  await assert.rejects(store.importSource(file,'single'),/已存在/);
});
