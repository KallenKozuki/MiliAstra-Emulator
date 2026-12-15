import { test,expect,type Page } from '@playwright/test';
import fs from 'node:fs/promises';
async function cmd<T=unknown>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command<T>(name,args),{name,args});}
for(const [view,prefix,savePath]of [['实例场景','instances','**/api/library/instances'],['长地图编辑','map','**/api/maps/file**']] as const)test(`${prefix} save blocks concurrent changes and undo before response`,async({page})=>{
  const file=prefix==='instances'?`${process.env.MILIASTRA_TEST_ROOT}/workspace/library/control.instances.json`:`${process.env.MILIASTRA_TEST_ROOT}/workspace/maps/test.level.json`,before=await fs.readFile(file);
  try{
    await page.goto('/');await page.getByRole('button',{name:view,exact:true}).click();await expect(page.getByText(prefix==='instances'?'已重开实例场景':'已读取地图文件',{exact:false})).toBeVisible();
    const original=await cmd<any>(page,prefix+'.document');
    if(prefix==='instances')await cmd(page,'instances.update',{id:'instance-a',ids:['label'],patch:{text:'保存锁定测试'}});
    else await cmd(page,'map.update',{id:original.objects[0].id,patch:{name:'保存锁定测试'}});
    const edited=await cmd(page,prefix+'.document');let release!:()=>void,started!:()=>void;const blocked=new Promise<void>(r=>release=r),received=new Promise<void>(r=>started=r);
    await page.route(savePath,async route=>{if(route.request().method()==='PUT'){started();await blocked;}await route.continue();});
    const saving=cmd(page,prefix+'.save');await received;
    try{for(const operation of ['undo','open']){const error=await page.evaluate(({prefix,operation})=>window.miliastra.command(prefix+'.'+operation,prefix==='instances'?{path:'control.prefab.lua'}:{}).then(()=>'',e=>e.message),{prefix,operation});expect(error).toContain('文件操作尚未完成');}}finally{release();}
    await saving;await page.unroute(savePath);expect(await cmd(page,prefix+'.document')).toEqual(edited);
    await cmd(page,prefix+'.undo');expect(await cmd(page,prefix+'.document')).toEqual(original);
  }finally{await fs.writeFile(file,before);}
});
