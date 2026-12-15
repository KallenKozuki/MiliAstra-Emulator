export interface RuntimeTiming {kind:string;executeMs:number;snapshotMs:number;roundTripMs:number;mergeMs:number}
export interface FrameSample extends RuntimeTiming {at:number;frame:number;renderMs:number;totalMs:number}
const stats=(values:number[])=>{if(!values.length)return{mean:0,p95:0,p99:0,max:0};values.sort((a,b)=>a-b);return{mean:values.reduce((a,b)=>a+b,0)/values.length,p95:values[Math.min(values.length-1,Math.floor(values.length*.95))],p99:values[Math.min(values.length-1,Math.floor(values.length*.99))],max:values.at(-1)!};};
/** Bounded telemetry, separate from deterministic game snapshots and recordings. */
export class RuntimePerformance {
  private samples:FrameSample[]=[];private index=0;
  reset(){this.samples=[];this.index=0;}
  record(frame:number,timing:RuntimeTiming,renderMs:number){this.samples[this.index%8192]={...timing,frame,renderMs,totalMs:timing.roundTripMs+timing.mergeMs+renderMs,at:performance.now()};this.index++;}
  report(){
    const all=this.index<=8192?[...this.samples]:[...this.samples.slice(this.index%8192),...this.samples.slice(0,this.index%8192)];
    const steps=all.filter((s,i)=>s.kind==='step'&&(i===0||s.frame>all[i-1].frame));
    const intervals=steps.slice(1).map((s,i)=>s.at-steps[i].at);
    const fields=['executeMs','snapshotMs','roundTripMs','mergeMs','renderMs','totalMs'] as const;
    return{samples:all.length,steps:steps.length,durationMs:steps.length>1?steps.at(-1)!.at-steps[0].at:0,simulationHz:steps.length>1?(steps.at(-1)!.frame-steps[0].frame)*1000/(steps.at(-1)!.at-steps[0].at):0,
      stages:Object.fromEntries(fields.map(k=>[k,stats(steps.map(s=>s[k]))])),intervalMs:stats(intervals),gapsOver33ms:intervals.filter(v=>v>1000/30).length,inputs:stats(all.filter(s=>s.kind==='input').map(s=>s.totalMs)),raw:all};
  }
}
