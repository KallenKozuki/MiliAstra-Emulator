import { test, expect } from '@playwright/test';
import type { LongMap } from '../../src/editor/longmap';
import { promises as fs } from 'node:fs';
const backups=new Map<string,string>();
test.beforeEach(async()=>{for(const path of [`${process.env.MILIASTRA_TEST_ROOT}/workspace/maps/test.level.json`])backups.set(path,await fs.readFile(path,'utf8'));});
test.afterEach(async()=>{for(const [path,source] of backups)await fs.writeFile(path,source);});
test('long map visual placement, rhythm edit, persistence, export and Lua play',async({page})=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/');await page.getByRole('button',{name:'长地图编辑',exact:true}).click();await expect(page.getByText('已读取地图文件')).toBeVisible();
  const initial=await page.evaluate(()=>window.miliastra.command<LongMap>('map.document'));
  await page.getByLabel('地图对象名称').fill(initial.objects[0].name+' · 已编辑');
  await page.getByRole('button',{name:'撤销地图操作',exact:true}).click();await expect(page.getByLabel('地图对象名称')).toHaveValue(initial.objects[0].name);
  await page.getByRole('button',{name:'重做地图操作',exact:true}).click();
  await page.getByRole('button',{name:'放置预制体',exact:true}).click();const box=await page.locator('.prefab-canvas').boundingBox();expect(box).not.toBeNull();await page.mouse.click(box!.x+box!.width*.65,box!.y+box!.height/2);
  const placed=await page.evaluate(()=>window.miliastra.command<LongMap>('map.document'));expect(placed.objects).toHaveLength(initial.objects.length+1);
  await page.getByLabel('节奏片段速度').fill('250');
  await page.getByRole('button',{name:'保存地图 *',exact:true}).click();await expect(page.getByText('地图已保存')).toBeVisible();
  await page.getByRole('button',{name:'重开地图',exact:true}).click();await expect(page.getByText('已读取地图文件')).toBeVisible();
  const reopened=await page.evaluate(()=>window.miliastra.command<LongMap>('map.document'));expect(reopened.objects.length).toBe(placed.objects.length);expect(reopened.segments[0].speed).toBe(250);
  await page.getByRole('button',{name:'平移',exact:true}).click();await page.mouse.move(box!.x+box!.width*.7,box!.y+box!.height*.4);await page.mouse.down();await page.mouse.move(box!.x+box!.width*.4,box!.y+box!.height*.4,{steps:5});await page.mouse.up();
  await expect(page.getByLabel('地图浏览位置')).not.toHaveValue('0');await page.mouse.wheel(0,100);await expect(page.getByLabel('地图缩放')).toHaveValue('0.9');
  await page.getByLabel('地图浏览位置').fill('0');
  await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/longmap-editor.png`,fullPage:true});
  // Restore the sample, then exercise the exported project with actual UI input.
  await page.evaluate(document=>window.miliastra.command('map.replace',{document}),initial);
  await page.getByRole('button',{name:'运行导出 Lua',exact:true}).click();await expect(page.getByRole('button',{name:/暂停/})).toBeVisible();
  await page.evaluate(async()=>{await window.miliastra.command('runtime.pause');await window.miliastra.command('runtime.step',{count:180});});
  const point=await page.evaluate(async()=>{const s=await window.miliastra.command<any>('runtime.snapshot');const n=s.nodes.find((n:any)=>n.name==='地图_上轨');return window.miliastra.command<{x:number;y:number}>('runtime.locate',{id:n.id});});await page.mouse.click(point.x,point.y);
  const state=await page.evaluate(()=>window.miliastra.command<any>('runtime.invoke',{path:'LongMap',method:'MapSnapshot'}));expect(state.lane).toBe(2);expect(state.score).toBe(1);
  await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/longmap-exported-play.png`,fullPage:true});expect(errors).toEqual([]);
});


