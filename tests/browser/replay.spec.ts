import { test,expect,type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import type { RuntimeSnapshot } from '../../src/runtime/types';
import type { Recording } from '../../src/runtime/timeline';
async function cmd<T=unknown>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command<T>(name,args),{name,args});}
async function click(page:Page,name:string){const s=await cmd<RuntimeSnapshot>(page,'runtime.snapshot'),n=s.nodes.find(n=>n.name===name&&n.active)!;expect(n,name).toBeTruthy();const p=await cmd<{x:number;y:number}>(page,'runtime.locate',{id:n.id});await page.mouse.click(p.x,p.y);}
test('pause barrier, exact recorded replay, source change and restart/replay retain the played scene',async({page})=>{
  test.setTimeout(90000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');await page.getByRole('button',{name:'输入测试 1 份运行脚本'}).click();await page.getByRole('button',{name:'运行预览',exact:true}).click();await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();
  const paused=await cmd<{frame:number}>(page,'runtime.pause');await page.waitForTimeout(120);expect((await cmd<RuntimeSnapshot>(page,'runtime.snapshot')).frame).toBe(paused.frame);
  await cmd(page,'runtime.reload',{seed:73});await cmd(page,'runtime.step',{count:45});
  await click(page,'Trigger');await cmd(page,'runtime.step',{count:10});
  const before=await cmd<RuntimeSnapshot>(page,'runtime.snapshot'),recording=await cmd<Recording>(page,'runtime.recording');expect(recording.seed).toBe(73);expect(before.nodes.some(n=>n.name==='Activated'&&n.active)).toBe(true);
  const replayed=await cmd<RuntimeSnapshot>(page,'runtime.replay',{recording});expect(replayed).toEqual(before);
  // Change only the emulator copy, through the same CAS API as the source editor.
  const path='Root.lua';const source=await cmd<{content:string;revision:string}>(page,'project.read',{id:'light',path});
  const changed=source.content.replace('label.fontSize=32','label.fontSize=24').replace('0,160','24,160');expect(changed).not.toBe(source.content);
  let revision=source.revision;
  try{
    revision=(await cmd<{revision:string}>(page,'project.write',{id:'light',path,content:changed,revision})).revision;
    await expect(page.getByText('脚本已变化，可重载并返回当前帧')).toBeVisible();
    const start=Date.now(),after=await cmd<RuntimeSnapshot>(page,'runtime.reloadReplay');
    expect(after.frame).toBe(before.frame);expect(after.errors).toBe(0);expect(after.nodes.some(n=>n.name==='Activated'&&n.active)).toBe(true);
    const title=after.nodes.find(n=>n.text==='输入测试')!,oldTitle=before.nodes.find(n=>n.text==='输入测试')!;expect(title.fontSize).toBeLessThan(oldTitle.fontSize);expect(title.x).toBe(24);
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/replay-hot-reload.json`,JSON.stringify({recording,frame:after.frame,reloadAndReplayMs:Date.now()-start,oldTitle:{x:oldTitle.x,fontSize:oldTitle.fontSize},newTitle:{x:title.x,fontSize:title.fontSize},result:'exact replay passed; modified source replay retains Activated'},null,2));
    await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/replay-pointer.png`,fullPage:true});
  }finally{await cmd(page,'project.write',{id:'light',path,content:source.content,revision});}
  expect(errors).toEqual([]);
});
