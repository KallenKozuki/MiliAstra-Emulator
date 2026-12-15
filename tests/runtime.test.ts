import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { LuaEngine } from 'rainsi-lua';
import { MiliastraRuntime } from '../src/runtime/runtime.ts';
import { transformTemplates } from '../src/runtime/transform.ts';
import { light, controls } from './fixtures.ts';
import { full } from './fixtures.ts';

const bootstrap=await fs.readFile('src/runtime/bootstrap.lua','utf8');
const wasm=await fs.readFile('public/assets/lua-5.3.6.wasm');
test('Lua 5.3 uses real 64-bit integer bitmasks',async()=>{
  const vm=await LuaEngine.create({version:'5.3.6',wasmSource:wasm});
  try{assert.deepEqual(vm.run('return _VERSION, 1<<48, tostring(math.maxinteger), ((1<<49)-1)&(1<<48)'),{ok:true,values:['Lua 5.3',281474976710656,'9223372036854775807',281474976710656]});}finally{vm.close();}
});
test('template declarations rewrite without altering nested shadows or original text',()=>{
  const source='local Prefab_Image=987654\nlocal function f(Prefab_Image) return Prefab_Image end\ndo local Prefab_Image=5 end\nreturn Prefab_Image';
  const transformed=transformTemplates(source,full);assert.equal(transformed.changes.length,1);assert(transformed.code.includes('local Prefab_Image=10000000'));assert(transformed.code.includes('do local Prefab_Image=5 end'));assert(source.includes('987654'));
  assert.equal(transformTemplates('local Prefab_Image = getConfig()',full).diagnostics.length,1);
  const shadow=transformTemplates('local Prefab_Image=55\nlocal Prefab_Image=66\nPrefab_Image=77',full);assert.equal(shadow.changes.length,1);assert(shadow.code.endsWith('local Prefab_Image=66\nPrefab_Image=77'));assert.equal(shadow.diagnostics.length,2);
  const alias=transformTemplates('local PREFAB_SQUARE=12345\nlocal n=1',full);assert.equal(alias.changes[0].symbol,'PREFAB_SQUARE');assert(alias.code.includes('10000000'));
});
for(const project of [full,light])test(project.id+' boots a generated control tree',async()=>{
  const runtime=await MiliastraRuntime.create({project,scripts:{'Root.lua':controls()}},bootstrap,wasm);
  try{
    runtime.step(5);const snapshot=runtime.snapshot();
    assert.equal(snapshot.errors,0);assert(snapshot.nodes.length>30);assert(snapshot.nodes.some(n=>n.kind==='text'&&n.text));
  }finally{runtime.close();}
});
