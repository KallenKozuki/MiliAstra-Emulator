import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSample,click,assertNoErrors } from './helpers.ts';

for(const id of ['full','light'])test(id+' handles cursor events in an isolated tree',async()=>{
  const runtime=await loadSample(id);
  try{
    const active=()=>runtime.snapshot().nodes.find(n=>n.name==='Activated')?.active;
    assert.equal(active(),false);
    click(runtime,'Trigger');
    runtime.step(8);assertNoErrors(runtime);
    assert.equal(active(),true);
  }finally{runtime.close();}
});
