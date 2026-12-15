import { test, expect } from '@playwright/test';
import type { Prefab } from '../../src/editor/prefab';
test('visual prefab editing, undo, Lua save/reopen and target export',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');await page.getByRole('button',{name:'控件测试 1 份运行脚本'}).click();await page.getByRole('button',{name:'预制体编辑',exact:true}).click();
  await expect(page.getByText('已读取 Lua 美术描述')).toBeVisible();
  const initial=await page.evaluate(()=>window.miliastra.command<Prefab>('prefab.document'));
  await page.getByRole('button',{name:'T 按钮文字',exact:true}).click();
  await page.getByRole('textbox',{name:'预制体文字',exact:true}).fill('编辑后 · 立即挑战');
  await page.getByRole('button',{name:'撤销',exact:true}).click();await expect(page.getByRole('textbox',{name:'预制体文字'})).toHaveValue(initial.nodes.find(n=>n.id==='label')!.text);
  await page.getByRole('button',{name:'重做',exact:true}).click();await expect(page.getByRole('textbox',{name:'预制体文字'})).toHaveValue('编辑后 · 立即挑战');
  await page.getByRole('button',{name:'保存 Lua *',exact:true}).click();await expect(page.getByText('已保存 control.prefab.lua')).toBeVisible();
  await page.getByRole('button',{name:'重载',exact:true}).click();await expect(page.getByText('已读取 Lua 美术描述')).toBeVisible();
  const reopened=await page.evaluate(()=>window.miliastra.command<Prefab>('prefab.document'));expect(reopened.nodes.find(n=>n.id==='label')!.text).toBe('编辑后 · 立即挑战');
  await page.getByRole('button',{name:'导出到项目',exact:true}).click();await expect(page.getByText('已导出 控件测试/export/control.lua')).toBeVisible();
  await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/prefab-edited-and-saved.png`,fullPage:true});
  await page.evaluate(async text=>{await window.miliastra.command('prefab.update',{ids:['label'],patch:{text}});},initial.nodes.find(n=>n.id==='label')!.text);
  await page.getByRole('button',{name:'保存 Lua *',exact:true}).click();expect(errors).toEqual([]);
});

