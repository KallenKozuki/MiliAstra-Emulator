import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { api, readFile, writeFile } from './api';
import { registerCommand } from './commands';
import { allowLeave, useUnsaved } from './editor/unsaved';
import { SceneRenderer } from './render/scene';
import { parsePrefab, prefabSnapshot } from './editor/prefab';
import { useDocumentIO } from './editor/document-io';
import { DocumentHistory } from './editor/history';
import { editors, type EditorResources } from './editor/plugin';
import { longMapPlugin, longMapProject, longMapArt, distanceToTime, type LongMap } from './editor/longmap';
import type { FileEntry, Project } from './shared/project';

import type { RuntimeBundle } from './runtime/types';
export function LongMapPanel({project,onPlay,onError}:{project:Project|null;onPlay:(bundle:RuntimeBundle)=>Promise<void>;onError:(s:string)=>void}){
  const io=useDocumentIO();
  const plugin=editors.get<LongMap>('longmap');
  const [doc,setDoc]=useState(()=>plugin.create()),current=useRef(doc),history=useRef(new DocumentHistory(doc));
  const [resources,setResources]=useState<EditorResources>({prefabs:{}}),resourceRef=useRef(resources);
  const [selected,setSelected]=useState(''),[asset,setAsset]=useState(''),[kind,setKind]=useState<LongMap['objects'][number]['kind']>('decoration');
  const [tool,setTool]=useState('select'),[zoom,setZoom]=useState(1),[origin,setOrigin]=useState(0),[snap,setSnap]=useState(50),[ready,setReady]=useState(false),[loaded,setLoaded]=useState(false);
  const [dirty,setDirty]=useState(false),[status,setStatus]=useState('读取地图…'),[segmentDraft,setSegmentDraft]=useState(''),[eventDraft,setEventDraft]=useState('');
  const [segmentId,setSegmentId]=useState('start');
  const draftRef=useRef({segments:segmentDraft,events:eventDraft});draftRef.current={segments:segmentDraft,events:eventDraft};
  useUnsaved('editor:longmap',io.busy||(loaded&&(dirty||segmentDraft!==JSON.stringify(doc.segments,null,2)||eventDraft!==JSON.stringify(doc.events,null,2))),'长地图');
  const originState=useRef(origin);originState.current=origin;
  const revision=useRef<string|null>(null),canvas=useRef<HTMLDivElement>(null),view=useRef<SceneRenderer|null>(null);
  const act=async(fn:()=>unknown|Promise<unknown>)=>{try{return await fn();}catch(e){onError(e instanceof Error?e.message:String(e));}};
  function install(next:LongMap,markDirty=true){current.current=next;setDoc(next);setDirty(markDirty);setSegmentDraft(JSON.stringify(next.segments,null,2));setEventDraft(JSON.stringify(next.events,null,2));return next;}
  function commit(value:LongMap){io.assertIdle();const next=plugin.schema.parse(value);const issues=plugin.validate(next,resourceRef.current);if(issues.length)throw new Error(issues.map(i=>i.message).join('\n'));history.current.commit(next);return install(next);}
  const [paths,setPaths]=useState<FileEntry[]>([]);
  const filename=useRef('');
  const lastKey='last-map:'+location.host;
  const endpoint=(file:string)=>'/maps/file?path='+encodeURIComponent(file);
  const draftChanged=()=>draftRef.current.segments!==JSON.stringify(current.current.segments,null,2)||draftRef.current.events!==JSON.stringify(current.current.events,null,2);
  function reset(next:LongMap,file:string,version:string|null){
    filename.current=file;revision.current=version;
    history.current=new DocumentHistory(next);install(next,false);
    setOrigin(0);setSelected(next.objects[0]?.id??'');setSegmentId(next.segments[0].id);setTool('select');
    setStatus(file?'已读取地图文件':'空白地图 · 保存后可从地图列表打开');
    if(file)sessionStorage.setItem(lastKey,file);else sessionStorage.removeItem(lastKey);
    return next;
  }
  async function open(file=filename.current){
    return io.run(async()=>{
      if(!file)throw new Error('请先选择已有地图');
      const data=await api<{content:string;revision:string}>(endpoint(file));
      return reset(plugin.deserialize(data.content),file,data.revision);
    });
  }
  function create(){
    io.assertIdle();
    return reset(plugin.create(),'',null);
  }
  async function save(as?:string){
    return io.run(async()=>{
      if(draftChanged())throw new Error('请先应用片段或事件草稿');
      const file=as||filename.current||current.current.id+'.level.json';
      if(!file.endsWith('.level.json'))throw new Error('地图文件名应以 .level.json 结尾');
      const version=file===filename.current?revision.current:null;
      const result=await api<{revision:string}>(endpoint(file),{method:'PUT',body:JSON.stringify({revision:version,content:plugin.serialize(current.current)})});
      filename.current=file;sessionStorage.setItem(lastKey,file);
      revision.current=result.revision;setDirty(false);setStatus('地图已保存');
      setPaths(await api<FileEntry[]>('/maps'));
      return {...result,path:file};
    });
  }
  function namedSave(as=false){
    if(filename.current&&!as)return save();
    const name=window.prompt('地图文件名',filename.current||current.current.name)?.trim();
    if(name)return save(name.endsWith('.level.json')?name:name+'.level.json');
  }
  function update(id:string,patch:Partial<LongMap['objects'][number]>){const next=structuredClone(current.current);const index=next.objects.findIndex(o=>o.id===id);if(index<0)throw new Error(`对象不存在：${id}`);next.objects[index]={...next.objects[index],...patch,id};return commit(next);}
  function place(x:number,track:string,objectKind=kind,prefab=asset){if(!prefab)throw new Error('请先在预制体编辑器创建资源');const next=structuredClone(current.current),id=crypto.randomUUID();next.objects.push({id,name:objectKind==='checkpoint'?'新检查点':'新对象',x:Math.max(0,Math.min(next.length,snap>0?Math.round(x/snap)*snap:x)),track,prefab,kind:objectKind,scale:.5});commit(next);setSelected(id);return id;}
  async function exportLua(){
    return io.run(async()=>{
      if(draftChanged())throw new Error('请先应用片段或事件草稿');
      const target=project??longMapProject;
      const source=plugin.exportLua(current.current,resourceRef.current,target);
      const name=(filename.current||current.current.id).split('/').pop()!.replace(/\.level\.json$/,'')+'.lua';
      if(!project||project.id.startsWith('ext-')){
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([source],{type:'text/plain'}));link.download=name;link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),1000);
        setStatus('已导出 '+name+(project?'':' · 使用模拟模板编号'));
        return {path:name};
      }
      const path='export/'+name;
      let old:string|null=null;
      try{old=(await readFile(target.id,path)).revision;}catch(e){if(!(e instanceof Error)||!e.message.includes('ENOENT'))throw e;}
      const result=await writeFile(target.id,path,source,old);
      setStatus('已导出 '+target.name+'/'+path);
      return {project:target.id,path,revision:result.revision};
    });
  }
  async function play(){
    const source=plugin.exportLua(current.current,resourceRef.current,longMapProject);
    await save();
    const preview={...longMapProject,id:'preview-'+current.current.id,name:current.current.name};
    await onPlay({project:preview,scripts:{'scripts/LongMap.lua':source}});
    return {project:preview.id};
  }
  useEffect(()=>{
    let disposed=false;
    void act(async()=>{
      const [list,maps]=await Promise.all([api<FileEntry[]>('/library'),api<FileEntry[]>('/maps')]);
      const prefabs:EditorResources['prefabs']={};
      for(const f of list){
        const data=await api<{content:string}>('/library/file?path='+encodeURIComponent(f.path));
        prefabs[f.path]=parsePrefab(data.content).prefab;
      }
      if(disposed)return;
      resourceRef.current={prefabs};setResources({prefabs});setAsset(list[0]?.path??'');setPaths(maps);
      const previous=maps.find(m=>m.path===sessionStorage.getItem(lastKey))??maps[0];
      if(previous){try{await open(previous.path);}catch(e){create();onError(String(e));}}
      else create();
      if(!disposed)setLoaded(true);
    });
    const renderer=new SceneRenderer();view.current=renderer;
    void renderer.init(canvas.current!).then(()=>{if(!disposed)setReady(true);}).catch(e=>onError(String(e)));
    return()=>{disposed=true;renderer.dispose();};
  },[]);
  function display(map:LongMap){const art=longMapArt(map,resourceRef.current);art.nodes[0].position[0]-=origin;return art;}
  useEffect(()=>{if(!ready||!loaded)return;try{const art=display(doc);view.current!.setCamera(zoom);view.current!.render(prefabSnapshot(art,1600,900,project?.primitiveCalibration?.bottomAlpha));const index=art.nodes.findIndex(n=>n.id===`object/${selected}`);const root=art.nodes.find(n=>n.parent===`object/${selected}`);view.current!.select(root?art.nodes.indexOf(root)+2:index+2);}catch(e){onError(String(e));}},[doc,resources,ready,loaded,selected,zoom,origin]);
  useLayoutEffect(()=>{if(!ready||!loaded)return;const el=canvas.current!;let drag:{before:LongMap;id?:string;x:number;origin:number;screenX:number}|null=null;
    const down=(e:PointerEvent)=>{if(io.pending.current)return;const p=view.current!.point(e.clientX,e.clientY);const mapX=p.x-200+originState.current;const track=[...current.current.tracks].sort((a,b)=>Math.abs(a.y-(p.y-450))-Math.abs(b.y-(p.y-450)))[0];
      if(tool==='place'||tool==='checkpoint'){void act(()=>place(mapX,track.id,tool==='checkpoint'?'checkpoint':kind));return;}
      if(tool==='pan'||e.button===1){drag={before:structuredClone(current.current),x:p.x,origin:originState.current,screenX:e.clientX};el.setPointerCapture(e.pointerId);return;}
      const hit=view.current!.hit(e.clientX,e.clientY);if(!hit)return;const art=display(current.current),n=art.nodes[hit.id-2];const object=current.current.objects.find(o=>n?.id===`object/${o.id}`||n?.id.startsWith(`object/${o.id}/`)||n?.id===`caption/${o.id}`);if(!object)return;setSelected(object.id);drag={before:structuredClone(current.current),id:object.id,x:p.x,origin:originState.current,screenX:e.clientX};el.setPointerCapture(e.pointerId);};
    const move=(e:PointerEvent)=>{if(io.pending.current||!drag)return;const p=view.current!.point(e.clientX,e.clientY);if(!drag.id){setOrigin(Math.max(0,Math.min(current.current.length,drag.origin-(p.x-drag.x))));return;}const next=structuredClone(drag.before),o=next.objects.find(o=>o.id===drag!.id)!;o.x=Math.max(0,Math.min(next.length,o.x+p.x-drag.x));if(snap>0)o.x=Math.round(o.x/snap)*snap;o.track=[...next.tracks].sort((a,b)=>Math.abs(a.y-(p.y-450))-Math.abs(b.y-(p.y-450)))[0].id;current.current=next;setDoc(next);};
    const up=()=>{if(!drag)return;const before=drag.before,id=drag.id;drag=null;if(id&&JSON.stringify(before)!==JSON.stringify(current.current)){history.current.value=before;commit(current.current);}};
    const wheel=(e:WheelEvent)=>{e.preventDefault();setZoom(z=>Math.max(.2,Math.min(5,z*(e.deltaY>0?.9:1.1))));};
    el.addEventListener('pointerdown',down);el.addEventListener('pointermove',move);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);el.addEventListener('wheel',wheel,{passive:false});return()=>{el.removeEventListener('pointerdown',down);el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up);el.removeEventListener('wheel',wheel);};
  },[ready,loaded,tool,kind,asset,snap]);
  useEffect(()=>{const cleanup=[registerCommand('editor.plugins',()=>editors.list()),registerCommand('map.document',()=>current.current),registerCommand('map.new',()=>{allowLeave(['editor:longmap'],false);return create();}),registerCommand('map.open',({path}={})=>open(path)),registerCommand('map.save',({path}={})=>save(path)),registerCommand('map.update',({id,patch})=>update(id,patch)),registerCommand('map.replace',({document})=>commit(document)),registerCommand('map.place',({x,track,kind,prefab})=>place(x,track,kind,prefab)),registerCommand('map.validate',()=>plugin.validate(current.current,resourceRef.current)),registerCommand('map.export',()=>exportLua()),registerCommand('map.play',play),registerCommand('map.undo',()=>{io.assertIdle();return install(history.current.undo());}),registerCommand('map.redo',()=>{io.assertIdle();return install(history.current.redo());}),registerCommand('map.capture',()=>view.current!.capture())];return()=>cleanup.forEach(f=>f());},[project,asset,kind,snap,onPlay]);
  const object=doc.objects.find(o=>o.id===selected);
  const segment=doc.segments.find(s=>s.id===segmentId)??doc.segments[0];
  const editSegment=(patch:Partial<LongMap['segments'][number]>)=>{const next=structuredClone(current.current);Object.assign(next.segments.find(s=>s.id===segment.id)!,patch);return commit(next);};
  const editEvent=(id:string,patch:Partial<LongMap['events'][number]>)=>{const next=structuredClone(current.current);Object.assign(next.events.find(e=>e.id===id)!,patch);return commit(next);};
  return <div className="prefab-editor"><div className="prefab-toolbar" inert={io.busy}><button disabled={!loaded} onClick={()=>{if(allowLeave(['editor:longmap'],true))create();}}>新建地图</button>
      <select aria-label="地图文件" disabled={!loaded} value={filename.current} onChange={e=>{
        if(allowLeave(['editor:longmap'],true))void act(()=>open(e.target.value));
      }}><option disabled value="">未保存的地图</option>{paths.map(f=><option key={f.path}>{f.path}</option>)}</select>
      <button disabled={!loaded} onClick={()=>void act(()=>namedSave(true))}>另存地图</button><button disabled={!loaded} className="primary" onClick={()=>void act(()=>namedSave())}>保存地图{dirty?' *':''}</button><button disabled={!loaded||!filename.current} onClick={()=>{if(allowLeave(['editor:longmap'],true))void act(()=>open());}}>重开地图</button><button disabled={!history.current.canUndo} onClick={()=>install(history.current.undo())}>撤销地图操作</button><button disabled={!history.current.canRedo} onClick={()=>install(history.current.redo())}>重做地图操作</button><button disabled={!loaded} onClick={()=>void act(()=>exportLua())}>导出地图 Lua</button><button disabled={!loaded} onClick={()=>void act(play)}>运行导出 Lua</button></div>
    <div className="map-timeline" inert={io.busy}><div className="map-timeline-title"><b>{doc.name}</b><span>{doc.length} 单位 · {distanceToTime(doc,doc.length).toFixed(2)} 秒</span></div><div className="map-segments">{doc.segments.map(s=><button key={s.id} style={{width:`${(s.end-s.start)/doc.length*100}%`}} onClick={()=>{setOrigin(s.start);setSegmentId(s.id);}} title={`${s.start}–${s.end} / ${s.speed}单位每秒`}>{s.name}<small>{distanceToTime(doc,s.start).toFixed(1)}s · {s.speed}/s</small></button>)}</div><input aria-label="地图浏览位置" type="range" min="0" max={doc.length} value={origin} onChange={e=>setOrigin(Number(e.target.value))}/><div className="map-ruler"><span>0 / 0s</span><span>视口起点 {origin.toFixed(0)} / {distanceToTime(doc,origin).toFixed(2)}s</span><span>{doc.length} / {distanceToTime(doc,doc.length).toFixed(2)}s</span></div></div>
    <div className="prefab-layout" inert={io.busy}><aside className="prefab-hierarchy"><div className="panel-title">工具与资源</div>{!asset&&<p className="empty-small">先在预制体编辑器保存资源，即可在地图上放置。</p>}<div className="art-tools">{plugin.tools.map(t=><button disabled={!ready||!loaded||(!asset&&(t.id==='place'||t.id==='checkpoint'))} className={tool===t.id?'primary':''} key={t.id} onClick={()=>setTool(t.id)}>{t.label}</button>)}</div><label className="snap-setting">资源<select aria-label="地图预制体" value={asset} onChange={e=>setAsset(e.target.value)}>{Object.keys(resources.prefabs).map(p=><option key={p}>{p}</option>)}</select></label><label className="snap-setting">用途<select aria-label="地图对象类型" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}>{['decoration','collectible','hazard','checkpoint'].map(k=><option key={k}>{k}</option>)}</select></label><label className="snap-setting">吸附<input type="number" min="0" value={snap} onChange={e=>setSnap(Number(e.target.value))}/></label><label className="snap-setting">缩放<input aria-label="地图缩放" type="number" min=".2" max="5" step=".1" value={zoom} onChange={e=>setZoom(Math.max(.2,Math.min(5,Number(e.target.value))))}/></label><div className="panel-title">地图对象 <span>{doc.objects.length}</span></div><ul className="art-tree">{doc.objects.map(o=><li key={o.id}><button className={selected===o.id?'selected':''} onClick={()=>{setSelected(o.id);setOrigin(Math.max(0,o.x-500));}}>{o.name} · {o.x}</button></li>)}</ul><p className="muted">滚轮缩放；平移工具拖动；放置工具点击轨道。试玩使用导出的同一份 Lua。</p></aside>
    <div className="prefab-canvas" ref={canvas}/><aside className="prefab-properties"><div className="panel-title">关卡内容</div><div className="properties"><label className="property-row">地图名称<input aria-label="地图名称" value={doc.name} onChange={e=>install({...current.current,name:e.target.value})}/></label>{object&&<><h3>{object.name}</h3><label className="property-row">名称<input aria-label="地图对象名称" value={object.name} onChange={e=>void act(()=>update(object.id,{name:e.target.value}))}/></label><label className="property-row">距离<input aria-label="地图对象距离" type="number" value={object.x} onChange={e=>void act(()=>update(object.id,{x:Number(e.target.value)}))}/></label><label className="property-row">轨道<select aria-label="地图对象轨道" value={object.track} onChange={e=>void act(()=>update(object.id,{track:e.target.value}))}>{doc.tracks.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label><label className="property-row">用途<select value={object.kind} onChange={e=>void act(()=>update(object.id,{kind:e.target.value as typeof object.kind}))}>{['decoration','collectible','hazard','checkpoint'].map(k=><option key={k}>{k}</option>)}</select></label><label className="property-row">比例<input type="number" min=".01" step=".05" value={object.scale} onChange={e=>void act(()=>update(object.id,{scale:Number(e.target.value)}))}/></label><button onClick={()=>void act(()=>{const next=structuredClone(current.current);next.objects=next.objects.filter(o=>o.id!==selected);commit(next);})}>删除地图对象</button></>}
    <details open><summary>节奏片段</summary><label className="property-row">片段<select aria-label="选择节奏片段" value={segment.id} onChange={e=>setSegmentId(e.target.value)}>{doc.segments.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label className="property-row">名称<input aria-label="节奏片段名称" value={segment.name} onChange={e=>void act(()=>editSegment({name:e.target.value}))}/></label><label className="property-row">速度（单位 / 秒）<input aria-label="节奏片段速度" type="number" min="1" value={segment.speed} onChange={e=>void act(()=>editSegment({speed:Number(e.target.value)}))}/></label><p className="muted">{segment.start}–{segment.end} · {((segment.end-segment.start)/segment.speed).toFixed(2)} 秒</p><button onClick={()=>void act(()=>{const next=structuredClone(current.current);const index=next.segments.findIndex(s=>s.id===segment.id),s=next.segments[index],mid=(s.start+s.end)/2;const id=crypto.randomUUID();next.segments.splice(index,1,{...s,end:mid},{...s,id,name:s.name+' 后半',start:mid});commit(next);setSegmentId(id);})}>拆分片段</button><details><summary>片段 JSON</summary><textarea aria-label="节奏片段数据" className="map-data" value={segmentDraft} onChange={e=>setSegmentDraft(e.target.value)}/><button onClick={()=>void act(()=>{const segments=JSON.parse(segmentDraft);commit({...current.current,segments,length:Math.max(...segments.map((s:{end:number})=>s.end))});})}>应用节奏片段</button></details></details>
    <details><summary>事件轨道</summary>{doc.events.map(event=><div key={event.id} className="map-event"><label className="property-row">距离<input aria-label={`事件距离 ${event.id}`} type="number" value={event.x} onChange={e=>void act(()=>editEvent(event.id,{x:Number(e.target.value)}))}/></label><label className="property-row">事件<select value={event.type} onChange={e=>void act(()=>editEvent(event.id,{type:e.target.value as typeof event.type}))}><option value="message">消息</option><option value="score">分数</option></select></label>{event.type==='message'?<label className="property-row">消息<input value={event.message} onChange={e=>void act(()=>editEvent(event.id,{message:e.target.value}))}/></label>:<label className="property-row">分数变化<input type="number" value={event.value} onChange={e=>void act(()=>editEvent(event.id,{value:Number(e.target.value)}))}/></label>}<button onClick={()=>void act(()=>commit({...current.current,events:current.current.events.filter(e=>e.id!==event.id)}))}>删除事件</button></div>)}<button onClick={()=>void act(()=>commit({...current.current,events:[...current.current.events,{id:crypto.randomUUID(),x:origin,type:'message',message:'新事件',value:0}]}))}>添加事件</button><details><summary>事件 JSON</summary><textarea aria-label="事件轨道数据" className="map-data" value={eventDraft} onChange={e=>setEventDraft(e.target.value)}/><button onClick={()=>void act(()=>commit({...current.current,events:JSON.parse(eventDraft)}))}>应用事件轨道</button></details></details>
    <details><summary>轨道设置</summary>{doc.tracks.map((t,index)=><label className="property-row" key={t.id}>{t.name} Y<input type="number" value={t.y} onChange={e=>void act(()=>{const next=structuredClone(current.current);next.tracks[index].y=Number(e.target.value);commit(next);})}/></label>)}<button disabled={doc.tracks.length>=8} onClick={()=>void act(()=>commit({...current.current,tracks:[...current.current.tracks,{id:crypto.randomUUID(),name:'新轨道',y:270}]}))}>添加轨道</button></details></div></aside></div><div className="prefab-status">{status}<span>{filename.current||'未保存'} · 插件 {longMapPlugin.id}</span></div></div>;
}


