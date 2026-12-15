import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { artNodeSchema, prefabSchema, serializePrefab, parsePrefab, patchPrefab, exportPrefab } from '../src/editor/prefab.ts';
import { full,light } from './fixtures.ts';
import { MiliastraRuntime } from '../src/runtime/runtime.ts';
const prefab=prefabSchema.parse({schemaVersion:1,id:'button',name:'测试按钮',nodes:[
  artNodeSchema.parse({id:'root',name:'按钮',kind:'container',parent:null,size:[300,80]}),
  artNodeSchema.parse({id:'face',name:'底图',kind:'image',parent:'root',size:[300,80],color:[80,100,120,255]}),
  artNodeSchema.parse({id:'title',name:'标题',kind:'text',parent:'root',text:'开始\n"测试"\\示例',size:[240,60]}),
],exposed:[{name:'label',node:'title',property:'text'}]});
test('canonical Lua round trip preserves Unicode, hierarchy and surrounding hand edits',()=>{
  const source=serializePrefab(prefab)+'\n-- keep this custom note\n';assert.deepEqual(parsePrefab(source).prefab,prefab);
  const next=structuredClone(prefab);next.nodes[2].text='新文字';const result=patchPrefab(source,next);assert(result.endsWith('-- keep this custom note\n'));assert.deepEqual(parsePrefab(result).prefab,next);
  assert.throws(()=>parsePrefab('local Prefab = os.execute("bad")'),/静态值/);
  assert.equal(prefabSchema.safeParse({...prefab,nodes:prefab.nodes.map(n=>({...n,parent:'title'}))}).success,false);
});
test('export executes compatible Lua builder in a clean runtime using real target IDs',async()=>{
  const code=exportPrefab(prefab,full);assert(!code.includes('require('));assert(code.includes('81001'));
  const project={...full,hosts:[{id:'root',name:'Root',script:'button.lua',active:true,children:[]}]};
  const runtime=await MiliastraRuntime.create({project,scripts:{'button.lua':code}},await fs.readFile('src/runtime/bootstrap.lua','utf8'),await fs.readFile('public/assets/lua-5.3.6.wasm'));
  try{const s=runtime.snapshot();assert.equal(s.errors,0,JSON.stringify(s.logs));assert.equal(s.nodes.length,4);const title=s.nodes.find(n=>n.name==='标题')!;assert.equal(title.text,prefab.nodes[2].text);assert.equal(title.width,240);assert.equal(s.nodes.find(n=>n.name==='底图')!.parent,title.parent);}finally{runtime.close();}
});
test('shared image/text asset exports with each project real IDs; missing container binding is explicit',async()=>{
  const shared=prefabSchema.parse({...prefab,nodes:prefab.nodes.filter(n=>n.kind!=='container').map(n=>({...n,parent:null}))});
  const scenes=[];
  for(const target of [full,light]){
    const code=exportPrefab(shared,target);assert(code.includes(String(target.templates.find(t=>t.name==='Prefab_Image')!.realIds[0])));
    const runtime=await MiliastraRuntime.create({project:{...target,hosts:[{id:'root',name:'Root',script:'art.lua',active:true,children:[]}]},scripts:{'art.lua':code}},await fs.readFile('src/runtime/bootstrap.lua','utf8'),await fs.readFile('public/assets/lua-5.3.6.wasm'));
    try{const snapshot=runtime.snapshot();assert.equal(snapshot.errors,0);scenes.push(snapshot.nodes);}finally{runtime.close();}
  }
  assert.deepEqual(scenes[0],scenes[1]);assert.throws(()=>exportPrefab(prefab,light),/未绑定真实模板：Prefab_Container/);
  assert.throws(()=>prefabSchema.parse({...prefab,exposed:[...prefab.exposed,...prefab.exposed]}),/名称重复/);
});
