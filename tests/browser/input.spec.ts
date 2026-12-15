import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {inside} from '../../server/storage';
import type {RuntimeSnapshot} from '../../src/runtime/types';
async function cmd<T=unknown>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command<T>(name,args),{name,args});}
test.use({hasTouch:true});
test('single Lua import, startup lifecycle, physical keyboard, touch and standard gamepad input reach Lua',async({page})=>{
  const id='input-e2e-'+randomUUID(),file=path.join(os.tmpdir(),id+'.lua');
  await fs.writeFile(file,`function OnInit() assert(#script.object:GetScripts()==0);print("lifecycle:init") end
function OnStart()
 print("lifecycle:start");assert(#script.object:GetScripts()==1);script.object.showCursor=true
 local image=game.InstantiateClientUIControl(Prefab_Image,script.object);image:SetActive(true);image:SetSizeDelta(200,120);image.imageColor=Color(80,180,150,255)
 local cursor=game.InstantiateClientUIControl(Prefab_CursorArea,script.object);cursor:SetActive(true);cursor.name="InputTarget";cursor:SetSizeDelta(200,120)
 assert(typeof(cursor)=="ClientUICursorEventAreaControl")
 cursor:AddCursorEventListener(Enum.CursorEventType.CursorDown,function(e)print("touch:"..e.touchId)end)
 for _,key in ipairs({"KeyboardCraftspersonKey1Down","KeyboardCraftspersonKey1Up","KeyboardCraftspersonKey37Down","KeyboardJumpKeyDown","ControllerCraftspersonKey4Down","ControllerCraftspersonKey4Up","KeyboardNormalAttackKeyDown","KeyboardNormalAttackKeyUp"})do script.object:AddKeyEventListener(Enum.KeyEventType[key],function()print("key:"..key)end)end
end
function OnEnable() print("lifecycle:enable") end`);
  try{
    await page.addInitScript(()=>{(window as any).__pad=[];Object.defineProperty(navigator,'getGamepads',{value:()=>[{mapping:'standard',buttons:Array.from({length:16},(_,i)=>({pressed:(window as any).__pad.includes(i),value:(window as any).__pad.includes(i)?1:0}))}]});});
    await page.goto('/');await expect(page.getByText('本地服务已连接',{exact:true})).toBeVisible();await cmd(page,'project.import',{source:file,id});await cmd(page,'project.open',{id});await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();await cmd(page,'runtime.pause');
    let s=await cmd<RuntimeSnapshot>(page,'runtime.snapshot');expect(s.logs.filter(l=>l.message.startsWith('lifecycle:')).map(l=>l.message)).toEqual(['lifecycle:init','lifecycle:start','lifecycle:enable']);
    const target=s.nodes.find(n=>n.name==='InputTarget')!,point=await cmd<{x:number;y:number}>(page,'runtime.locate',{id:target.id});await page.mouse.click(point.x,point.y);await page.keyboard.press('1');await page.keyboard.press('ArrowDown');await page.keyboard.press('Space');
    await page.touchscreen.tap(point.x,point.y);await page.evaluate(()=>{(window as any).__pad=[4,3];});
    await expect.poll(async()=>(await cmd<RuntimeSnapshot>(page,'runtime.snapshot')).logs.some(l=>l.message==='key:ControllerCraftspersonKey4Down')).toBe(true);
    await page.evaluate(()=>{(window as any).__pad=[];});await expect.poll(async()=>(await cmd<RuntimeSnapshot>(page,'runtime.snapshot')).logs.some(l=>l.message==='key:ControllerCraftspersonKey4Up')).toBe(true);
    s=await cmd(page,'runtime.snapshot');expect(s.errors).toBe(0);for(const key of ['KeyboardCraftspersonKey1Down','KeyboardCraftspersonKey1Up','KeyboardCraftspersonKey37Down','KeyboardJumpKeyDown','KeyboardNormalAttackKeyDown','KeyboardNormalAttackKeyUp'])expect(s.logs.some(l=>l.message==='key:'+key)).toBe(true);
    expect(s.logs.some(l=>/^touch:[1-9]/.test(l.message))).toBe(true);expect(s.logs.filter(l=>l.message==='key:ControllerCraftspersonKey4Down')).toHaveLength(1);
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/browser-input-contract.json`,JSON.stringify({requirements:['R03','R06'],source:file,snapshot:s,gamepad:'standard mapping injected through navigator.getGamepads, not physical hardware'},null,2));await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/browser-input-contract.png`,fullPage:true});
  }finally{const project=path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`,id);if(!inside(path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`),project)||!inside(os.tmpdir(),file))throw new Error('Unsafe input fixture cleanup');await fs.rm(project,{recursive:true,force:true});await fs.rm(file,{force:true});}
});
