import { test, expect } from '@playwright/test';
test('local workspace, six primitives and copied project source',async({page,baseURL})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  const external:string[]=[];page.on('request',r=>{if(!r.url().startsWith(baseURL!+'/')&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'+baseURL+'/'))external.push(r.url());});
  await page.goto('/');await expect(page.getByRole('heading',{name:'图片素材库',exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'基础图元 6'}).click();
  for(const [i,name] of ['方形','圆形','三角形','四角星','五角星','圆环'].entries())await expect(page.getByRole('button',{name:`${name} ${100001+i}`})).toBeVisible();
  await page.getByRole('button',{name:'控件测试 1 份运行脚本'}).click();await expect(page.getByRole('button',{name:'Root Lua',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Root Lua',exact:true}).click();await expect(page.getByRole('textbox',{name:'Lua 源码编辑器'})).toContainText('function OnStart');
  await page.getByRole('button',{name:'输入测试 1 份运行脚本'}).click();await expect(page.getByRole('button',{name:'Root Lua',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'素材库',exact:true}).click();await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/phase2-workspace.png`,fullPage:true});
  expect(errors).toEqual([]);expect(external).toEqual([]);
});
test('API rejects untrusted origin and wrong session',async({request})=>{
  expect((await request.get('/api/projects')).status()).toBe(401);
  expect((await request.get('/api/session',{headers:{Origin:'https://untrusted.example'}})).status()).toBe(403);
  const session=await(await request.get('/api/session')).json();
  expect((await request.get('/api/projects',{headers:{'X-Session-Token':session.token}})).status()).toBe(200);
});
