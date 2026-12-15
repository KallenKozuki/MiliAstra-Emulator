import {performance} from 'node:perf_hooks';
import fs from 'node:fs/promises';
import {MiliastraRuntime} from '../src/runtime/runtime.ts';
import {controls, full} from '../tests/fixtures.ts';
const boot=await fs.readFile('src/runtime/bootstrap.lua','utf8');
const wasm=await fs.readFile('public/assets/lua-5.3.6.wasm');
for(const count of [100,1000,5000]){
  const start=performance.now();
  const rt=await MiliastraRuntime.create({project:full,scripts:{'Root.lua':controls(count)}},boot,wasm);
  try{
    const startup=performance.now()-start;
    const samples=[];
    for(let i=0;i<20;i++){
      const then=performance.now();rt.step(1);
      const snapshot=rt.snapshot();
      if(snapshot.errors||snapshot.nodes.length<count)throw new Error('控件生成失败');
      samples.push(performance.now()-then);
    }
    samples.sort((a,b)=>a-b);
    console.log({count,startupMs:startup,medianMs:samples[9],p95Ms:samples[18]});
  }finally{rt.close();}
}
