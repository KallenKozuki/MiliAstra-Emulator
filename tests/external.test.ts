import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ExternalProjects } from '../server/external.ts';
import { inside } from '../server/storage.ts';

async function fixture(t:TestContext){
  const base=await fs.mkdtemp(path.join(os.tmpdir(),'local-preview-'));
  const workspace=path.join(base,'workspace'),source=path.join(base,'带空格 工程','game');
  const lua=path.join(source,'main.lua'),json=path.join(source,'project.json');
  const store=new ExternalProjects(workspace);
  t.after(async()=>{
    await store.close();
    if(inside(os.tmpdir(),base)&&path.basename(base).startsWith('local-preview-'))await fs.rm(base,{force:true,recursive:true});
  });
  await fs.mkdir(source,{recursive:true});await fs.mkdir(workspace);
  const manifest={schemaVersion:1,id:'demo',name:'外部',canvas:{width:1600,height:900},hosts:[{id:'root',name:'Demo',script:'main.lua'}],templates:[]};
  await fs.writeFile(json,JSON.stringify(manifest));await fs.writeFile(lua,'print(1)');
  await store.init();
  return {base,workspace,source,lua,json,store,manifest};
}

test('external registry persists paths only, supports nested game and removal without deleting source',async t=>{
  const {source,workspace,lua,store,json}=await fixture(t);
  const {project:{id}}=await store.register({source:path.dirname(source)});
  assert.notEqual(id,'demo');
  assert.equal((await store.register({source:json})).project.id,id);
  assert.equal(store.list().length,1);
  await store.update(id,'pin');
  const next=new ExternalProjects(workspace);
  await next.init();
  assert.equal(next.list()[0].external?.pinned,true);
  await fs.writeFile(lua,'print(2)');
  try{
    assert.equal((await next.bundle(id)).scripts['main.lua'],'print(2)');
    await assert.rejects(next.write(id,'main.lua','bad',(await next.read(id,'main.lua')).revision),/只读/);
    await assert.rejects(next.read(id,'../main.lua'),/仅可读取/);
    await next.update(id,'remove');
    assert.deepEqual(await fs.readdir(path.join(workspace,'external')),[]);
    assert.equal(await fs.readFile(lua,'utf8'),'print(2)');
  }finally{await next.close();}
});
test('editable mode requires a revision and only allows mounted Lua',async t=>{
  const {source,lua,store}=await fixture(t);
  const {project:{id}}=await store.register({source,editable:true});
  const {revision}=await store.read(id,'main.lua');
  await store.write(id,'main.lua','updated',revision);
  await assert.rejects(store.write(id,'main.lua','stale',revision),/外部修改/);
  for(const file of ['project.json','other.lua','../main.lua'])await assert.rejects(store.write(id,file,'bad',revision),/已挂载/);
  assert.equal(await fs.readFile(lua,'utf8'),'updated');
});
test('isolated temporary Lua and level roots never persist source files',async t=>{
  const {store,workspace,base,lua,manifest}=await fixture(t);
  const {project:{id}}=await store.register({source:lua,temporary:true});
  assert.deepEqual(await fs.readdir(path.join(workspace,'external')),[]);
  assert.equal((await store.bundle(id)).scripts['main.lua'],'print(1)');
  await assert.rejects(store.register({source:lua,editable:true}),/普通清单/);
  const folder=path.join(base,'external_lua_file');await fs.mkdir(folder);
  await fs.copyFile(lua,path.join(folder,'one.lua'));
  const level=await store.register({source:base});
  assert.equal(level.project.hosts[0].script,'external_lua_file/one.lua');
  await fs.copyFile(lua,path.join(folder,'two.lua'));
  await assert.rejects(store.register({source:base}),/多脚本/);
  manifest.hosts[0].script='external_lua_file/two.lua';
  assert.equal((await store.register({source:base,manifest})).project.name,'外部');
  assert.deepEqual(await fs.readdir(folder),['one.lua','two.lua']);
});
test('missing scripts and junctions cannot give access outside the registered project',async t=>{
  const {store,json,base,manifest,source}=await fixture(t);
  await fs.symlink(source,path.join(base,'junction'),'junction');
  await assert.rejects(store.register({source:path.join(base,'junction')}),/链接/);
  for(const invalid of ['../file.lua','missing.lua','secret.txt']){
    manifest.hosts[0].script=invalid;
    await fs.writeFile(json,JSON.stringify(manifest));
    await assert.rejects(store.register({source}));
  }
  assert.deepEqual(store.list(),[]);
});
