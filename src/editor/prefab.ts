import { z } from 'zod';
import { parse } from 'luaparse';
import type { Project } from '../shared/project';
import type { SceneNode, RuntimeSnapshot } from '../runtime/types';
const pair=z.tuple([z.number().finite(),z.number().finite()]);
const rgba=z.tuple([z.number().min(0).max(255),z.number().min(0).max(255),z.number().min(0).max(255),z.number().min(0).max(255)]);
export const artNodeSchema=z.object({
  id:z.string().min(1),name:z.string().min(1),kind:z.enum(['container','image','text']),parent:z.string().nullable(),
  position:pair.default([0,0]),size:pair.default([170,170]),scale:pair.default([1,1]),rotation:z.number().finite().default(0),
  anchorMin:pair.default([.5,.5]),anchorMax:pair.default([.5,.5]),pivot:pair.default([.5,.5]),
  color:rgba.default([255,255,255,255]),imageId:z.number().int().default(100001),text:z.string().default(''),fontSize:z.number().min(1).max(512).default(24),
  horizontalAlignment:z.enum(['Left','Middle','Right']).default('Middle'),verticalAlignment:z.enum(['Top','Middle','Bottom']).default('Middle'),visible:z.boolean().default(true),
});
export type ArtNode=z.infer<typeof artNodeSchema>;
export const prefabSchema=z.object({schemaVersion:z.literal(1),id:z.string().min(1),name:z.string().min(1),nodes:z.array(artNodeSchema).min(1),
  exposed:z.array(z.object({name:z.string().min(1),node:z.string(),property:z.enum(['text','color','imageId','fontSize','visible'])})).default([]),
  source:z.object({project:z.string(),description:z.string(),baked:z.boolean()}).optional(),
}).superRefine((doc,ctx)=>{
  const nodes=new Map(doc.nodes.map(n=>[n.id,n]));if(nodes.size!==doc.nodes.length)ctx.addIssue({code:'custom',message:'节点ID重复'});
  for(const n of doc.nodes){const seen=new Set([n.id]);let p=n.parent;while(p){if(seen.has(p)){ctx.addIssue({code:'custom',message:`层级循环：${n.id}`});break;}seen.add(p);if(!nodes.has(p)){ctx.addIssue({code:'custom',message:`父节点不存在：${p}`});break;}p=nodes.get(p)!.parent;}}
  const names=new Set<string>();
  for(const p of doc.exposed){
    const node=nodes.get(p.node);
    if(!node)ctx.addIssue({code:'custom',message:`暴露参数目标不存在：${p.node}`});
    if(names.has(p.name))ctx.addIssue({code:'custom',message:`暴露参数名称重复：${p.name}`});names.add(p.name);
    if(node&&((['text','fontSize'].includes(p.property)&&node.kind!=='text')||(p.property==='imageId'&&node.kind!=='image')||(p.property==='color'&&node.kind==='container')))ctx.addIssue({code:'custom',message:`${node.kind} 节点不能暴露 ${p.property}`});
  }
});
export type Prefab=z.infer<typeof prefabSchema>;
export function luaString(value:string){return '"'+value.replace(/[\\"\x00-\x1f]/g,c=>c==='\\'?'\\\\':c==='"'?'\\"':`\\${c.charCodeAt(0).toString().padStart(3,'0')}`)+'"';}
export function luaLiteral(value:unknown,depth=0):string{
  if(value===null||value===undefined)return'nil';if(typeof value==='string')return luaString(value);if(typeof value==='boolean')return String(value);if(typeof value==='number'){if(!Number.isFinite(value))throw new Error('Lua描述不能包含非有限数字');return Object.is(value,-0)?'-0.0':String(value);}
  const pad='  '.repeat(depth),inner=pad+'  ';
  if(Array.isArray(value))return value.length?`{\n${value.map(v=>inner+luaLiteral(v,depth+1)).join(',\n')}\n${pad}}`:'{}';
  return `{\n${Object.entries(value as Record<string,unknown>).filter(([,v])=>v!==undefined).map(([k,v])=>`${inner}[${luaString(k)}] = ${luaLiteral(v,depth+1)}`).join(',\n')}\n${pad}}`;
}
function decodeString(raw:string){
  if(raw.startsWith('[')){const match=raw.match(/^\[(=*)\[([\s\S]*)\]\1\]$/);if(!match)throw new Error('无效长字符串');return match[2].replace(/^\r?\n/,'');}
  return raw.slice(1,-1).replace(/\\(z\s*|x[0-9a-fA-F]{2}|[0-9]{1,3}|\r?\n|.)/gs,(_,s:string)=>{
    if(s.startsWith('z'))return'';if(s.startsWith('x'))return String.fromCharCode(parseInt(s.slice(1),16));if(/^\d/.test(s))return String.fromCharCode(Number(s));
    return ({a:'\x07',b:'\b',f:'\f',n:'\n',r:'\r',t:'\t',v:'\v','\n':'\n','\r\n':'\n'} as Record<string,string>)[s]??s;
  });
}
function literal(node:any):unknown{
  switch(node.type){
    case 'StringLiteral':return decodeString(node.raw);
    case 'NumericLiteral':case 'BooleanLiteral':return node.value;
    case 'NilLiteral':return null;
    case 'UnaryExpression':if(node.operator==='-'&&node.argument.type==='NumericLiteral')return-node.argument.value;break;
    case 'TableConstructorExpression':{
      if(node.fields.every((f:any)=>f.type==='TableValue'))return node.fields.map((f:any)=>literal(f.value));
      const value:Record<string,unknown>=Object.create(null);for(const f of node.fields){const key=f.type==='TableKeyString'?f.key.name:f.type==='TableKey'?literal(f.key):undefined;if(typeof key!=='string'||['__proto__','constructor','prototype'].includes(key))throw new Error('美术描述只支持安全的字符串字段');value[key]=literal(f.value);}return value;
    }
  }
  throw new Error(`美术描述只能包含静态值，不能反向编辑 ${node.type}`);
}
export function parsePrefab(source:string){
  const ast=parse(source,{luaVersion:'5.3',ranges:true,encodingMode:'none'});
  const declaration=ast.body.find((s:any)=>s.type==='LocalStatement'&&s.variables.length===1&&s.variables[0].name==='Prefab');
  if(!declaration)throw new Error('缺少规范 local Prefab 描述');
  const raw=literal(declaration.init[0]) as any;
  raw.nodes=Array.isArray(raw.nodes)?raw.nodes:[];raw.exposed=Array.isArray(raw.exposed)?raw.exposed:[];
  return {prefab:prefabSchema.parse(raw),range:declaration.init[0].range as [number,number]};
}
export const BUILDER=`
-- Builder consumes only static art data. No gameplay listeners are exported.
function BuildPrefab(parent, templateIds, parameters)
  local controls, kinds = {}, {}
  -- Build siblings in authoring order; sorting is forbidden inside OnStart.
  local function buildChildren(parentId, parentControl)
    for _,node in ipairs(Prefab.nodes) do
      if node.parent == parentId then
        local key = node.kind == "image" and "Prefab_Image" or node.kind == "text" and "Prefab_TextField" or "Prefab_Container"
        local c = game.InstantiateClientUIControl(assert(templateIds[key], "Missing template "..key), parentControl)
        assert(c, "Cannot instantiate "..key)
        c.name = node.name
        c:SetAnchorMin(node.anchorMin[1], node.anchorMin[2]); c:SetAnchorMax(node.anchorMax[1], node.anchorMax[2])
        c:SetPivot(node.pivot[1], node.pivot[2]); c:SetSizeDelta(node.size[1], node.size[2])
        c:SetAnchoredPosition(node.position[1], node.position[2]); c:SetLocalScale(node.scale[1], node.scale[2], 1)
        c:SetLocalRotation(0, 0, node.rotation); c:SetActive(true); c:SetVisible(node.visible)
        if node.kind == "image" then c:SetImage(Enum.ImageSource.StaticReference,node.imageId); c.imageColor = Color(table.unpack(node.color)) end
        if node.kind == "text" then
          c.text=node.text; c.fontSize=node.fontSize; c.fontColor=Color(table.unpack(node.color)); c.bgColor=Color(0,0,0,0)
          c.enableOutline=false; c.adaptiveFontSize=false
          c.horizontalAlignment=Enum.TextHorizontalAlignment[node.horizontalAlignment]; c.verticalAlignment=Enum.TextVerticalAlignment[node.verticalAlignment]
        end
        controls[node.id]=c; kinds[node.id]=node.kind
        buildChildren(node.id, c)
      end
    end
  end
  buildChildren(nil, parent)
  for _,exposed in ipairs(Prefab.exposed) do
    local value=parameters and parameters[exposed.name]
    if value~=nil then
      local c=controls[exposed.node]
      if exposed.property=="color" then if kinds[exposed.node]=="text" then c.fontColor=Color(table.unpack(value)) else c.imageColor=Color(table.unpack(value)) end
      elseif exposed.property=="visible" then c:SetVisible(value)
      elseif exposed.property=="imageId" then c:SetImage(Enum.ImageSource.StaticReference,value)
      else c[exposed.property]=value end
    end
  end
  return controls
end
`;
export function serializePrefab(prefab:Prefab){return '-- Miliastra art prefab · schema 1\n-- Edit Prefab values; visual edits preserve code outside this table.\nlocal Prefab = '+luaLiteral(prefabSchema.parse(prefab))+'\n'+BUILDER;}
export function patchPrefab(source:string,prefab:Prefab){const {range}=parsePrefab(source);return source.slice(0,range[0])+luaLiteral(prefabSchema.parse(prefab))+source.slice(range[1]);}
export function exportPrefab(prefab:Prefab,project:Project){
  const ids:Record<string,number>={};for(const kind of new Set(prefab.nodes.map(n=>n.kind))){const key=kind==='image'?'Prefab_Image':kind==='text'?'Prefab_TextField':'Prefab_Container';const id=project.templates.find(t=>t.name===key)?.realIds[0];if(id===undefined)throw new Error(`目标项目未绑定真实模板：${key}`);ids[key]=id;}
  return serializePrefab(prefab)+'\nlocal TargetTemplates = '+luaLiteral(ids)+'\nfunction OnStart()\n  BuildPrefab(script.object, TargetTemplates)\nend\n';
}
export function extractPrefab(snapshot:RuntimeSnapshot,selected:number[],project:string):Prefab{
  const ids=new Set<number>();const byId=new Map(snapshot.nodes.map(n=>[n.id,n]));
  const visit=(id:number)=>{if(ids.has(id))return;const n=byId.get(id);if(!n)return;ids.add(id);n.children.forEach(visit);};selected.forEach(visit);
  const art=snapshot.nodes.filter(n=>ids.has(n.id)&&['container','image','text','button','cursor'].includes(n.kind));
  if(!art.length)throw new Error('未选择可提取控件');
  if(art.some(n=>n.enableMask||n.reverseMaskArea||(n.fillType&&n.fillType!=='Unused')||n.enableOutline||n.bgColor?.[3]>0))throw new Error('所选子树含遮罩、填充、文字描边或背景；当前规范美术描述不支持这些效果，已停止提取以免丢失属性');
  return prefabSchema.parse({schemaVersion:1,id:crypto.randomUUID(),name:art[0].name,nodes:art.map(n=>({id:`node-${n.id}`,name:n.name,kind:['button','cursor'].includes(n.kind)?'container':n.kind,parent:n.parent&&ids.has(n.parent)?`node-${n.parent}`:null,
    position:[n.x,n.y],size:[n.width,n.height],scale:[n.scaleX,n.scaleY],rotation:n.rotation,anchorMin:[n.anchorMinX,n.anchorMinY],anchorMax:[n.anchorMaxX,n.anchorMaxY],pivot:[n.pivotX,n.pivotY],color:n.kind==='text'?n.fontColor:n.imageColor,imageId:n.imageId,text:n.text,fontSize:n.fontSize,horizontalAlignment:n.horizontalAlignment,verticalAlignment:n.verticalAlignment,visible:n.visible})),exposed:[],source:{project,baked:true,description:`帧${snapshot.frame}静态快照；公式、事件与玩法逻辑未提取`}});
}
export function prefabSnapshot(prefab:Prefab,width=1600,height=900,primitiveBottomAlpha=1):RuntimeSnapshot{
  const ids=new Map(prefab.nodes.map((n,i)=>[n.id,i+2]));
  const base:SceneNode={id:1,name:'美术画布',kind:'container',parent:null,children:[],active:true,visible:true,alive:true,x:0,y:0,width,height,anchorMinX:.5,anchorMinY:.5,anchorMaxX:.5,anchorMaxY:.5,pivotX:.5,pivotY:.5,scaleX:1,scaleY:1,rotation:0,imageId:100001,imageColor:[255,255,255,255],fontColor:[255,255,255,255],bgColor:[0,0,0,0],text:'',fontSize:24,horizontalAlignment:'Middle',verticalAlignment:'Middle',raycastTarget:false,interactable:true,blockCursor:false,events:[],source:'',line:0};
  const nodes=prefab.nodes.map(n=>({...base,id:ids.get(n.id)!,name:n.name,kind:n.kind,parent:n.parent?ids.get(n.parent)!:1,children:[],x:n.position[0],y:n.position[1],width:n.size[0],height:n.size[1],scaleX:n.scale[0],scaleY:n.scale[1],rotation:n.rotation,anchorMinX:n.anchorMin[0],anchorMinY:n.anchorMin[1],anchorMaxX:n.anchorMax[0],anchorMaxY:n.anchorMax[1],pivotX:n.pivot[0],pivotY:n.pivot[1],imageColor:n.color,fontColor:n.color,imageId:n.imageId,text:n.text,fontSize:n.fontSize,horizontalAlignment:n.horizontalAlignment,verticalAlignment:n.verticalAlignment,visible:n.visible,raycastTarget:true}) as SceneNode);
  const result=[base,...nodes];for(const n of nodes)result.find(p=>p.id===n.parent)!.children.push(n.id);
  return{frame:0,time:0,width,height,primitiveBottomAlpha,nodes:result,logs:[],signals:[],errors:0};
}

