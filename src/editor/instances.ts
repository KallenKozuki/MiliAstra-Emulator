import { z } from 'zod';
import { artNodeSchema, prefabSchema, type Prefab, type ArtNode } from './prefab';
const overrideSchema=artNodeSchema.omit({id:true,parent:true,kind:true}).partial().strict();
export const instanceSchema=z.object({id:z.string().min(1).regex(/^[^/\\]+$/),name:z.string().min(1),position:z.tuple([z.number(),z.number()]),
  overrides:z.record(z.string(),overrideSchema).default({}),parameters:z.record(z.string(),z.unknown()).default({})});
export type PrefabInstance=z.infer<typeof instanceSchema>;
export const instanceStageSchema=z.object({schemaVersion:z.literal(1),prefabPath:z.string().endsWith('.prefab.lua'),instances:z.array(instanceSchema).min(1)}).superRefine((stage,ctx)=>{
  if(new Set(stage.instances.map(i=>i.id)).size!==stage.instances.length)ctx.addIssue({code:'custom',message:'实例ID重复'});
});
export type InstanceStage=z.infer<typeof instanceStageSchema>;
export function defaultInstanceStage(prefabPath:string):InstanceStage{return instanceStageSchema.parse({schemaVersion:1,prefabPath,instances:[
  {id:'instance-a',name:'实例 A',position:[-250,0]}, {id:'instance-b',name:'实例 B',position:[250,0]},
]});}
export function resolveInstance(base:Prefab,instance:PrefabInstance,includePlacement=true):Prefab{
  instanceSchema.parse(instance);
  for(const name of Object.keys(instance.parameters))if(!base.exposed.some(p=>p.name===name))throw new Error(`未暴露参数：${name}`);
  const doc=structuredClone(base);
  for(const exposed of base.exposed){const value=instance.parameters[exposed.name];if(value!==undefined){const n=doc.nodes.find(n=>n.id===exposed.node)!;Object.assign(n,{[exposed.property]:value});}}
  for(const [id,patch] of Object.entries(instance.overrides)){const n=doc.nodes.find(n=>n.id===id);if(!n)throw new Error(`实例覆盖节点已不存在：${id}`);Object.assign(n,patch);}
  if(includePlacement)for(const n of doc.nodes)if(!n.parent)n.position=[n.position[0]+instance.position[0],n.position[1]+instance.position[1]];
  return prefabSchema.parse(doc);
}
export function updateInstance(base:Prefab,instance:PrefabInstance,nodeIds:string[],patch:Partial<ArtNode>){
  const safePatch=overrideSchema.parse(patch);const next=structuredClone(instance);
  for(const id of nodeIds){if(!base.nodes.some(n=>n.id===id))throw new Error(`节点不存在：${id}`);next.overrides[id]={...next.overrides[id],...safePatch};}
  resolveInstance(base,next);return next;
}
export function applyInstance(base:Prefab,instance:PrefabInstance){
  const updated=resolveInstance(base,instance,false);
  return{base:updated,instance:{...structuredClone(instance),overrides:{},parameters:{}} as PrefabInstance};
}
export function revertInstance(instance:PrefabInstance):PrefabInstance{return{...structuredClone(instance),overrides:{},parameters:{}};}
export function composeInstances(base:Prefab,stage:InstanceStage):Prefab{
  const nodes:ArtNode[]=[];
  for(const instance of stage.instances){const resolved=resolveInstance(base,instance);for(const node of resolved.nodes)nodes.push({...node,id:`${instance.id}/${node.id}`,name:`${instance.name} · ${node.name}`,parent:node.parent?`${instance.id}/${node.parent}`:null});}
  return prefabSchema.parse({...base,id:`${base.id}-stage`,name:`${base.name}实例`,nodes,exposed:[]});
}
