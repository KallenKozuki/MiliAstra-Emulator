import { test,expect } from '@playwright/test';
test('dirty prefab blocks accidental navigation and explicit agent navigation',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'预制体编辑',exact:true}).click();await expect(page.getByText('已读取 Lua 美术描述')).toBeVisible();
  await page.getByRole('button',{name:'T 按钮文字',exact:true}).click();await page.getByLabel('预制体文字').fill('这份修改尚未保存');
  page.once('dialog',async d=>{expect(d.message()).toContain('预制体有未保存修改');await d.dismiss();});await page.getByRole('button',{name:'素材库',exact:true}).click();await expect(page.getByLabel('预制体文字')).toHaveValue('这份修改尚未保存');
  const rejected=await page.evaluate(async()=>{try{await window.miliastra.command('project.open',{id:'full'});return '';}catch(e){return String(e);}});expect(rejected).toContain('请先保存');
  page.once('dialog',async d=>d.accept());await page.getByRole('button',{name:'素材库',exact:true}).click();await expect(page.getByRole('heading',{name:'图片素材库',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'预制体编辑',exact:true}).click();await expect(page.getByText('已读取 Lua 美术描述')).toBeVisible();await page.getByRole('button',{name:'T 按钮文字',exact:true}).click();await expect(page.getByLabel('预制体文字')).not.toHaveValue('这份修改尚未保存');
});
