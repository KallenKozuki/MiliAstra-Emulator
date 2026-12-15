import {mapFixture} from './fixtures.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { longMapPlugin,longMapSchema,longMapProject,distanceToTime } from '../src/editor/longmap.ts';
import { EditorRegistry } from '../src/editor/plugin.ts';
import { sampleButton } from './control.ts';
import { MiliastraRuntime } from '../src/runtime/runtime.ts';
import { click,assertNoErrors } from './helpers.ts';
const resources={prefabs:{'control.prefab.lua':sampleButton}};
test('independent Editor registration, long-map round-trip, rhythm timing and validation',()=>{
  const registry=new EditorRegistry();registry.register(longMapPlugin);assert.equal(registry.list()[0].id,'longmap');assert.throws(()=>registry.register(longMapPlugin));
  const map=mapFixture();assert.deepEqual(longMapPlugin.deserialize(longMapPlugin.serialize(map)),map);
  assert.equal(distanceToTime(map,1800),1800/220);assert.equal(distanceToTime(map,4200),1800/220+2400/360);
  assert.throws(()=>longMapSchema.parse({...map,segments:[{...map.segments[0],start:10}]}));
  assert.throws(()=>longMapSchema.parse({...map,objects:[{...map.objects[0],track:'missing'}]}));
  assert.throws(()=>longMapPlugin.exportLua(map,{prefabs:{}},longMapProject));
});
test('exported Lua plays collection, precise checkpoint rollback, lane input and finish',async()=>{
  const map=mapFixture();const source=longMapPlugin.exportLua(map,resources,longMapProject);
  assert(!source.includes('require('));
  const rt=await MiliastraRuntime.create({project:longMapProject,scripts:{'scripts/LongMap.lua':source}},await fs.readFile('src/runtime/bootstrap.lua','utf8'),await fs.readFile('public/assets/lua-5.3.6.wasm'));
  const state=()=>rt.invoke('LongMap','MapSnapshot') as {x:number;lane:number;score:number;hits:number;finished:boolean;events:Record<string,boolean>;visited:Record<string,boolean>};
  try{
    rt.step(180);assert.equal(state().score,1);assert(state().x>600);
    rt.step(320);assert(state().x>1800);assert(state().visited['node-1']);
    rt.step(110);assert.equal(state().hits,1);assert.equal(state().score,1);assert(state().x>=1800&&state().x<2400);
    click(rt,'地图_检查点');assert.equal(state().x,1800);assert.equal(state().score,1);assert.equal(state().events['notice'],true);
    click(rt,'地图_上轨');click(rt,'地图_上轨');assert.equal(state().lane,3);
    rt.step(300);assert.equal(state().score,2);
    click(rt,'地图_检查点');assert.equal(state().score,1);assert.equal(state().lane,1);assert(!state().visited['node-3']);
    click(rt,'地图_上轨');click(rt,'地图_上轨');rt.step(600);rt.step(600);assert.equal(state().finished,true);assert.equal(state().x,6000);assert.equal(state().score,2);
    click(rt,'地图_重开');assert.equal(state().x,0);assert.equal(state().score,0);assert.equal(state().finished,false);assertNoErrors(rt);
  }finally{rt.close();}
});
