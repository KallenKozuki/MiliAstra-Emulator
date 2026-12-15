import { useEffect, useRef, useState } from 'react';
import type { LoadedProject } from './shared/project';
import { api, watchFiles,readFile,writeFile } from './api';
import { keyboardEvent,gamepadKeys,keyTransitions } from './runtime/input';
import { RuntimeInspector } from './RuntimeInspector';
import { RuntimeTimeline, validateRecording, type Recording } from './runtime/timeline';
import { RuntimeClient } from './runtime/client';
import { RuntimePerformance } from './runtime/performance';
import { SceneRenderer } from './render/scene';
import type { RuntimeBundle, RuntimeSnapshot, RuntimeInput } from './runtime/types';
import type { WorkerResult } from './runtime/client';
import { registerCommand } from './commands';
import { extractPrefab, type Prefab } from './editor/prefab';

export function RuntimePanel({memory,onExternalLoad,external=false,projectId,onError,onExtract,onSource,active=true}:{memory?:RuntimeBundle;onExternalLoad?:(data:LoadedProject)=>void;external?:boolean;projectId:string;onError:(s:string)=>void;onExtract:(doc:Prefab)=>void;onSource:(path:string,line:number)=>void;active?:boolean}){
  const mount=useRef<HTMLDivElement>(null);const client=useRef<RuntimeClient|null>(null);const renderer=useRef<SceneRenderer|null>(null);
  const [snapshot,setSnapshot]=useState<RuntimeSnapshot|null>(null);const [playing,setPlaying]=useState(false);const [ready,setReady]=useState(false);const [hits,setHits]=useState(false);const [rate,setRate]=useState(1);const [seed,setSeed]=useState(42);const [aspect,setAspect]=useState('16:9');const [ms,setMs]=useState(0);const [selected,setSelected]=useState<number>();const [inspect,setInspect]=useState(false);
  const generation=useRef(0);const busy=useRef(false);const latest=useRef<RuntimeSnapshot|null>(null);
  const metrics=useRef(new RuntimePerformance());
  const timeline=useRef<RuntimeTimeline|null>(null);const playingNow=useRef(false);const readyNow=useRef(false);
  const changeSequence=useRef(0);
  const [fileChanged,setFileChanged]=useState(false);const [replaying,setReplaying]=useState(false);const replayingNow=useRef(false);const everShown=useRef(false);
  const setRun=(value:boolean)=>{playingNow.current=value;setPlaying(value);};
  const report=(e:unknown)=>{setRun(false);onError(e instanceof Error?e.message:String(e));};
  const receive=(result:WorkerResult)=>{const started=performance.now();latest.current=result.snapshot;renderer.current?.render(result.snapshot);if(mount.current)mount.current.style.cursor=result.snapshot.nodes.some(n=>n.kind==='container'&&n.active&&n.showCursor)?'default':'none';if(result.timing)metrics.current.record(result.snapshot.frame,result.timing,performance.now()-started);if(!playingNow.current)setSnapshot(result.snapshot);};
  // Diagnostics need fresh values, not a React tree reconciliation every game frame.
  useEffect(()=>{if(!playing){setSnapshot(latest.current);return;}const timer=window.setInterval(()=>setSnapshot(latest.current),100);return()=>clearInterval(timer);},[playing]);
  const act=async(type:string,payload:any={})=>{
    if(replayingNow.current)throw new Error('正在重放，请等待完成');
    const current=timeline.current;if(!current)throw new Error('运行时未就绪');
    try{return type==='step'?await current.step(payload.count??1,payload.dt??1/60):type==='input'?await current.input(payload):await current.invoke(payload);}catch(e){report(e);throw e;}
  };
  const pause=async()=>{setRun(false);return await timeline.current?.barrier();};
  async function load(autoPlay=true,options:{seed?:number;aspect?:string}={}){
    setRun(false);readyNow.current=false;setReady(false);metrics.current.reset();const gen=++generation.current;
    timeline.current?.close();timeline.current=null;client.current?.dispose();const runtime=new RuntimeClient();client.current=runtime;
    pointer.current.clear();hovered.current=undefined;setSelected(undefined);renderer.current?.select(undefined);
    const actualSeed=options.seed??seed,actualAspect=options.aspect??aspect;
    if(!Number.isSafeInteger(actualSeed))throw new Error('随机种子必须为安全整数');
    const loadingSequence=changeSequence.current;
    const start=performance.now();
    try{
      const bundle:RuntimeBundle & Partial<LoadedProject>=memory?structuredClone(memory):await api<RuntimeBundle & LoadedProject>(`/projects/${projectId}/bundle`);
      if(gen!==generation.current)throw new Error('运行时已更换');
      if(bundle.external&&bundle.files&&bundle.revision){
        const {project,files,revision,external}=bundle;
        onExternalLoad?.({project,files,revision,external});
        bundle.project={...project,canvas:{...project.canvas}};
      }
      bundle.project.seed=actualSeed;
      if(actualAspect==='21:9')bundle.project.canvas.width=bundle.project.canvas.height*21/9;
      const result=await runtime.load(bundle);if(gen!==generation.current)throw new Error('运行时已更换');
      timeline.current=new RuntimeTimeline(runtime,result.snapshot,{projectId,seed:actualSeed,aspect:actualAspect},r=>{if(gen===generation.current)receive(r);});
      receive(result);setMs(performance.now()-start);readyNow.current=true;setReady(true);if(loadingSequence===changeSequence.current)setFileChanged(false);setRun(autoPlay);return result.snapshot;
    }catch(e){if(gen===generation.current)report(e);throw e;}
  }
  async function replay(recording:Recording,targetFrame=recording.frame){
    if(replayingNow.current)throw new Error('正在重放，请等待完成');
    validateRecording(recording,targetFrame);if(recording.projectId!==projectId)throw new Error('录制所属项目不匹配');
    await pause();replayingNow.current=true;setReplaying(true);setSeed(recording.seed);setAspect(recording.aspect);
    try{await load(false,{seed:recording.seed,aspect:recording.aspect});return await timeline.current!.replay(recording,targetFrame);}
    catch(e){report(e);throw e;}finally{replayingNow.current=false;setReplaying(false);}
  }
  async function reloadReplay(){await pause();const recording=timeline.current!.recording();return replay(recording);}
  useEffect(()=>{const view=new SceneRenderer();renderer.current=view;let disposed=false;view.init(mount.current!).then(()=>{if(!disposed)void load(active).catch(()=>{});}).catch(report);
    return()=>{disposed=true;playingNow.current=false;readyNow.current=false;++generation.current;timeline.current?.close();client.current?.dispose();view.dispose();renderer.current=null;};
  },[projectId]);
  useEffect(()=>{if(!active)void pause();else if(ready&&!everShown.current){everShown.current=true;setRun(true);}},[active,ready]);
  const choose=(id:number)=>{setSnapshot(latest.current);setSelected(id);renderer.current?.select(id);};
  const preference='reload:'+projectId;
  const [policy,setPolicy]=useState(()=>external?localStorage.getItem(preference)??'ask':'ask');
  const [change,setChange]=useState(0);
  useEffect(()=>watchFiles(e=>{
    if(policy==='manual'||!e.path.startsWith(projectId+'/')||!/(\.lua|\/project\.json)$/i.test(e.path))return;
    changeSequence.current++;setFileChanged(true);
    setChange(n=>n+1);
  }),[projectId,policy]);
  const refresh=useRef(()=>{});
  refresh.current=()=>{if(!replayingNow.current)void load(playingNow.current||!readyNow.current).catch(()=>{});};
  useEffect(()=>{
    if(!change||policy!=='auto'||!active||replaying||!fileChanged)return;
    const timer=setTimeout(()=>refresh.current(),250);
    return ()=>clearTimeout(timer);
  },[change,policy,active,replaying,fileChanged]);
  useEffect(()=>{if(!playing||!ready)return;let stopped=false;let timer:number;let next=performance.now();
    const tick=async()=>{if(stopped||!playingNow.current)return;if(!busy.current){busy.current=true;try{await act('step',{count:rate,dt:1/60});}catch{}finally{busy.current=false;}}if(stopped||!playingNow.current)return;next+=1000/60;timer=window.setTimeout(tick,Math.max(0,next-performance.now()));};void tick();return()=>{stopped=true;clearTimeout(timer);};
  },[playing,ready,rate]);
  useEffect(()=>{renderer.current?.showHits(hits);},[hits]);
  const mouseKey=(key:string)=>{if(latest.current?.keyListeners?.includes(key))send({type:'key',key});};
  const send=(input:RuntimeInput)=>{if(!readyNow.current||replayingNow.current)return;void act('input',input).catch(()=>{});};
  useEffect(()=>{
    if(!ready)return;
    const cleanups=[
      registerCommand('runtime.performance',({reset=false}={})=>{if(reset)metrics.current.reset();return metrics.current.report();}),
      registerCommand('runtime.query',async({name='',kind,active:onlyActive}:{name?:string;kind?:string;active?:boolean}={})=>{await timeline.current!.barrier();return latest.current!.nodes.filter(n=>n.name.includes(name)&&(!kind||n.kind===kind)&&(onlyActive===undefined||n.active===onlyActive));}),
      registerCommand('runtime.logs',async()=>{await timeline.current!.barrier();return{logs:latest.current!.logs,signals:latest.current!.signals,templateDiagnostics:latest.current!.diagnostics,diagnostics:latest.current!.logs.filter(l=>['unsupported','error','asset','mock','approximate','warning'].includes(l.kind))};}),
      registerCommand('runtime.saveRecording',async({path='replays/last.replay.json'}={})=>{if(memory)throw new Error('内存预览请使用 runtime.recording 取得记录');await pause();let revision:string|null=null;try{revision=(await readFile(projectId,path)).revision;}catch(e){if(!(e instanceof Error)||!e.message.includes('ENOENT'))throw e;}const recording=timeline.current!.recording();const result=await writeFile(projectId,path,JSON.stringify(recording,null,2),revision);return{path,...result};}),
      registerCommand('runtime.replayFile',async({path='replays/last.replay.json',targetFrame}={})=>memory?Promise.reject(new Error('内存预览请使用 runtime.replay')):replay(JSON.parse((await readFile(projectId,path)).content),targetFrame)),
      registerCommand('runtime.snapshot',async()=>{await timeline.current!.barrier();return latest.current;}),
      registerCommand('runtime.pause',async()=>({frame:(await pause())?.frame})),
      registerCommand('runtime.play',()=>{if(replayingNow.current)throw new Error('正在重放，请等待完成');setRun(true);return{frame:latest.current?.frame};}),
      registerCommand('runtime.step',async({count=1,dt=1/60})=>{await pause();return(await act('step',{count,dt})).snapshot;}),
      registerCommand('runtime.input',async(input:RuntimeInput)=>(await act('input',input)).snapshot),
      registerCommand('runtime.invoke',async(args)=>{await pause();return(await act('invoke',args)).value;}),
      registerCommand('runtime.capture',async()=>{await timeline.current!.barrier();return renderer.current!.capture();}),
      registerCommand('runtime.locate',({id})=>renderer.current!.locate(id)),
      registerCommand('runtime.screenPoint',({x,y})=>renderer.current!.screenPoint(x,y)),
      registerCommand('runtime.hit',({x,y,inspect=false})=>renderer.current!.hit(x,y,inspect)??null),
      registerCommand('runtime.extract',({ids})=>{const doc=extractPrefab(latest.current!,ids,projectId);onExtract(doc);return doc;}),
      registerCommand('runtime.select',({id})=>{choose(id);return latest.current?.nodes.find(n=>n.id===id);}),
      registerCommand('runtime.recording',async()=>{await timeline.current!.barrier();return timeline.current!.recording();}),
      registerCommand('runtime.reload',({seed:nextSeed,aspect:nextAspect}={})=>load(false,{seed:nextSeed,aspect:nextAspect})),
      registerCommand('runtime.reloadReplay',reloadReplay),
      registerCommand('runtime.replay',({recording,targetFrame}:{recording:Recording;targetFrame?:number})=>replay(recording,targetFrame)),
    ];return()=>cleanups.forEach(fn=>fn());
  },[ready,projectId,seed,aspect]);
  const pointer=useRef(new Map<number,{target:number;x:number;y:number;px:number;py:number;dragged:boolean;touchId:number}>());const hovered=useRef<number|undefined>(undefined);
  useEffect(()=>{const el=mount.current!;
    const down=(e:PointerEvent)=>{if(!ready||!active)return;el.focus();if(!inspect&&e.pointerType==='mouse'&&(e.button===0||e.button===2))mouseKey(e.button===0?'KeyboardNormalAttackKeyDown':'KeyboardSprintKeyDown');const view=renderer.current!;const n=view.hit(e.clientX,e.clientY,inspect);setSelected(n?.id);view.select(n?.id);if(inspect||!n)return;const p=view.point(e.clientX,e.clientY);const touchId=e.pointerType==='touch'?e.pointerId:0;pointer.current.set(e.pointerId,{target:n.id,x:p.x,y:p.y,px:p.x,py:p.y,dragged:false,touchId});el.setPointerCapture(e.pointerId);send({type:'CursorDown',target:n.id,x:p.x,y:p.y,touchId});};
    const move=(e:PointerEvent)=>{if(!ready||inspect)return;const view=renderer.current!;const p=view.point(e.clientX,e.clientY),n=view.hit(e.clientX,e.clientY);if(n?.id!==hovered.current){if(hovered.current)send({type:'CursorExit',target:hovered.current,x:p.x,y:p.y});if(n)send({type:'CursorEnter',target:n.id,x:p.x,y:p.y});hovered.current=n?.id;}
      const press=pointer.current.get(e.pointerId);if(press){press.dragged ||= Math.hypot(p.x-press.px,p.y-press.py)>4;if(press.dragged)send({type:'CursorDrag',target:press.target,x:p.x,y:p.y,dx:p.x-press.x,dy:p.y-press.y,pressX:press.px,pressY:press.py,dragging:true,touchId:press.touchId});press.x=p.x;press.y=p.y;}};
    const up=(e:PointerEvent)=>{if(e.pointerType==='mouse'&&(e.button===0||e.button===2))mouseKey(e.button===0?'KeyboardNormalAttackKeyUp':'KeyboardSprintKeyUp');const press=pointer.current.get(e.pointerId);if(!press)return;pointer.current.delete(e.pointerId);const p=renderer.current!.point(e.clientX,e.clientY);send({type:'CursorUp',target:press.target,x:p.x,y:p.y,pressX:press.px,pressY:press.py,dragging:press.dragged,touchId:press.touchId});if(press.dragged)send({type:'CursorEndDrag',target:press.target,x:p.x,y:p.y,dragging:true,touchId:press.touchId});else if(e.type!=='pointercancel'&&renderer.current!.hit(e.clientX,e.clientY)?.id===press.target)send({type:'CursorClick',target:press.target,x:p.x,y:p.y,touchId:press.touchId});};
    const held=new Map<string,string>();let padKeys=new Set<string>();
    const key=(e:KeyboardEvent)=>{if(!active||e.repeat)return;const event=keyboardEvent(e.code,e.type==='keydown');if(event){e.preventDefault();if(e.type==='keydown')held.set(e.code,event.replace(/Down$/,''));else held.delete(e.code);send({type:'key',key:event});}};
    const release=()=>{for(const key of held.values())send({type:'key',key:key+'Up'});held.clear();for(const key of padKeys)send({type:'key',key:key+'Up'});padKeys.clear();};
    const poll=window.setInterval(()=>{if(!active||!ready||document.activeElement!==el)return;const next=new Set<string>();for(const pad of navigator.getGamepads?.()??[])if(pad&&pad.mapping==='standard')for(const key of gamepadKeys(pad.buttons))next.add(key);for(const key of keyTransitions(padKeys,next))send({type:'key',key});padKeys=next;},16);
    el.addEventListener('blur',release);
    el.addEventListener('pointerdown',down);el.addEventListener('pointermove',move);el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);el.addEventListener('keydown',key);el.addEventListener('keyup',key);
    return()=>{clearInterval(poll);release();el.removeEventListener('blur',release);el.removeEventListener('pointerdown',down);el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',up);el.removeEventListener('pointercancel',up);el.removeEventListener('keydown',key);el.removeEventListener('keyup',key);};
  },[ready,inspect,active]);
  const selectedNode=snapshot?.nodes.find(n=>n.id===selected);
  return <div className="runtime"><div className="runtime-toolbar"><button className="primary" disabled={!ready||replaying} onClick={()=>playing?void pause():setRun(true)}>{playing?'Ⅱ 暂停':'▶ 运行'}</button><button disabled={!ready||playing||replaying} onClick={()=>void act('step',{count:1,dt:1/60}).catch(()=>{})}>单帧</button><button disabled={replaying} onClick={()=>void load().catch(()=>{})}>重新加载</button><button disabled={!ready||replaying} onClick={()=>void reloadReplay().catch(()=>{})}>{replaying?'重放中…':'重载并重放'}</button>{external&&<select aria-label="外部变更策略" value={policy} onChange={e=>{
    const value=e.target.value;setPolicy(value);localStorage.setItem(preference,value);
    if(value==='manual')setFileChanged(false);
  }}><option value="ask">变更时提示</option><option value="auto">自动重载</option><option value="manual">手动重载</option></select>}{fileChanged&&<span className="unsaved">脚本已变化，可重载并返回当前帧</span>}<select aria-label="运行倍速" value={rate} onChange={e=>setRate(Number(e.target.value))}><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option></select><select aria-label="画布比例" value={aspect} onChange={e=>setAspect(e.target.value)}><option>16:9</option><option>21:9</option></select><label>种子<input aria-label="随机种子" type="number" value={seed} onChange={e=>setSeed(Number(e.target.value))}/></label><label><input type="checkbox" checked={hits} onChange={e=>setHits(e.target.checked)}/>命中区</label><label><input type="checkbox" checked={inspect} onChange={e=>setInspect(e.target.checked)}/>检查</label><button disabled={!selectedNode} onClick={()=>onExtract(extractPrefab(latest.current!,[selected!],projectId))}>提取美术预制体</button></div><div className="runtime-stage" ref={mount} tabIndex={0}/><div className="runtime-stats"><span>{ready?'运行时已载入':'正在创建 Lua 5.3.6 运行时…'}</span><span>{snapshot?.nodes.length??0} 控件 · 帧 {snapshot?.frame??0} · 载入 {ms.toFixed(0)} ms</span></div><div className="runtime-bottom"><section><h3>运行日志 <span>{snapshot?.errors??0} 错误</span></h3><div className="runtime-logs">{snapshot?.diagnostics?.map((d,i)=><div key={"template-"+i} className="log-unsupported">模板配置：{d}</div>)}{snapshot?.logs.slice(-45).map((l,i)=><div key={i} className={`log-${l.kind}`}><small>{l.frame} · {l.kind}</small> {l.message}</div>)}</div></section><RuntimeInspector snapshot={snapshot} selected={selected} onSelect={choose} onSource={(path,line)=>{void pause().then(()=>onSource(path,line));}}/></div></div>;
}

