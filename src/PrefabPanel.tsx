import { useEffect, useRef, useState } from 'react';
import { api, readFile, writeFile } from './api';
import { SceneRenderer } from './render/scene';
import { DocumentHistory } from './editor/history';
import { artNodeSchema,prefabSchema,parsePrefab,serializePrefab,patchPrefab,prefabSnapshot,exportPrefab,type Prefab,type ArtNode } from './editor/prefab';
import { scaleFromDrag,rotationFromDrag } from './editor/transform';

import { registerCommand } from './commands';
import { useUnsaved,allowLeave } from './editor/unsaved';
import type { Project, FileEntry } from './shared/project';

function blankPrefab(){
  return prefabSchema.parse({schemaVersion:1,id:crypto.randomUUID(),name:'未命名预制体',
    nodes:[artNodeSchema.parse({id:'root',name:'根容器',kind:'container',parent:null,size:[360,180]})],exposed:[]});
}
export function PrefabPanel({project,initial,onError}:{project:Project|null;initial?:Prefab;onError:(s:string)=>void}){
  const [doc,setDoc]=useState<Prefab>(()=>initial??blankPrefab());const model=useRef(new DocumentHistory(doc));
  const [path,setPath]=useState(initial?'extracted.prefab.lua':'untitled.prefab.lua');const [files,setFiles]=useState<FileEntry[]>([]);const [revision,setRevision]=useState<string|null>(null);const [source,setSource]=useState('');const [dirty,setDirty]=useState(Boolean(initial));
  const ioPending=useRef(false);const [ioBusy,setIoBusy]=useState(false);const [parameterName,setParameterName]=useState('');const [parameterProperty,setParameterProperty]=useState<Prefab['exposed'][number]['property']>('visible');
  async function withIO<T>(job:()=>Promise<T>){if(ioPending.current)throw new Error('文件操作尚未完成');ioPending.current=true;setIoBusy(true);try{return await job();}finally{ioPending.current=false;setIoBusy(false);}}
  const [geometry,setGeometry]=useState<ReturnType<SceneRenderer['geometry']>>();const [viewSize,setViewSize]=useState(0);
  const [selection,setSelection]=useState<string[]>(['root']);const [snap,setSnap]=useState(10);const [ready,setReady]=useState(false);const [status,setStatus]=useState('');const [zoom,setZoom]=useState(2);
  useUnsaved('prefab',dirty||ioBusy,'预制体');
  const stage=useRef<HTMLDivElement>(null);const view=useRef<SceneRenderer|null>(null);const current=useRef(doc);const selectionRef=useRef(selection);
  const tryAction=async<T,>(fn:()=>Promise<T>|T)=>{try{return await fn();}catch(e){onError(e instanceof Error?e.message:String(e));throw e;}};
  const refresh=()=>api<FileEntry[]>('/library').then(setFiles);
  function commit(next:Prefab){if(ioPending.current)throw new Error('文件操作期间不能修改预制体');const checked=prefabSchema.parse(next);model.current.commit(checked);current.current=checked;setDoc(checked);setDirty(true);return checked;}
  function restore(next:Prefab){if(ioPending.current)throw new Error('文件操作期间不能修改预制体');current.current=next;setDoc(next);setDirty(true);}
  function undo(){if(ioPending.current)throw new Error('文件操作期间不能撤销或重做');return restore(model.current.undo());}
  function redo(){if(ioPending.current)throw new Error('文件操作期间不能撤销或重做');return restore(model.current.redo());}
  async function open(filename:string){return withIO(async()=>{const file=await api<{content:string;revision:string}>(`/library/file?path=${encodeURIComponent(filename)}`);const parsed=parsePrefab(file.content).prefab;model.current=new DocumentHistory(parsed);current.current=parsed;setDoc(parsed);setPath(filename);setSource(file.content);setRevision(file.revision);setSelection([parsed.nodes[0].id]);setDirty(false);setStatus('已读取 Lua 美术描述');return parsed;});}
  async function save(){return withIO(async()=>{const text=source?patchPrefab(source,current.current):serializePrefab(current.current);const result=await api<{revision:string}>('/library/file',{method:'PUT',body:JSON.stringify({path,content:text,revision})});setRevision(result.revision);setSource(text);setDirty(false);setStatus(`已保存 ${path}`);await refresh();return{path,revision:result.revision};});}
  async function saveAs(filename:string){return withIO(async()=>{if(!filename.endsWith('.prefab.lua'))throw new Error('文件名必须以 .prefab.lua 结尾');const text=source?patchPrefab(source,current.current):serializePrefab(current.current);const result=await api<{revision:string}>('/library/file',{method:'PUT',body:JSON.stringify({path:filename,content:text,revision:null})});setPath(filename);setRevision(result.revision);setSource(text);setDirty(false);setStatus(`已保存 ${filename}`);await refresh();return{path:filename,revision:result.revision};});}
  function update(ids:string[],patch:Partial<ArtNode>){const next=structuredClone(current.current);for(const n of next.nodes)if(ids.includes(n.id))Object.assign(n,patch);return commit(next);}
  function add(kind:ArtNode['kind']){const node=artNodeSchema.parse({id:crypto.randomUUID(),name:kind==='text'?'文字':kind==='image'?'图片':'容器',kind,parent:selection[0]??null,text:kind==='text'?'新文字':''});const next=structuredClone(current.current);next.nodes.push(node);commit(next);setSelection([node.id]);return node;}
  function remove(){const next=structuredClone(current.current);const removed=new Set(selection);let changed=true;while(changed){changed=false;for(const n of next.nodes)if(n.parent&&removed.has(n.parent)&&!removed.has(n.id)){removed.add(n.id);changed=true;}}next.nodes=next.nodes.filter(n=>!removed.has(n.id));next.exposed=next.exposed.filter(p=>!removed.has(p.node));if(!next.nodes.length)throw new Error('预制体至少保留一个根节点');commit(next);setSelection([next.nodes[0].id]);}
  function moveOrder(direction:number){const next=structuredClone(current.current);const index=next.nodes.findIndex(n=>n.id===selection[0]);if(index<0)return;let target=index+direction;while(target>=0&&target<next.nodes.length&&next.nodes[target].parent!==next.nodes[index].parent)target+=direction;if(target>=0&&target<next.nodes.length)[next.nodes[index],next.nodes[target]]=[next.nodes[target],next.nodes[index]];commit(next);}
  function topLevel(ids:string[],nodes:ArtNode[]){const chosen=new Set(ids);return nodes.filter(n=>{if(!chosen.has(n.id))return false;let parent=n.parent;while(parent){if(chosen.has(parent))return false;parent=nodes.find(p=>p.id===parent)?.parent??null;}return true;});}
  function expose(parameter:Prefab['exposed'][number]){const next=structuredClone(current.current);next.exposed.push(parameter);return commit(next);}
  function unexpose(name:string){const next=structuredClone(current.current);next.exposed=next.exposed.filter(p=>p.name!==name);return commit(next);}
  function align(axis:string){
    if(!['left','centerX','right','top','centerY','bottom'].includes(axis))throw new Error('未知对齐方式');
    if(!ready)throw new Error('画布未就绪');view.current!.render(prefabSnapshot(current.current,1600,900,project?.primitiveCalibration?.bottomAlpha));
    const next=structuredClone(current.current),chosen=topLevel(selectionRef.current,next.nodes);if(chosen.length<2)throw new Error('对齐需要至少两个独立节点');
    const bounds=chosen.map(n=>view.current!.geometry(next.nodes.indexOf(n)+2)),left=Math.min(...bounds.map(b=>b.left)),right=Math.max(...bounds.map(b=>b.right)),top=Math.min(...bounds.map(b=>b.top)),bottom=Math.max(...bounds.map(b=>b.bottom));
    chosen.forEach((n,i)=>{const b=bounds[i],dx=axis==='left'?left-b.left:axis==='right'?right-b.right:axis==='centerX'?(left+right-b.left-b.right)/2:0,dy=axis==='top'?top-b.top:axis==='bottom'?bottom-b.bottom:axis==='centerY'?(top+bottom-b.top-b.bottom)/2:0;
      const delta=view.current!.localDelta(next.nodes.indexOf(n)+2,{x:0,y:0},{x:dx,y:dy});n.position=[n.position[0]+delta.x,n.position[1]+delta.y];});return commit(next);
  }
  async function exportLua(){if(!project)throw new Error('先选择目标项目');return withIO(async()=>{const file=`export/${path.replace(/\.prefab\.lua$/,'.lua')}`;const content=exportPrefab(current.current,project);let old:string|null=null;try{old=(await readFile(project.id,file)).revision;}catch(e){if(!(e instanceof Error)||!e.message.includes('ENOENT'))throw e;}await writeFile(project.id,file,content,old);setStatus(`已导出 ${project.name}/${file}`);return{project:project.id,path:file};});}
  function create(){
    if(ioPending.current||!allowLeave(['prefab'],true))return;
    const fresh=blankPrefab();
    model.current=new DocumentHistory(fresh);current.current=fresh;setDoc(fresh);
    setPath('untitled.prefab.lua');setSelection(['root']);setSource('');setRevision(null);setDirty(false);setStatus('新建预制体');
  }
  useEffect(()=>{
    let cancelled=false;
    void api<FileEntry[]>('/library').then(list=>{
      if(cancelled)return;
      setFiles(list);
      if(!initial&&list.length&&current.current===doc)return open(list[0].path);
      if(!initial)setStatus('空白预制体 · 添加图层后保存到资源库');
    }).catch(e=>{if(!cancelled)onError(String(e));});
    const renderer=new SceneRenderer();view.current=renderer;let disposed=false;renderer.init(stage.current!).then(()=>{if(!disposed)setReady(true);}).catch(e=>onError(String(e)));return()=>{cancelled=true;disposed=true;renderer.dispose();};
  },[]);
  useEffect(()=>{selectionRef.current=selection;if(ready){view.current!.setCamera(zoom);view.current!.render(prefabSnapshot(doc,1600,900,project?.primitiveCalibration?.bottomAlpha));const ids=selection.map(id=>doc.nodes.findIndex(n=>n.id===id)+2);view.current!.selectMany(ids);setGeometry(ids.length?view.current!.geometry(ids[0]):undefined);}},[doc,selection,ready,zoom,viewSize]);
  useEffect(()=>{const observer=new ResizeObserver(()=>setViewSize(v=>v+1));observer.observe(stage.current!);return()=>observer.disconnect();},[]);
  useEffect(()=>{if(!ready)return;const el=stage.current!;let drag:{startX:number;startY:number;before:Prefab;ids:string[];mode:string;corner:number;geometry:ReturnType<SceneRenderer['geometry']>}|null=null;
    const down=(e:PointerEvent)=>{
      const handle=(e.target as HTMLElement).closest<HTMLElement>('[data-transform]');
      const n=handle?{id:current.current.nodes.findIndex(n=>n.id===selectionRef.current[0])+2}:view.current!.hit(e.clientX,e.clientY);
      if(!n)return;const chosen=current.current.nodes[n.id-2];if(!chosen)return;
      const ids=handle?selectionRef.current:e.shiftKey?[...new Set([...selectionRef.current,chosen.id])]:selectionRef.current.includes(chosen.id)?selectionRef.current:[chosen.id];setSelection(ids);
      drag={startX:e.clientX,startY:e.clientY,before:structuredClone(current.current),ids,mode:handle?.dataset.transform??'move',corner:Number(handle?.dataset.corner??2),geometry:view.current!.geometry(n.id)};el.setPointerCapture(e.pointerId);e.preventDefault();
    };
    const move=(e:PointerEvent)=>{if(!drag)return;const next=structuredClone(drag.before);
      if(drag.mode==='move')for(const [i,n]of next.nodes.entries())if(topLevel(drag.ids,next.nodes).includes(n)){const delta=view.current!.localDelta(i+2,{x:drag.startX,y:drag.startY},{x:e.clientX,y:e.clientY});n.position=[n.position[0]+delta.x,n.position[1]+delta.y];if(snap>0)n.position=n.position.map(v=>Math.round(v/snap)*snap) as [number,number];}
      if(drag.mode!=='move'){
        const i=next.nodes.findIndex(n=>n.id===drag!.ids[0]),n=next.nodes[i];
        const delta=view.current!.localDelta(i+2,{x:drag.startX,y:drag.startY},{x:e.clientX,y:e.clientY});
        if(drag.mode==='scale')n.scale=scaleFromDrag(n,drag.corner,[drag.geometry.width,drag.geometry.height],delta,e.shiftKey);
        if(drag.mode==='rotate'){
          const start=view.current!.localDelta(i+2,drag.geometry.pivot,{x:drag.startX,y:drag.startY});
          n.rotation=rotationFromDrag(n.rotation,start,{x:start.x+delta.x,y:start.y+delta.y},e.shiftKey);
        }
      }
      current.current=next;setDoc(next);
    };
    const up=()=>{if(!drag)return;const before=drag.before;drag=null;if(JSON.stringify(before)!==JSON.stringify(current.current)){model.current.value=before;commit(current.current);}};
    el.addEventListener('pointerdown',down);el.addEventListener('pointermove',move);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);return()=>{el.removeEventListener('pointerdown',down);el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up);};
  },[ready,snap]);
  useEffect(()=>{const cleanups=[
    registerCommand('prefab.document',()=>current.current),registerCommand('prefab.open',({path})=>open(path)),registerCommand('prefab.save',save),registerCommand('prefab.saveAs',({path})=>saveAs(path)),registerCommand('prefab.export',exportLua),
    registerCommand('prefab.select',({ids})=>{setSelection(ids);return ids;}),registerCommand('prefab.update',({ids,patch})=>update(ids,patch)),
    registerCommand('prefab.undo',()=>{undo();return current.current;}),registerCommand('prefab.redo',()=>{redo();return current.current;}),
    registerCommand('prefab.expose',data=>expose(data)),registerCommand('prefab.unexpose',({name})=>unexpose(name)),
    registerCommand('prefab.align',({axis})=>align(axis)),registerCommand('prefab.geometry',({id})=>view.current!.geometry(current.current.nodes.findIndex(n=>n.id===id)+2)),
    registerCommand('prefab.capture',()=>view.current!.capture()),registerCommand('prefab.add',({kind})=>add(kind)),
    registerCommand('prefab.remove',()=>{remove();return current.current;}),registerCommand('prefab.order',({direction})=>{if(direction!==1&&direction!==-1)throw new Error('direction应为1或-1');moveOrder(direction);return current.current;}),
  ];return()=>cleanups.forEach(fn=>fn());},[path,source,revision,project,selection]);
  useEffect(()=>{setParameterProperty('visible');},[selection[0]]);
  const selected=doc.nodes.find(n=>n.id===selection[0]);
  const change=(patch:Partial<ArtNode>)=>{try{update(selection,patch);}catch(e){onError(String(e));}};
  const tuple=(label:string,key:'position'|'size'|'scale'|'pivot'|'anchorMin'|'anchorMax')=>selected&&<label className="property-row"><span>{label}</span><div className="pair">{selected[key].map((v,i)=><input aria-label={`${label}${i===0?'X':'Y'}`} key={i} type="number" step={key==='scale'||key==='pivot'||key.startsWith('anchor')?.1:1} value={v} onChange={e=>{const next=[...selected[key]] as [number,number];next[i]=Number(e.target.value);change({[key]:next});}}/>)}</div></label>;
  function hierarchy(parent:string|null){return <ul className="art-tree">{doc.nodes.filter(n=>n.parent===parent).map(n=><li key={n.id}><button className={selection.includes(n.id)?'selected':''} onClick={e=>setSelection(e.shiftKey?[...new Set([...selection,n.id])]:[n.id])}><span>{n.kind==='image'?'◇':n.kind==='text'?'T':'▣'}</span>{n.name}</button>{hierarchy(n.id)}</li>)}</ul>;}
  return <div className="prefab-editor"><div className="prefab-toolbar" inert={ioBusy}><button onClick={create}>新建预制体</button><select aria-label="预制体库" value={files.some(f=>f.path===path)?path:''} onChange={e=>{if(allowLeave(['prefab'],true))void tryAction(()=>open(e.target.value)).catch(()=>{});}}><option value="" disabled>未保存的预制体</option>{files.map(f=><option key={f.path}>{f.path}</option>)}</select><button className="primary" onClick={()=>{
      if(revision!==null){void tryAction(save).catch(()=>{});return;}
      const name=window.prompt('预制体文件名',path);
      if(name)void tryAction(()=>saveAs(name.endsWith('.prefab.lua')?name:name+'.prefab.lua')).catch(()=>{});
    }}>保存 Lua{dirty?' *':''}</button><button onClick={()=>{const name=window.prompt('另存文件名（.prefab.lua）',path);if(name)void tryAction(()=>saveAs(name)).catch(()=>{});}}>另存为</button><button disabled={!revision} onClick={()=>void tryAction(()=>open(path)).catch(()=>{})}>重载</button><button disabled={!project} onClick={()=>void tryAction(exportLua).catch(()=>{})}>导出到项目</button><button disabled={!model.current.canUndo} onClick={()=>undo()}>撤销</button><button disabled={!model.current.canRedo} onClick={()=>redo()}>重做</button></div>
    <div className="prefab-layout" inert={ioBusy}><aside className="prefab-hierarchy"><div className="panel-title">美术层级</div>{hierarchy(null)}<div className="art-tools"><button onClick={()=>add('image')}>＋ 图片</button><button onClick={()=>add('text')}>＋ 文字</button><button onClick={()=>add('container')}>＋ 容器</button><button onClick={()=>moveOrder(-1)}>上移层级</button><button onClick={()=>moveOrder(1)}>下移层级</button><button onClick={()=>void tryAction(remove).catch(()=>{})}>删除所选</button></div><div className="art-tools">{([['left','左对齐'],['centerX','水平居中'],['right','右对齐'],['top','顶对齐'],['centerY','垂直居中'],['bottom','底对齐']] as const).map(([axis,label])=><button key={axis} disabled={selection.length<2} onClick={()=>void tryAction(()=>align(axis)).catch(()=>{})}>{label}</button>)}</div><label className="snap-setting">缩放<input aria-label="编辑器缩放" type="number" min="0.1" max="8" step="0.1" value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label><label className="snap-setting">吸附<input type="number" value={snap} min={0} onChange={e=>setSnap(Number(e.target.value))}/></label><p className="muted">Shift 多选；拖动移动。方形手柄缩放主选节点，圆形手柄旋转；Shift 等比缩放或15°吸附。</p></aside><div className="prefab-canvas" ref={stage}>{geometry&&ready&&<div className="transform-handles">{geometry.corners.map((p,i)=><button key={i} aria-label={`缩放手柄 ${i}`} data-transform="scale" data-corner={i} style={{left:p.x-(stage.current?.getBoundingClientRect().left??0),top:p.y-(stage.current?.getBoundingClientRect().top??0)}}/>)}<button className="rotate-handle" aria-label="旋转手柄" data-transform="rotate" style={{left:geometry.rotate.x-(stage.current?.getBoundingClientRect().left??0),top:geometry.rotate.y-(stage.current?.getBoundingClientRect().top??0)}}/></div>}</div><aside className="prefab-properties"><div className="panel-title">节点属性 <span>{selection.length} 已选</span></div>{selected&&<div className="properties"><label className="property-row"><span>名称</span><input value={selected.name} onChange={e=>change({name:e.target.value})}/></label><label className="property-row"><span>父节点</span><select value={selected.parent??''} onChange={e=>change({parent:e.target.value||null})}><option value="">根级</option>{doc.nodes.filter(n=>n.id!==selected.id).map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</select></label>{tuple('位置','position')}{tuple('尺寸','size')}{tuple('缩放','scale')}{tuple('轴心','pivot')}{tuple('锚点 Min','anchorMin')}{tuple('锚点 Max','anchorMax')}<label className="property-row"><span>旋转 °</span><input type="number" value={selected.rotation} onChange={e=>change({rotation:Number(e.target.value)})}/></label><label className="property-row"><span>颜色</span><input type="color" value={'#'+selected.color.slice(0,3).map(n=>Math.round(n).toString(16).padStart(2,'0')).join('')} onChange={e=>change({color:[parseInt(e.target.value.slice(1,3),16),parseInt(e.target.value.slice(3,5),16),parseInt(e.target.value.slice(5,7),16),selected.color[3]]})}/></label><label className="property-row"><span>透明度</span><input type="range" min="0" max="255" value={selected.color[3]} onChange={e=>change({color:[...selected.color.slice(0,3),Number(e.target.value)] as ArtNode['color']})}/></label>{selected.kind==='image'&&<label className="property-row"><span>图片 ID</span><input type="number" value={selected.imageId} onChange={e=>change({imageId:Number(e.target.value)})}/></label>}{selected.kind==='text'&&<><label className="property-row"><span>文字</span><textarea aria-label="预制体文字" value={selected.text} onChange={e=>change({text:e.target.value})}/></label><label className="property-row"><span>字号</span><input type="number" value={selected.fontSize} onChange={e=>change({fontSize:Number(e.target.value)})}/></label></>}<label className="property-row"><span>显示</span><input type="checkbox" checked={selected.visible} onChange={e=>change({visible:e.target.checked})}/></label><div className="exposed-properties"><b>暴露参数</b>{doc.exposed.filter(p=>p.node===selected.id).map(p=><div key={p.name}><code>{p.name} → {p.property}</code><button aria-label={`移除参数 ${p.name}`} onClick={()=>unexpose(p.name)}>×</button></div>)}<input aria-label="参数名称" placeholder="例如 title / tint" value={parameterName} onChange={e=>setParameterName(e.target.value)}/><select aria-label="参数属性" value={parameterProperty} onChange={e=>setParameterProperty(e.target.value as typeof parameterProperty)}>{(['visible',...(selected.kind==='container'?[]:['color']),...(selected.kind==='text'?['text','fontSize']:selected.kind==='image'?['imageId']:[])] as Prefab['exposed'][number]['property'][]).map(p=><option key={p}>{p}</option>)}</select><button disabled={!parameterName.trim()} onClick={()=>void tryAction(()=>{expose({name:parameterName.trim(),node:selected.id,property:parameterProperty});setParameterName('');}).catch(()=>{})}>暴露为实例参数</button></div><code className="node-id">{selected.id}</code></div>}</aside></div><div className="prefab-status">{status||doc.source?.description||'Lua 是美术数据的唯一权威来源'}<span>{doc.nodes.length} 节点 · {path}</span></div></div>;
}


