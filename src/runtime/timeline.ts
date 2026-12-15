import type { RuntimeInput, RuntimeSnapshot } from './types';
import type { WorkerResult } from './client';

type NodePath = { name:string; ordinal:number }[];
export type TimelineAction =
  | {kind:'step';frame:number;count:number;dt:number}
  | {kind:'input';frame:number;input:RuntimeInput;targetPath?:NodePath}
  | {kind:'invoke';frame:number;path:string;method:string;args:unknown[]};
export interface Recording {
  version:1;projectId:string;seed:number;aspect:string;frame:number;actions:TimelineAction[];
  events:{frame:number;input:RuntimeInput}[];
}
interface Transport {command(type:string,payload?:unknown):Promise<WorkerResult>}

function nodePath(snapshot:RuntimeSnapshot,id:number):NodePath {
  const result:NodePath=[];let node=snapshot.nodes.find(n=>n.id===id);
  if(!node)throw new Error(`输入目标 #${id} 已不存在`);
  while(node){
    const siblings=snapshot.nodes.filter(n=>n.parent===node!.parent&&n.name===node!.name);
    result.unshift({name:node.name,ordinal:siblings.findIndex(n=>n.id===node!.id)});
    node=snapshot.nodes.find(n=>n.id===node!.parent);
  }
  return result;
}
function resolvePath(snapshot:RuntimeSnapshot,path:NodePath){
  let parent:number|null=null;
  for(const part of path){
    const node=snapshot.nodes.filter(n=>n.parent===parent&&n.name===part.name)[part.ordinal];
    if(!node)throw new Error(`重放目标已改变：${path.map(p=>p.name).join('/')}`);
    parent=node.id;
  }
  return parent??undefined;
}

/** All clock advances and inputs pass through this queue, including mouse events.
 * Recording the frame inside the queue prevents inputs being stamped before an
 * outstanding animation tick. React state is never used as the simulation clock.
 */
export class RuntimeTimeline {
  private queue:Promise<unknown>=Promise.resolve();
  private actions:TimelineAction[]=[];
  private closed=false;
  snapshot:RuntimeSnapshot;
  constructor(private transport:Transport,initial:RuntimeSnapshot,private metadata:{projectId:string;seed:number;aspect:string},private publish:(result:WorkerResult)=>void){this.snapshot=initial;}
  close(){this.closed=true;}
  private enqueue<T>(job:()=>Promise<T>):Promise<T>{
    const next=this.queue.then(()=>{if(this.closed)throw new Error('运行时已更换');return job();});
    this.queue=next.catch(()=>{});return next;
  }
  private async execute(type:string,payload:unknown){
    if(type==='input'){
      const started=performance.now(),input=payload as RuntimeInput;
      // EMU_INPUT only calls listeners on this exact cursor target. Keep the
      // recording, but avoid a Worker round trip for an event with no listener.
      // Check inside the queue: an earlier Down can install a later Up listener.
      if(!input.key&&!this.snapshot.nodes.find(n=>n.id===input.target)?.events.includes(input.type)){
        return{snapshot:this.snapshot,diagnostics:this.snapshot.diagnostics??[],timing:{kind:'input',executeMs:0,snapshotMs:0,roundTripMs:performance.now()-started,mergeMs:0}};
      }
    }
    const result=await this.transport.command(type,payload);
    if(this.closed)throw new Error('运行时已更换');
    this.snapshot=result.snapshot;return result;
  }
  private append(action:TimelineAction){
    const last=this.actions.at(-1);
    if(last?.kind==='step'&&action.kind==='step'&&last.dt===action.dt&&last.frame+last.count===action.frame)last.count+=action.count;
    else this.actions.push(structuredClone(action));
  }
  barrier(){return this.enqueue(async()=>this.snapshot);}
  recording():Recording{return{version:1,...this.metadata,frame:this.snapshot.frame,actions:structuredClone(this.actions),events:this.actions.filter(a=>a.kind==='input').map(a=>({frame:a.frame,input:structuredClone(a.input)}))};}
  step(count=1,dt=1/60){return this.enqueue(async()=>{
    const frame=this.snapshot.frame,result=await this.execute('step',{count,dt});
    if(count>0)this.append({kind:'step',frame,count,dt});this.publish(result);return result;
  });}
  input(input:RuntimeInput){const copy=structuredClone(input);return this.enqueue(async()=>{
    const action:TimelineAction={kind:'input',frame:this.snapshot.frame,input:copy};
    if(copy.target!==undefined)action.targetPath=nodePath(this.snapshot,copy.target);
    const result=await this.execute('input',copy);this.append(action);this.publish(result);return result;
  });}
  invoke(data:{path:string;method:string;args?:unknown[]}){const copy=structuredClone(data);return this.enqueue(async()=>{
    const action:TimelineAction={kind:'invoke',frame:this.snapshot.frame,path:copy.path,method:copy.method,args:copy.args??[]};
    const result=await this.execute('invoke',copy);this.append(action);this.publish(result);return result;
  });}
  replay(recording:Recording,targetFrame=recording.frame){return this.enqueue(async()=>{
    if(this.snapshot.frame!==0||this.actions.length)throw new Error('重放必须从新建运行时开始');
    validateRecording(recording,targetFrame);
    if(recording.projectId!==this.metadata.projectId)throw new Error('录制所属项目不匹配');
    let result:WorkerResult|undefined;
    for(const action of recording.actions){
      if(action.frame>targetFrame)break;
      if(action.frame!==this.snapshot.frame)throw new Error(`录制帧不连续：期望 ${this.snapshot.frame}，收到 ${action.frame}`);
      if(action.kind==='step'){
        const count=Math.min(action.count,targetFrame-action.frame);
        for(let remaining=count;remaining>0;){const batch=Math.min(600,remaining);result=await this.execute('step',{count:batch,dt:action.dt});remaining-=batch;}
        if(count)this.append({...action,count});
        if(count<action.count)break;
      }else if(action.kind==='input'){
        const input={...action.input};if(action.targetPath)input.target=resolvePath(this.snapshot,action.targetPath);
        result=await this.execute('input',input);this.append({...action,input});
      }else{result=await this.execute('invoke',action);this.append(action);}
    }
    if(this.snapshot.frame!==targetFrame)throw new Error('录制缺少目标帧之前的时间步');
    if(result)this.publish(result);return this.snapshot;
  });}
}

export function validateRecording(recording:Recording,targetFrame=recording?.frame){
  if(!recording||recording.version!==1||!Array.isArray(recording.actions)||recording.actions.length>200000||!Number.isInteger(recording.seed)||!['16:9','21:9'].includes(recording.aspect))throw new Error('无效录制格式');
  if(!Number.isInteger(targetFrame)||targetFrame<0||targetFrame>recording.frame||recording.frame>1000000)throw new Error('无效重放目标帧');
  let frame=0;
  for(const action of recording.actions){
    if(action.frame!==frame)throw new Error('录制动作帧不连续');
    if(action.kind==='step'){
      if(!Number.isInteger(action.count)||action.count<=0||!Number.isFinite(action.dt)||action.dt<=0||action.dt>1)throw new Error('录制包含无效时间步');
      frame+=action.count;
    }else if(action.kind==='input'){
      if(!action.input||typeof action.input.type!=='string')throw new Error('录制包含无效输入');
      if(action.targetPath&&(!Array.isArray(action.targetPath)||!action.targetPath.length||action.targetPath.some(p=>typeof p.name!=='string'||!Number.isInteger(p.ordinal)||p.ordinal<0)))throw new Error('录制包含无效控件路径');
    }else if(action.kind!=='invoke'||typeof action.path!=='string'||typeof action.method!=='string'||!Array.isArray(action.args))throw new Error('未知录制动作');
  }
  if(frame!==recording.frame)throw new Error('录制结束帧不匹配');
}
