import { test,expect,type Page } from '@playwright/test';
import type { Prefab } from '../../src/editor/prefab';
async function cmd<T=unknown>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command<T>(name,args),{name,args});}
test('scale/rotate handles work under transformed parent; align, undo and Lua reopen preserve changes',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'预制体编辑',exact:true}).click();await expect(page.getByText('已读取 Lua 美术描述')).toBeVisible();
  const original=await cmd<Prefab>(page,'prefab.document');
  try{
    await cmd(page,'prefab.update',{ids:['root'],patch:{rotation:20,scale:[1.1,1.2]}});await cmd(page,'prefab.select',{ids:['label']});
    const handle=page.getByRole('button',{name:'缩放手柄 2',exact:true}),box=await handle.boundingBox();expect(box).toBeTruthy();
    await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);await page.mouse.down();await page.mouse.move(box!.x+box!.width/2+40,box!.y+box!.height/2+20,{steps:5});await page.mouse.up();
    const scaled=await cmd<Prefab>(page,'prefab.document'),label=scaled.nodes.find(n=>n.id==='label')!;expect(label.scale[0]).toBeGreaterThan(1.1);expect(label.scale[1]).toBeGreaterThan(1);
    await cmd(page,'prefab.undo');expect((await cmd<Prefab>(page,'prefab.document')).nodes.find(n=>n.id==='label')!.scale).toEqual([1,1]);await cmd(page,'prefab.redo');
    const geometry=await cmd<{pivot:{x:number;y:number};rotate:{x:number;y:number}}>(page,'prefab.geometry',{id:'label'});await page.mouse.move(geometry.rotate.x,geometry.rotate.y);await page.mouse.down();
    const v={x:geometry.rotate.x-geometry.pivot.x,y:geometry.rotate.y-geometry.pivot.y};await page.mouse.move(geometry.pivot.x-v.y,geometry.pivot.y+v.x,{steps:6});await page.mouse.up();
    const rotated=await cmd<Prefab>(page,'prefab.document');expect(Math.abs(rotated.nodes.find(n=>n.id==='label')!.rotation)).toBeGreaterThan(60);
    await cmd(page,'prefab.select',{ids:['label','icon']});await page.getByRole('button',{name:'左对齐',exact:true}).click();
    const a=await cmd<{left:number}>(page,'prefab.geometry',{id:'label'}),b=await cmd<{left:number}>(page,'prefab.geometry',{id:'icon'});expect(a.left).toBeCloseTo(b.left,2);
    const edited=await cmd<Prefab>(page,'prefab.document');await cmd(page,'prefab.save');await cmd(page,'prefab.open',{path:'control.prefab.lua'});expect(await cmd(page,'prefab.document')).toEqual(edited);
    await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/prefab-transform-handles.png`,fullPage:true});
  }finally{
    for(const node of original.nodes)await cmd(page,'prefab.update',{ids:[node.id],patch:node});await cmd(page,'prefab.save');
  }
});
