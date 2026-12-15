import { test,expect,type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import type { Prefab } from '../../src/editor/prefab';
import type { RuntimeSnapshot } from '../../src/runtime/types';
import { MiliastraRuntime } from '../../src/runtime/runtime';
import { full } from '../fixtures';
async function cmd<T=unknown>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command<T>(name,args),{name,args});}
test('extract real generated composite card, visually edit Lua asset, reopen, reuse across projects and export with bound templates',async({page})=>{
  const filename=`z-full-card-${Date.now()}.prefab.lua`;
  await page.goto('/');await page.getByRole('button',{name:'控件测试 1 份运行脚本'}).click();await page.getByRole('button',{name:'运行预览',exact:true}).click();await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();
  await cmd(page,'runtime.pause');await cmd(page,'runtime.step',{count:60});const snapshot=await cmd<RuntimeSnapshot>(page,'runtime.snapshot');
  const root=snapshot.nodes.find(n=>n.name==='Group')!;await cmd(page,'runtime.select',{id:root.id});await page.getByRole('button',{name:'提取美术预制体'}).click();
  let prefab=await cmd<Prefab>(page,'prefab.document');expect(prefab.source?.baked).toBe(true);expect(prefab.nodes.length).toBeGreaterThan(15);expect(prefab.nodes.some(n=>n.kind==='image')&&prefab.nodes.some(n=>n.kind==='text')).toBe(true);
  const label=prefab.nodes.find(n=>n.text==='输入测试')!;await cmd(page,'prefab.select',{ids:[label.id]});await page.getByRole('textbox',{name:'预制体文字'}).fill('缓存牌匾');
  await cmd(page,'prefab.saveAs',{path:filename});prefab=await cmd(page,'prefab.document');await cmd(page,'prefab.open',{path:filename});expect(await cmd(page,'prefab.document')).toEqual(prefab);
  // Target another project's real template bindings while sharing the same art file.
  await page.getByRole('button',{name:'输入测试 1 份运行脚本'}).click();await expect(page.getByText(/^已打开 输入测试/)).toBeVisible();expect(await cmd(page,'prefab.document')).toEqual(prefab);
  const missing=await page.evaluate(()=>window.miliastra.command('prefab.export').then(()=>'',e=>e.message));expect(missing).toContain('未绑定真实模板：Prefab_Container');
  await page.getByRole('button',{name:'控件测试 1 份运行脚本'}).click();await expect(page.getByText(/^已打开 控件测试/)).toBeVisible();const exported=await cmd<{project:string;path:string}>(page,'prefab.export');expect(exported.project).toBe('full');
  const code=(await cmd<{content:string}>(page,'project.read',{id:'full',path:exported.path})).content;expect(code.includes('require(')).toBe(false);
  const rt=await MiliastraRuntime.create({project:{...full,hosts:[{id:'root',name:'Root',script:'card.lua',active:true,children:[]}]},scripts:{'card.lua':code}},await fs.readFile('src/runtime/bootstrap.lua','utf8'),await fs.readFile('public/assets/lua-5.3.6.wasm'));
  try{
    const recreated=rt.snapshot();expect(recreated.errors).toBe(0);expect(recreated.nodes.length).toBe(prefab.nodes.length+1);
    for(const n of prefab.nodes){const actual=recreated.nodes.find(c=>c.name===n.name)!;expect(actual,n.name).toBeTruthy();expect([actual.x,actual.y]).toEqual(n.position);expect([actual.width,actual.height]).toEqual(n.size);expect([actual.scaleX,actual.scaleY]).toEqual(n.scale);expect(actual.rotation).toBe(n.rotation);if(n.kind==='text')expect(actual.text).toBe(n.text);expect(actual.events).toEqual([]);}
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/extracted-full-card.json`,JSON.stringify({file:filename,export:exported,crossProjectReuse:'same art document retained; missing light Container binding correctly rejected',prefab,recreated},null,2));
  }finally{rt.close();}
  await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/extracted-full-card.png`,fullPage:true});await expect(page.getByRole('alert')).toHaveCount(0);
});
