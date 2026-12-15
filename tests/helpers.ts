import { promises as fs } from 'node:fs';
import assert from 'node:assert/strict';
import { MiliastraRuntime } from '../src/runtime/runtime.ts';
import { controls, full, light } from './fixtures.ts';
export async function loadSample(id:string,initialFrames=5){
  const project=id==='light'?light:full,scripts={'Root.lua':controls()};
  const runtime=await MiliastraRuntime.create({project,scripts},await fs.readFile('src/runtime/bootstrap.lua','utf8'),await fs.readFile('public/assets/lua-5.3.6.wasm'));runtime.step(initialFrames);return runtime;
}
export function assertNoErrors(runtime:MiliastraRuntime){const s=runtime.snapshot();assert.equal(s.errors,0,JSON.stringify(s.logs.filter(l=>['error','unsupported'].includes(l.kind)),null,2));}
export function click(runtime:MiliastraRuntime,name:string){const n=runtime.snapshot().nodes.find(n=>n.name===name&&n.active&&n.visible);assert(n,`Missing active control ${name}`);for(const type of ['CursorDown','CursorUp','CursorClick'])runtime.input({type,target:n.id,x:n.x+800,y:n.y+450});}
