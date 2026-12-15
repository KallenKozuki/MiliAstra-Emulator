import { LuaEngine } from 'rainsi-lua';
import { imageAssets } from '../shared/assets';
import { templateHandles, transformTemplates, type SourceChange } from './transform';
import { mergeSnapshot,type SnapshotDelta } from './snapshot';
import type { RuntimeBundle, RuntimeInput, RuntimeSnapshot } from './types';

export class MiliastraRuntime {
  transformations:Record<string,SourceChange[]>={};
  diagnostics:string[]=[];
  lastDelta!:SnapshotDelta;
  private lastSnapshot?:RuntimeSnapshot;
  private constructor(private engine:LuaEngine){}
  static async create(bundle:RuntimeBundle,bootstrap:string,wasmSource?:Uint8Array|ArrayBuffer){
    const engine=await LuaEngine.create({version:'5.3.6',wasmSource});
    const runtime=new MiliastraRuntime(engine);
    try{
      engine.set('EMU_IMAGE_IDS',imageAssets.map(asset=>asset.id));
      runtime.run(bootstrap);
      const scripts:Record<string,string>={};
      for(const [file,source]of Object.entries(bundle.scripts)){
        const transformed=transformTemplates(source,bundle.project);scripts[file]=transformed.code;runtime.transformations[file]=transformed.changes;runtime.diagnostics.push(...transformed.diagnostics.map(d=>`${file}: ${d}`));
      }
      engine.set('EMU_SPEC',{...bundle.project,templates:templateHandles(bundle.project)});
      engine.set('EMU_SOURCES',scripts);
      runtime.run('EMU_BOOT(EMU_SPEC, EMU_SOURCES); EMU_SPEC=nil; EMU_SOURCES=nil');
      return runtime;
    }catch(e){engine.close();throw e;}
  }
  private run(code:string){const result=this.engine.run(code);if(!result.ok)throw new Error(result.error);return result.values[0];}
  step(count=1,dt=1/60){if(!Number.isInteger(count)||count<0||count>600||!Number.isFinite(dt)||dt<=0||dt>1)throw new Error('无效时间步');this.run(`EMU_STEP(${count},${dt})`);}
  input(input:RuntimeInput){this.engine.set('EMU_EVENT',input);this.run('EMU_INPUT(EMU_EVENT); EMU_EVENT=nil');}
  invoke(path:string,method:string,args:unknown[]=[]){this.engine.set('EMU_CALL',{path,method,args} as never);return this.run('return EMU_INVOKE(EMU_CALL.path, EMU_CALL.method, EMU_CALL.args)');}
  snapshot():RuntimeSnapshot{
    const result=this.run('return EMU_SNAPSHOT(true)') as SnapshotDelta;
    result.removed=Array.isArray(result.removed)?result.removed:[];
    result.diagnostics=[...this.diagnostics];
    result.keyListeners=Array.isArray(result.keyListeners)?result.keyListeners:[];
    // The bridge represents empty Lua tables as objects, normalize array contracts.
    result.nodes=Array.isArray(result.nodes)?result.nodes:[];result.logsAppend=Array.isArray(result.logsAppend)?result.logsAppend:[];result.signals=Array.isArray(result.signals)?result.signals:[];
    for(const n of result.nodes){if('children'in n)n.children=Array.isArray(n.children)?n.children:[];if('events'in n)n.events=Array.isArray(n.events)?n.events:[];if('parent'in n&&!n.parent)n.parent=null;if('unset'in n&&!Array.isArray(n.unset))n.unset=[];}
    this.lastDelta=result;
    this.lastSnapshot=mergeSnapshot(this.lastSnapshot,result);
    return this.lastSnapshot;
  }
  close(){this.engine.close();}
}
