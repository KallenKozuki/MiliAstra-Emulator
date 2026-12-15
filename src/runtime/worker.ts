import bootstrap from './bootstrap.lua?raw';
import { MiliastraRuntime } from './runtime';
import type { RuntimeBundle, RuntimeInput } from './types';
let runtime:MiliastraRuntime|undefined;
let queue=Promise.resolve();
self.onmessage=event=>{queue=queue.then(async()=>{
  const {id,type,payload}=event.data;
  const started=performance.now();
  try{
    if(type==='load'){
      runtime?.close();runtime=undefined;
      const wasm=await fetch('/assets/lua-5.3.6.wasm').then(r=>{if(!r.ok)throw new Error('Lua WASM资源缺失');return r.arrayBuffer();});
      runtime=await MiliastraRuntime.create(payload as RuntimeBundle,bootstrap,wasm);
    }
    if(!runtime)throw new Error('尚未加载项目');
    if(type==='step')runtime.step(payload.count,payload.dt);
    if(type==='input')runtime.input(payload as RuntimeInput);
    let value:unknown;
    if(type==='invoke')value=runtime.invoke(payload.path,payload.method,payload.args);
    const executed=performance.now();runtime.snapshot();
    self.postMessage({id,ok:true,delta:runtime.lastDelta,diagnostics:runtime.diagnostics,value,timing:{kind:type,executeMs:executed-started,snapshotMs:performance.now()-executed}});
  }catch(e){self.postMessage({id,ok:false,error:e instanceof Error?e.message:String(e)});}
}).catch(e=>self.postMessage({id:event.data.id,ok:false,error:String(e)}));};
