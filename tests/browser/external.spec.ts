import { test,expect } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { inside } from '../../server/storage';

test('local project opens read-only, tracks changes, edits on opt-in, and forgets without deletion',async({page})=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'local-ui-'));
  const lua=path.join(root,'test.lua');
  const script=(marker:string)=>'function OnStart() print("'+marker+'") end\n';
  await fs.writeFile(lua,script('ORIGINAL'));
  await fs.writeFile(path.join(root,'project.json'),JSON.stringify({
    schemaVersion:1,id:'light',name:'临时样例',canvas:{width:1600,height:900},
    hosts:[{id:'a',name:'外部宿主',script:'test.lua'}],templates:[]
  }));
  let id='';
  try{
    await page.goto('/');
    await expect(page.getByText('本地服务已连接')).toBeVisible();
    const open=async(mode:string)=>{
      await page.getByRole('button',{name:'打开本地工程'}).click();
      await page.getByLabel('本机绝对路径').fill(root);
      await page.getByLabel('打开方式').selectOption(mode);
      await page.getByText('打开并运行').click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();
    };
    await open('readonly');
    id=await page.evaluate(async()=> (await window.miliastra.command<{projectId:string}>('runtime.recording')).projectId);
    expect(id).toMatch(/^ext-/);
    await expect(page.locator('.runtime-logs')).toContainText('ORIGINAL');
    await page.getByLabel('外部变更策略').selectOption('auto');
    await fs.writeFile(lua,script('UPDATED'));
    await expect(page.locator('.runtime-logs')).toContainText('UPDATED');
    await page.getByLabel('外部变更策略').selectOption('manual');
    await fs.writeFile(lua,script('MANUAL'));
    await expect(page.locator('.change-list')).toContainText('test.lua');
    await expect(page.locator('.runtime-logs')).toContainText('UPDATED');
    await page.getByRole('button',{name:'重新加载',exact:true}).click();
    await expect(page.locator('.runtime-logs')).toContainText('MANUAL');
    await page.getByLabel('外部变更策略').selectOption('ask');
    await fs.writeFile(lua,script('NOTICE'));
    await expect(page.getByText(/脚本已变化/)).toBeVisible();
    await page.getByRole('button',{name:'重新加载',exact:true}).click();
    await expect(page.locator('.runtime-logs')).toContainText('NOTICE');
    await page.getByRole('button',{name:'外部宿主 Lua',exact:true}).click();
    await expect(page.getByLabel('Lua 源码编辑器')).not.toBeEditable();
    await open('edit');
    await page.getByRole('button',{name:'外部宿主 Lua',exact:true}).click();
    await page.getByLabel('Lua 源码编辑器').fill(script('SAVED'));
    await page.getByText('保存原文件',{exact:true}).click();
    await expect(page.getByText('已保存到原始 Lua')).toBeVisible();
    expect(await fs.readFile(lua,'utf8')).toBe(script('SAVED'));
    await page.locator('.local-card.selected').getByText('固定',{exact:true}).click();
    await expect(page.locator('.local-card.selected')).toContainText('取消固定');
    await page.reload();
    const item=page.locator('.local-card').filter({hasText:'临时样例'});
    await expect(item).toContainText('取消固定');
    await item.getByText('移除',{exact:true}).click();
    await expect(item).toHaveCount(0);
    id='';
    expect(await fs.readFile(lua,'utf8')).toBe(script('SAVED'));
  }finally{
    if(id)await page.evaluate(id=>window.miliastra.command('project.forget',{id}),id).catch(()=>{});
    if(inside(os.tmpdir(),root)&&path.basename(root).startsWith('local-ui-'))await fs.rm(root,{recursive:true,force:true});
  }
});
