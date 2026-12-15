import {spawn, type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import fs from 'node:fs/promises';
import {chromium,expect} from '@playwright/test';
import {controls,full,light,mapFixture} from '../tests/fixtures.ts';
import {sampleButton} from '../tests/control.ts';
import {serializePrefab} from '../src/editor/prefab.ts';
import {defaultInstanceStage} from '../src/editor/instances.ts';
import {longMapPlugin} from '../src/editor/longmap.ts';
import {inside} from '../server/storage.ts';

const parent=path.resolve('../MiliAstra-Workspace/cache');
await fs.mkdir(parent,{recursive:true});
const run=await fs.mkdtemp(path.join(parent,'qa-'));
const workspace=path.join(run,'workspace');
const firstRun=path.join(run,'first-run');
const temp=path.join(run,'temp');
let server:ChildProcess|undefined;
async function start(root=workspace){
  const child=spawn(process.execPath,['--import','tsx','server/main.ts','--production'],{
    env:{...process.env,MILIASTRA_WORKSPACE:root,MILIASTRA_PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']
  });
  server=child;
  return new Promise<string>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('服务启动超时')),20000);
    let output='';
    child.stdout!.on('data',chunk=>{
      output+=chunk;
      const url=output.match(/http:\/\/127\.0\.0\.1:\d+(?=\s)/);
      if(url){clearTimeout(timer);resolve(url[0]);}
    });
    child.once('exit',()=>{clearTimeout(timer);reject(Error('服务已退出'));});
    child.once('error',reject);
  });
}
async function stop(){
  if(server&&server.exitCode===null&&server.signalCode===null){
    const done=once(server,'exit');server.kill();await done;
  }
}
async function blank(origin:string){
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const errors:string[]=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400)errors.push(String(r.status())+' '+r.url());});
    page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(origin+'/'))errors.push(r.url());});
    await page.goto(origin);
    await expect(page.getByText('本地服务已连接',{exact:true})).toBeVisible();
    expect(await page.evaluate(()=>window.miliastra.command('project.list'))).toEqual([]);
    for(const [name,status] of [['运行预览','选择一个项目'],['预制体编辑','空白预制体'],['实例场景','请先新建并保存预制体'],['长地图编辑','空白地图'],['素材库','图片素材库']]){
      await page.getByRole('button',{name,exact:true}).click();
      await expect(page.getByText(status).first()).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
    }
    for(const dir of ['library','maps','projects','external'])expect(await fs.readdir(path.join(firstRun,dir))).toEqual([]);
    await page.getByRole('button',{name:'预制体编辑',exact:true}).click();
    await expect(page.getByText('空白预制体').first()).toBeVisible();
    page.once('dialog',d=>d.accept('first'));
    await page.getByRole('button',{name:'保存 Lua',exact:true}).click();
    await expect(page.getByText('已保存 first.prefab.lua')).toBeVisible();
    await page.getByRole('button',{name:'长地图编辑',exact:true}).click();
    await expect(page.getByText('空白地图').first()).toBeVisible();
    page.once('dialog',d=>d.accept('first'));
    await page.getByRole('button',{name:'保存地图',exact:true}).click();
    await expect(page.getByText('地图已保存')).toBeVisible();
    await page.getByRole('button',{name:'重开地图',exact:true}).click();
    await expect(page.getByText('已读取地图文件')).toBeVisible();
    await page.getByRole('button',{name:'运行导出 Lua',exact:true}).click();
    await expect(page.getByRole('button',{name:/暂停/})).toBeVisible();
    expect(await fs.readdir(path.join(firstRun,'projects'))).toEqual([]);
    expect(await fs.readdir(path.join(firstRun,'library'))).toEqual(['first.prefab.lua']);
    expect(await fs.readdir(path.join(firstRun,'maps'))).toEqual(['first.level.json']);
    expect(errors).toEqual([]);
    console.log('空库启动、离线资源、首次保存、重开与内存预览通过');
  }finally{await browser.close();}
}
async function seed(){
  for(const project of [full,light]){
    const dir=path.join(workspace,'projects',project.id);
    await fs.mkdir(dir);
    await fs.writeFile(path.join(dir,'project.json'),JSON.stringify(project));
    await fs.writeFile(path.join(dir,'Root.lua'),controls());
  }
  const lib=path.join(workspace,'library');
  await fs.writeFile(path.join(lib,'control.prefab.lua'),serializePrefab(sampleButton));
  await fs.writeFile(path.join(lib,'control.instances.json'),JSON.stringify(defaultInstanceStage('control.prefab.lua')));
  await fs.writeFile(path.join(workspace,'maps','test.level.json'),longMapPlugin.serialize(mapFixture()));
}
try{
  await fs.mkdir(temp);
  await fs.mkdir(path.join(run,'evidence'));
  await blank(await start(firstRun));
  await stop();
  const url=await start();
  await seed();
  const proc=spawn(process.execPath,['node_modules/@playwright/test/cli.js','test',...process.argv.slice(2)],{
    stdio:'inherit',windowsHide:true,
    env:{...process.env,TMP:temp,TEMP:temp,TMPDIR:temp,MILIASTRA_TEST_ROOT:run,MILIASTRA_TEST_URL:url}
  });
  const [code]=await once(proc,'exit');
  process.exitCode=code??1;
}finally{
  await stop();
  if(!inside(parent,run)||path.dirname(run)!==parent||!path.basename(run).startsWith('qa-')||(await fs.lstat(run)).isSymbolicLink())throw Error('测试路径异常');
  await fs.rm(run,{recursive:true,force:true,maxRetries:4,retryDelay:300});
}
