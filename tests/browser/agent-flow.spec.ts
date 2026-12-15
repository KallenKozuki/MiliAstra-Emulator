import { test,expect,type Page } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID,createHash } from 'node:crypto';
import { inside } from '../../server/storage';
import type { Prefab } from '../../src/editor/prefab';
import type { RuntimeSnapshot,SceneNode } from '../../src/runtime/types';
async function cmd<T=unknown>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command<T>(name,args),{name,args});}
test('Agent exports/imports a real project copy, plays input, edits and saves art, reopens and captures',async({page})=>{
  test.setTimeout(60000);const id='agent-e2e-'+randomUUID(),art=id+'.prefab.lua';let exported:{directory:string;files:{path:string;sha256:string}[]}|undefined;
  const calls:{name:string;args:unknown}[]=[];const agent=async<T=unknown>(name:string,args:unknown={})=>{calls.push({name,args});return cmd<T>(page,name,args);};
  try{
    await page.goto('/');await expect(page.getByText('本地服务已连接',{exact:true})).toBeVisible();
    exported=await agent('project.export',{id:'full'});
    await agent('project.import',{source:exported!.directory,id});await agent('project.open',{id});await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();
    await agent('runtime.pause');await agent('runtime.step',{count:45});let s=await agent<RuntimeSnapshot>('runtime.snapshot');
    const button=s.nodes.find(n=>n.name==='Trigger')!;expect(button).toBeTruthy();
    for(const type of ['CursorDown','CursorUp','CursorClick'])await agent('runtime.input',{type,target:button.id});await agent('runtime.step',{count:120});
    const active=await agent<SceneNode[]>('runtime.query',{active:true});expect(active.some(n=>n.name==='Activated')).toBe(true);
    const logs=await agent('runtime.logs'),composite=active.find(n=>n.kind==='container'&&n.children.length>=2&&n.children.length<=5)!;expect(composite).toBeTruthy();
    await agent('runtime.extract',{ids:[composite.id]});await expect(page.getByText('美术层级',{exact:true})).toBeVisible();
    const before=await agent<Prefab>('prefab.document'),node=before.nodes.find(n=>n.kind==='text')??before.nodes.find(n=>n.kind==='image')!;expect(node).toBeTruthy();
    const patch=node.kind==='text'?{text:'Agent 回归已编辑'}:{color:[120,210,180,255]};await agent('prefab.select',{ids:[node.id]});await agent('prefab.update',{ids:[node.id],patch});await agent('prefab.saveAs',{path:art});
    const edited=await agent<Prefab>('prefab.document');await agent('prefab.open',{path:art});expect(await agent('prefab.document')).toEqual(edited);
    const png=await agent<string>('prefab.capture');expect(png.startsWith('data:image/png;base64,')).toBe(true);const image=Buffer.from(png.split(',')[1],'base64');expect(image.length).toBeGreaterThan(1000);await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/agent-flow-capture.png`,image);
    const lua=(await fs.readFile(path.join(`${process.env.MILIASTRA_TEST_ROOT}/workspace/library`,art),'utf8'));expect(lua).toContain(node.kind==='text'?'Agent 回归已编辑':'210');
    const hashes=Object.fromEntries(await Promise.all(['server/storage.ts','server/main.ts','src/App.tsx','src/PrefabPanel.tsx','src/runtime/timeline.ts'].map(async f=>[f,createHash('sha256').update(await fs.readFile(f)).digest('hex')])));
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/agent-flow.json`,JSON.stringify({requirements:['R02','R03','R09','R12'],at:new Date().toISOString(),environment:{node:process.version,platform:process.platform},command:'npx playwright test tests/browser/agent-flow.spec.ts',hashes,calls,imported:id,exported,logs,edited,expectation:'real copy input changes page, saved Lua reopens identically, PNG produced',result:'passed'},null,2));
    await expect(page.getByRole('alert')).toHaveCount(0);
  }finally{
    // Only this test's UUID-named copies are removed. Original samples are untouched.
    for(const [root,relative]of [[`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`,id],[`${process.env.MILIASTRA_TEST_ROOT}/workspace/library`,art]] as const){const absoluteRoot=path.resolve(root),target=path.resolve(root,relative);if(!inside(absoluteRoot,target)||!relative.startsWith('agent-e2e-'))throw new Error('Unsafe fixture cleanup');await fs.rm(target,{recursive:true,force:true});}
    if(exported){const root=path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/exports`),target=path.resolve(exported.directory);if(!inside(root,target))throw new Error('Unsafe export cleanup');await fs.rm(target,{recursive:true,force:true});await fs.rm(target+'.manifest.json',{force:true});}
  }
});
