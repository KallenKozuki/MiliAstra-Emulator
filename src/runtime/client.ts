import type { RuntimeBundle, RuntimeInput, RuntimeSnapshot } from './types';
import { mergeSnapshot } from './snapshot';
import type {RuntimeTiming} from './performance';
export interface WorkerResult {snapshot:RuntimeSnapshot;diagnostics:string[];value?:unknown;timing?:RuntimeTiming}
export class RuntimeClient {
  private worker:Worker;
  private serial=0;
  private snapshot?:RuntimeSnapshot;
  private pending=new Map<number,{resolve:(v:WorkerResult)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>;started:number}>();
  constructor(){this.worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});this.worker.onmessage=e=>{
    const task=this.pending.get(e.data.id);if(!task)return;clearTimeout(task.timer);this.pending.delete(e.data.id);
    if(e.data.ok){const arrived=performance.now();this.snapshot=mergeSnapshot(this.snapshot,e.data.delta);task.resolve({...e.data,snapshot:this.snapshot,timing:{...e.data.timing,roundTripMs:arrived-task.started,mergeMs:performance.now()-arrived}});}else task.reject(new Error(e.data.error));
  };this.worker.onerror=e=>this.dispose(new Error(e.message));}
  command(type:string,payload:unknown={},timeout=8000):Promise<WorkerResult>{
    const id=++this.serial;return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>this.dispose(new Error('Lua 执行超时，Worker 已停止；重新加载可恢复')),timeout);
      this.pending.set(id,{resolve,reject,timer,started:performance.now()});this.worker.postMessage({id,type,payload});
    });
  }
  load(bundle:RuntimeBundle){this.snapshot=undefined;return this.command('load',bundle);}
  step(count=1,dt=1/60){return this.command('step',{count,dt});}
  input(event:RuntimeInput){return this.command('input',event);}
  dispose(error=new Error('运行时已关闭')){this.worker.terminate();for(const task of this.pending.values()){clearTimeout(task.timer);task.reject(error);}this.pending.clear();}
}
