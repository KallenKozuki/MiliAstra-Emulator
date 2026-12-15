import { test, expect } from '@playwright/test';
import type { Prefab } from '../../src/editor/prefab';
import type { InstanceStage } from '../../src/editor/instances';
test('instances isolate, apply, undo, revert, save and reopen through shared commands',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');await page.getByRole('button',{name:'控件测试 1 份运行脚本'}).click();await page.getByRole('button',{name:'实例场景',exact:true}).click();
  await expect(page.getByLabel('参数 label')).toBeVisible();
  const initial=await page.evaluate(()=>window.miliastra.command<{base:Prefab;stage:InstanceStage}>('instances.document'));
  await page.getByLabel('参数 label').fill('实例 A 专属');
  let changed=await page.evaluate(()=>window.miliastra.command<{base:Prefab;stage:InstanceStage}>('instances.document'));
  expect(changed.stage.instances[0].parameters.label).toBe('实例 A 专属');expect(changed.stage.instances[1].parameters).toEqual({});expect(changed.base).toEqual(initial.base);
  await page.getByRole('button',{name:'应用覆盖到资源',exact:true}).click();
  changed=await page.evaluate(()=>window.miliastra.command<{base:Prefab;stage:InstanceStage}>('instances.document'));
  expect(changed.base.nodes.find(n=>n.id==='label')!.text).toBe('实例 A 专属');expect(changed.stage.instances[0].parameters).toEqual({});
  await page.getByRole('button',{name:'撤销实例操作',exact:true}).click();
  changed=await page.evaluate(()=>window.miliastra.command<{base:Prefab;stage:InstanceStage}>('instances.document'));expect(changed.base).toEqual(initial.base);expect(changed.stage.instances[0].parameters.label).toBe('实例 A 专属');
  await page.getByRole('button',{name:'保存实例 *',exact:true}).click();await expect(page.getByText('共享 Lua 与实例差异已保存')).toBeVisible();
  await page.getByRole('button',{name:'重开实例',exact:true}).click();await expect(page.getByLabel('参数 label')).toHaveValue('实例 A 专属');
  await page.getByRole('button',{name:'导出实例 Lua',exact:true}).click();await expect(page.getByText('已导出实例场景至 控件测试')).toBeVisible();
  await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/prefab-two-instances.png`,fullPage:true});
  await page.getByRole('button',{name:'应用覆盖到资源',exact:true}).click();await page.getByRole('button',{name:'保存实例 *',exact:true}).click();await expect(page.getByText('共享 Lua 与实例差异已保存')).toBeVisible();
  await page.getByRole('button',{name:'重开实例',exact:true}).click();await expect(page.getByText('已重开实例场景')).toBeVisible();
  changed=await page.evaluate(()=>window.miliastra.command<{base:Prefab;stage:InstanceStage}>('instances.document'));expect(changed.base.nodes.find(n=>n.id==='label')!.text).toBe('实例 A 专属');expect(changed.stage.instances[0].parameters).toEqual({});
  // Restore the shared asset through the same application and save commands.
  await page.evaluate(async text=>{await window.miliastra.command('instances.update',{id:'instance-a',ids:['label'],patch:{text}});await window.miliastra.command('instances.apply',{id:'instance-a'});},initial.base.nodes.find(n=>n.id==='label')!.text);
  await page.getByRole('button',{name:'还原实例覆盖',exact:true}).click();await expect(page.getByLabel('参数 label')).toHaveValue(initial.base.nodes.find(n=>n.id==='label')!.text);
  await page.getByRole('button',{name:'保存实例 *',exact:true}).click();await expect(page.getByText('共享 Lua 与实例差异已保存')).toBeVisible();expect(errors).toEqual([]);
});
