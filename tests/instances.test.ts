import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleButton } from './control.ts';
import { defaultInstanceStage,updateInstance,resolveInstance,applyInstance,revertInstance,composeInstances } from '../src/editor/instances.ts';
test('instance overrides isolate copies, apply changes base, and revert restores current base',()=>{
  const stage=defaultInstanceStage('button.prefab.lua');const [a,b]=stage.instances;
  const changed=updateInstance(sampleButton,a,['label'],{text:'仅 A',fontSize:36});
  assert.equal(resolveInstance(sampleButton,changed).nodes.find(n=>n.id==='label')!.text,'仅 A');
  assert.equal(resolveInstance(sampleButton,b).nodes.find(n=>n.id==='label')!.text,'开始挑战');
  const applied=applyInstance(sampleButton,changed);assert.equal(resolveInstance(applied.base,b).nodes.find(n=>n.id==='label')!.text,'仅 A');assert.deepEqual(applied.instance.overrides,{});
  const reverted=revertInstance(changed);assert.equal(resolveInstance(sampleButton,reverted).nodes.find(n=>n.id==='label')!.text,'开始挑战');
  const scene=composeInstances(sampleButton,{...stage,instances:[changed,b]});assert.equal(scene.nodes.length,10);assert.equal(new Set(scene.nodes.map(n=>n.id)).size,10);assert.equal(scene.nodes[0].position[0],-250);
});
test('exposed parameters are validated and do not mutate source asset',()=>{
  const stage=defaultInstanceStage('button.prefab.lua');const instance={...stage.instances[0],parameters:{label:'实例参数',icon:100005}};
  const resolved=resolveInstance(sampleButton,instance);assert.equal(resolved.nodes.find(n=>n.id==='label')!.text,'实例参数');assert.equal(resolved.nodes.find(n=>n.id==='icon')!.imageId,100005);assert.equal(sampleButton.nodes.find(n=>n.id==='label')!.text,'开始挑战');
  assert.throws(()=>resolveInstance(sampleButton,{...instance,parameters:{label:42}}));
});
