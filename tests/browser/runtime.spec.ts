import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { RuntimeSnapshot } from '../../src/runtime/types';
async function cmd<T=unknown>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command(name,args),{name,args}) as Promise<T>;}
async function mouseControl(page:Page,name:string){const snap=await cmd<RuntimeSnapshot>(page,'runtime.snapshot');const n=snap.nodes.find(n=>n.name===name&&n.active);expect(n,`Active ${name}`).toBeTruthy();const p=await cmd<{x:number;y:number}>(page,'runtime.locate',{id:n!.id});await page.mouse.click(p.x,p.y);}
for(const [id,label] of [['full','控件测试 1 份运行脚本'],['light','输入测试 1 份运行脚本']])test(`${id} renders original Lua scene in worker`,async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');await page.getByRole('button',{name:label}).click();await page.getByRole('button',{name:'运行预览',exact:true}).click();
  await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible({timeout:15000});
  await expect(page.getByText('0 错误',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Ⅱ 暂停',exact:true}).click();
  await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/${id}-first-preview.png`,fullPage:true});
  await expect(page.getByRole('img',{name:'千星游戏运行画布'})).toBeVisible();expect(errors).toEqual([]);
});
test('real pointer dispatch reaches Lua and changes the tree',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'输入测试 1 份运行脚本'}).click();
  await page.getByRole('button',{name:'运行预览',exact:true}).click();
  await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();
  await cmd(page,'runtime.pause');await mouseControl(page,'Trigger');
  const result=await cmd<RuntimeSnapshot>(page,'runtime.snapshot');
  expect(result.nodes.find(n=>n.name==='Activated')?.active).toBe(true);
  expect(result.errors).toBe(0);
});
