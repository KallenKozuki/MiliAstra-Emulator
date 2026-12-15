import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {inside} from '../../server/storage';
import type {Prefab,ArtNode} from '../../src/editor/prefab';
import {luaString} from '../../src/editor/prefab';
async function cmd<T=any>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command<T>(name,args),{name,args});}

test('Lua repeatedly catching instruction errors stays off UI thread and can be replaced',async({page})=>{
  const id='budget-e2e-'+randomUUID(),file=path.join(os.tmpdir(),id+'.lua');
  await fs.writeFile(file,'function OnStart() while true do pcall(function()while true do end end) end end');
  try{
    await page.goto('/');await expect(page.getByText('本地服务已连接',{exact:true})).toBeVisible();await cmd(page,'project.import',{source:file,id});await cmd(page,'project.open',{id});await expect(page.getByText('正在创建 Lua 5.3.6 运行时…',{exact:true})).toBeVisible();
    // Give the bad Lua enough time to enter its loop before replacing its Worker.
    await page.waitForTimeout(400);const start=Date.now();await cmd(page,'project.open',{id:'full'});await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();await cmd(page,'runtime.pause');const s=await cmd(page,'runtime.snapshot');expect(s.errors).toBe(0);expect(s.nodes.length).toBeGreaterThan(30);expect(Date.now()-start).toBeLessThan(6000);
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/worker-stop-recovery.json`,JSON.stringify({requirements:['R06'],loop:'while true do pcall(infinite loop) end',recoveryMs:Date.now()-start,healthyNodeCount:s.nodes.length,errors:s.errors},null,2));
  }finally{const project=path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`,id);if(!inside(path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`),project)||!inside(os.tmpdir(),file))throw new Error('Unsafe budget fixture cleanup');await fs.rm(project,{recursive:true,force:true});await fs.rm(file,{force:true});}
});

test('hierarchy reparent/reorder/delete/undo and hand-edited canonical Lua survive reopening',async({page})=>{
  const original=await fs.readFile(`${process.env.MILIASTRA_TEST_ROOT}/workspace/library/control.prefab.lua`,'utf8');
  try{
    await page.goto('/');await page.getByRole('button',{name:'预制体编辑',exact:true}).click();await expect(page.getByText('已读取 Lua 美术描述')).toBeVisible();
    await cmd(page,'prefab.select',{ids:['root']});const added=await cmd<ArtNode>(page,'prefab.add',{kind:'container'});await cmd(page,'prefab.update',{ids:['label'],patch:{parent:added.id,anchorMin:[.25,.25],anchorMax:[.25,.25],pivot:[0,0]}});
    await cmd(page,'prefab.select',{ids:[added.id]});await cmd(page,'prefab.order',{direction:-1});const changed=await cmd<Prefab>(page,'prefab.document');expect(changed.nodes.findIndex(n=>n.id===added.id)).toBeLessThan(changed.nodes.findIndex(n=>n.id==='icon'));
    await cmd(page,'prefab.remove');let s=await cmd<Prefab>(page,'prefab.document');expect(s.nodes.some(n=>n.id==='label')).toBe(false);expect(s.nodes.some(n=>n.id===added.id)).toBe(false);await cmd(page,'prefab.undo');expect(await cmd(page,'prefab.document')).toEqual(changed);await cmd(page,'prefab.save');
    const file=`${process.env.MILIASTRA_TEST_ROOT}/workspace/library/control.prefab.lua`,text=await fs.readFile(file,'utf8');const replacement=text.replace('["text"] = '+luaString(changed.nodes.find(n=>n.id==='label')!.text),'["text"] = "手改描述"');expect(replacement).not.toBe(text);await fs.writeFile(file,replacement+'\n-- hand-edited outside description\n');await cmd(page,'prefab.open',{path:'control.prefab.lua'});s=await cmd(page,'prefab.document');expect(s.nodes.find(n=>n.id==='label')!.text).toBe('手改描述');
    await cmd(page,'prefab.update',{ids:['label'],patch:{fontSize:37}});await cmd(page,'prefab.save');const saved=await fs.readFile(file,'utf8');expect(saved).toContain('-- hand-edited outside description');await cmd(page,'prefab.open',{path:'control.prefab.lua'});expect((await cmd<Prefab>(page,'prefab.document')).nodes.find(n=>n.id==='label')!.fontSize).toBe(37);
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/prefab-hierarchy-roundtrip.json`,JSON.stringify({requirements:['R09'],changed,reopened:await cmd(page,'prefab.document'),preservedComment:true},null,2));
  }finally{await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/workspace/library/control.prefab.lua`,original);}
});
