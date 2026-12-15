import { z } from 'zod';
import { projectSchema,relativePath } from '../shared/project';
import { artNodeSchema, prefabSchema, serializePrefab, luaLiteral, type ArtNode } from './prefab';
import { editors, type EditorPlugin, type EditorResources } from './plugin';
import { LONG_MAP_PLAYER } from './longmap-player';

export const longMapSchema=z.object({schemaVersion:z.literal(1),id:z.string().min(1),name:z.string().min(1),length:z.number().min(100).max(1000000),
  tracks:z.array(z.object({id:z.string().min(1),name:z.string().min(1),y:z.number().finite()})).min(1).max(8),
  segments:z.array(z.object({id:z.string().min(1),name:z.string().min(1),start:z.number().nonnegative(),end:z.number().positive(),speed:z.number().min(1).max(2000)})).min(1),
  objects:z.array(z.object({id:z.string().min(1),name:z.string().min(1),x:z.number().nonnegative(),track:z.string(),prefab:relativePath,kind:z.enum(['decoration','collectible','hazard','checkpoint']),scale:z.number().min(.01).max(20).default(1)})),
  events:z.array(z.object({id:z.string().min(1),x:z.number().nonnegative(),type:z.enum(['message','score']),message:z.string().default(''),value:z.number().int().default(0)})),
}).superRefine((d,ctx)=>{
  const problem=(message:string)=>ctx.addIssue({code:'custom',message});
  for(const [name,values] of [['轨道',d.tracks],['片段',d.segments],['对象',d.objects],['事件',d.events]] as const)if(new Set(values.map(v=>v.id)).size!==values.length)problem(`${name}ID重复`);
  let end=0;for(const s of [...d.segments].sort((a,b)=>a.start-b.start)){if(s.start!==end||s.end<=s.start)problem('节奏片段必须从0开始连续覆盖且不重叠');end=s.end;}if(end!==d.length)problem('节奏片段末端必须等于地图长度');
  for(const o of d.objects){if(!d.tracks.some(t=>t.id===o.track))problem(`轨道不存在：${o.track}`);if(o.x>d.length)problem(`对象超出地图：${o.name}`);}
  for(const e of d.events)if(e.x>d.length)problem(`事件超出地图：${e.id}`);
});
export type LongMap=z.infer<typeof longMapSchema>;
function blankMap():LongMap{
  return longMapSchema.parse({schemaVersion:1,id:crypto.randomUUID(),name:'未命名地图',length:6000,
    tracks:[{id:'lower',name:'下轨',y:-180},{id:'middle',name:'中轨',y:0},{id:'upper',name:'上轨',y:180}],
    segments:[{id:'start',name:'片段 1',start:0,end:6000,speed:220}],objects:[],events:[]});
}
export function distanceToTime(map:LongMap,x:number){let seconds=0;for(const s of [...map.segments].sort((a,b)=>a.start-b.start)){seconds+=Math.max(0,Math.min(x,s.end)-s.start)/s.speed;if(x<=s.end)break;}return seconds;}
export function longMapArt(map:LongMap,resources:EditorResources){
  const nodes:ArtNode[]=[artNodeSchema.parse({id:'world',name:'地图世界',kind:'container',parent:null,position:[-600,0],size:[0,0]})];
  for(const t of map.tracks)nodes.push(artNodeSchema.parse({id:`track/${t.id}`,name:t.name,kind:'image',parent:'world',position:[map.length/2,t.y],size:[map.length,3],color:[65,87,100,255]}));
  for(const o of map.objects){const prefab=resources.prefabs[o.prefab];if(!prefab)throw new Error(`缺少预制体：${o.prefab}`);nodes.push(artNodeSchema.parse({id:`object/${o.id}`,name:`地图对象_${o.id}`,kind:'container',parent:'world',position:[o.x,map.tracks.find(t=>t.id===o.track)!.y],size:[0,0],scale:[o.scale,o.scale]}));
    for(const n of prefab.nodes)nodes.push({...structuredClone(n),id:`object/${o.id}/${n.id}`,parent:n.parent?`object/${o.id}/${n.parent}`:`object/${o.id}`});
    nodes.push(artNodeSchema.parse({id:`caption/${o.id}`,name:o.name,kind:'text',parent:'world',position:[o.x,map.tracks.find(t=>t.id===o.track)!.y-75],size:[240,40],text:`${o.name} · ${o.kind}`,fontSize:18,color:[166,194,199,255]}));
  }
  return prefabSchema.parse({schemaVersion:1,id:map.id,name:map.name,nodes,exposed:[]});
}
export const longMapProject=projectSchema.parse({schemaVersion:1,id:'map-preview',name:'地图预览',canvas:{width:1600,height:900},hosts:[{id:'map',name:'LongMap',script:'scripts/LongMap.lua'}],templates:[
  {name:'Prefab_Container',kind:'container',realIds:[910001]},{name:'Prefab_Image',kind:'image',realIds:[910002]},{name:'Prefab_TextField',kind:'text',realIds:[910003]},{name:'Prefab_CursorArea',kind:'cursor',realIds:[910004]},
],notes:['示例模板ID仅用于本地测试；导入千星前替换成目标项目真实ID。']});
export const longMapPlugin:EditorPlugin<LongMap>={id:'longmap',title:'长地图编辑器',extension:'.level.json',schema:longMapSchema,
  create:blankMap,validate:(d,r)=>d.objects.filter(o=>!r.prefabs[o.prefab]).map(o=>({path:`objects/${o.id}/prefab`,message:`缺少预制体：${o.prefab}`})),
  serialize:d=>JSON.stringify(longMapSchema.parse(d),null,2)+'\n',deserialize:s=>longMapSchema.parse(JSON.parse(s)),
  tools:[{id:'select',label:'选择 / 拖动'},{id:'pan',label:'平移'},{id:'place',label:'放置预制体'},{id:'checkpoint',label:'检查点'}],
  exportLua(document,resources,target){const map=longMapSchema.parse(document);const issues=this.validate(map,resources);if(issues.length)throw new Error(issues.map(i=>i.message).join('\n'));
    const ids:Record<string,number>={};for(const name of ['Prefab_Container','Prefab_Image','Prefab_TextField','Prefab_CursorArea']){const id=target.templates.find(t=>t.name===name)?.realIds[0];if(id===undefined)throw new Error(`缺少目标模板：${name}`);ids[name]=id;}
    map.segments.sort((a,b)=>a.start-b.start);map.objects.sort((a,b)=>a.x-b.x);map.events.sort((a,b)=>a.x-b.x);
    const art=longMapArt(map,resources);return serializePrefab(art)+'\nlocal Level = '+luaLiteral(map)+'\nlocal TargetTemplates = '+luaLiteral(ids)+'\n'+LONG_MAP_PLAYER;
  },
};
editors.register(longMapPlugin);
