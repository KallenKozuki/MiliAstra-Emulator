import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RuntimeTimeline,validateRecording,type Recording } from '../src/runtime/timeline';
import { loadSample } from './helpers';
import type { MiliastraRuntime } from '../src/runtime/runtime';

function timeline(rt:MiliastraRuntime){
  return new RuntimeTimeline({async command(type,payload:any){
    // Force actual async queue scheduling, as with the browser Worker.
    await new Promise(resolve=>setTimeout(resolve,1));let value;
    if(type==='step')rt.step(payload.count,payload.dt);
    if(type==='input')rt.input(payload);
    if(type==='invoke')value=rt.invoke(payload.path,payload.method,payload.args);
    return{snapshot:rt.snapshot(),diagnostics:[],value};
  }},rt.snapshot(),{projectId:'light',seed:42,aspect:'16:9'},()=>{});
}
test('queued input uses completed tick frame; replay reproduces real Lua state, including variable dt',async()=>{
  const a=await loadSample('light',0),b=await loadSample('light',0);
  try{
    const original=timeline(a),copy=timeline(b);
    await original.step(5);
    const tick=original.step(45),input=original.input({type:'CursorClick',target:a.snapshot().nodes.find(n=>n.name==='Trigger')!.id});
    await Promise.all([tick,input]);await original.step(10,1/30);await original.barrier();
    const record=original.recording();assert.equal(record.events[0].frame,50);assert.equal(record.frame,60);
    await copy.replay(record);assert.deepEqual(copy.snapshot,original.snapshot);
    // Snapshot copies are isolated from callers mutating exported recordings.
    record.actions.length=0;assert.equal(original.recording().actions.length,3);
  }finally{a.close();b.close();}
});
test('replay validates malformed chronology before executing and refuses stale targets',async()=>{
  const rt=await loadSample('light',0);
  try{
    const session=timeline(rt),record:Recording={version:1,projectId:'light',seed:42,aspect:'16:9',frame:3,events:[],actions:[{kind:'step',frame:1,count:3,dt:1/60}]};
    assert.throws(()=>validateRecording(record),/不连续/);await assert.rejects(session.replay(record),/不连续/);assert.equal(session.snapshot.frame,0);
    record.actions=[{kind:'input',frame:0,input:{type:'CursorClick',target:1},targetPath:[{name:'missing',ordinal:0}]},{kind:'step',frame:0,count:3,dt:1/60}];
    await assert.rejects(session.replay(record),/重放目标已改变/);
    await assert.rejects(session.input({type:'CursorClick',target:-999}),/已不存在/);
    session.close();await assert.rejects(session.step(),/已更换/);
  }finally{rt.close();}
});
