import { test,expect,type Page } from '@playwright/test';
import type { Prefab } from '../../src/editor/prefab';
async function cmd<T=unknown>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command<T>(name,args),{name,args});}
test('exposed parameter declaration round trip and in-flight save reject concurrent mutation',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'预制体编辑',exact:true}).click();await expect(page.getByText('已读取 Lua 美术描述')).toBeVisible();
  const original=await cmd<Prefab>(page,'prefab.document');
  try{
    await page.getByRole('button',{name:'T 按钮文字',exact:true}).click();await page.getByRole('textbox',{name:'参数名称'}).fill('captionSize');await page.getByLabel('参数属性').selectOption('fontSize');await page.getByRole('button',{name:'暴露为实例参数'}).click();
    expect((await cmd<Prefab>(page,'prefab.document')).exposed).toContainEqual({name:'captionSize',node:'label',property:'fontSize'});
    let release!:()=>void,started!:()=>void;const blocked=new Promise<void>(r=>release=r),received=new Promise<void>(r=>started=r);
    await page.route('**/api/library/file',async route=>{if(route.request().method()==='PUT'){started();await blocked;}await route.continue();});
    const saving=cmd(page,'prefab.save');await received;
    try{const rejection=await page.evaluate(()=>window.miliastra.command('prefab.update',{ids:['label'],patch:{text:'would be lost'}}).then(()=>'',e=>e.message));expect(rejection).toContain('文件操作期间不能修改');}finally{release();}
    await saving;await page.unroute('**/api/library/file');await cmd(page,'prefab.open',{path:'control.prefab.lua'});
    const reloaded=await cmd<Prefab>(page,'prefab.document');expect(reloaded.exposed.some(p=>p.name==='captionSize')).toBe(true);expect(reloaded.nodes.find(n=>n.id==='label')!.text).toBe(original.nodes.find(n=>n.id==='label')!.text);
    await cmd(page,'prefab.select',{ids:['label']});await page.getByRole('button',{name:'移除参数 captionSize'}).click();await cmd(page,'prefab.save');
    await expect(page.getByRole('alert')).toHaveCount(0);
  }finally{
    const now=await cmd<Prefab>(page,'prefab.document');if(now.exposed.some(p=>p.name==='captionSize')){await cmd(page,'prefab.unexpose',{name:'captionSize'});await cmd(page,'prefab.save');}
  }
});
