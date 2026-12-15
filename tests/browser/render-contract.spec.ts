import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {inside} from '../../server/storage';
import type {RuntimeSnapshot} from '../../src/runtime/types';
async function cmd<T=any>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command<T>(name,args),{name,args});}
test('parent shape masks, inverse masks, fill, inherited alpha, cursor and key barriers match displayed pixels',async({page})=>{
  const id='render-e2e-'+randomUUID(),file=path.join(os.tmpdir(),id+'.lua');
  await fs.writeFile(file,`local mask,barrier
local function image(name,parent,x,y,w,h,id,color)
 local c=game.InstantiateClientUIControl(Prefab_Image,parent);c.name=name;c:SetActive(true);c:SetAnchoredPosition(x,y);c:SetSizeDelta(w,h);c:SetImage(Enum.ImageSource.StaticReference,id);c.imageColor=color;return c
end
local function cursor(name,parent,w,h)
 local c=game.InstantiateClientUIControl(Prefab_CursorArea,parent);c.name=name;c:SetActive(true);c:SetSizeDelta(w,h);c:AddCursorEventListener(Enum.CursorEventType.CursorClick,function()print(name..":click")end);return c
end
function OnStart()
 image("Background",script.object,0,0,1600,900,100001,Color(0,0,0,255));cursor("Behind",script.object,1600,900)
 mask=image("CircleMask",script.object,-400,100,200,200,100002,Color(255,255,255,255));mask.enableMask=true
 image("MaskedRed",mask,0,0,300,300,100001,Color(255,0,0,255));cursor("MaskedHit",mask,300,300)
 local reverse=image("Inverse",script.object,-100,100,200,200,100002,Color(255,255,255,255));reverse.enableMask=true;reverse.reverseMaskArea=true
 image("InverseBlue",reverse,0,0,300,300,100001,Color(0,0,255,255))
 local fill=image("HalfFill",script.object,200,100,200,200,100001,Color(255,0,0,255));fill.fillType=Enum.ImageFillType.Horizontal;fill.fillAmount=.5
 local alpha=image("AlphaParent",script.object,-400,-200,200,100,100001,Color(255,255,255,128));image("AlphaChild",alpha,0,0,200,100,100001,Color(0,255,0,255))
 barrier=game.InstantiateClientUIControl(Prefab_Container,script.object);barrier.name="Barrier";barrier:SetActive(true);barrier:SetAnchoredPosition(300,-200);barrier:SetSizeDelta(200,100);barrier.disableCursorEventPassthrough=true;barrier.disableKeyEventPassthrough=true
 script.object:AddKeyEventListener(Enum.KeyEventType.KeyboardCraftspersonKey1Down,function()print("behind:key")end)
 barrier:AddKeyEventListener(Enum.KeyEventType.KeyboardCraftspersonKey1Down,function()print("barrier:key")end)
end
function HideMask()mask:SetVisible(false)end
function MoveMask()
 mask:SetVisible(true);mask:SetAnchoredPosition(-400,300)
 mask:GetChild("MaskedRed").imageColor=Color(0,255,0,255)
 script.object:GetChild("HalfFill").fillAmount=1
end
function ShiftPivot()mask:SetPivot(0,.5)end
function LowerMask()mask:SetAsFirstSibling()end
function DisableCursor()script.object.showCursor=false end
function Unsupported()pcall(function()mask.enableSoftEdge=true end)end`);
  const browserErrors:string[]=[];page.on('pageerror',e=>browserErrors.push(e.message));
  try{
    await page.goto('/');await expect(page.getByText('本地服务已连接',{exact:true})).toBeVisible();await cmd(page,'project.import',{source:file,id});await cmd(page,'project.open',{id});await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();await cmd(page,'runtime.pause');
    const at=async(x:number,y:number)=>cmd<{x:number;y:number}>(page,'runtime.screenPoint',{x:x+800,y:y+450});
    const capture=await cmd<string>(page,'runtime.capture');
    const points=await Promise.all([[-400,100],[-490,190],[-100,100],[-220,100],[150,100],[250,100],[-400,-200]].map(([x,y])=>at(x,y)));
    const sample=(url:string,points:{x:number;y:number}[])=>page.evaluate(async({url,points})=>{const image=new Image();image.src=url;await image.decode();const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d')!;ctx.drawImage(image,0,0);const bounds=document.querySelector('.runtime-stage canvas')!.getBoundingClientRect();return points.map(p=>Array.from(ctx.getImageData(Math.floor((p.x-bounds.left)*image.width/bounds.width),Math.floor((p.y-bounds.top)*image.height/bounds.height),1,1).data));},{url,points});
    const pixels=await sample(capture,points);
    expect(pixels.slice(0,6)).toEqual([[255,0,0,255],[0,0,0,255],[0,0,0,255],[0,0,255,255],[255,0,0,255],[0,0,0,255]]);
    // Parent white and child green both inherit alpha 128/255 and blend in order.
    const alpha=128/255,expectedAlphaPixel=[255*alpha*(1-alpha),255*(alpha+alpha*(1-alpha)),255*alpha*(1-alpha)];
    for(let channel=0;channel<3;channel++)expect(Math.abs(pixels[6][channel]-expectedAlphaPixel[channel])).toBeLessThanOrEqual(1);
    expect((await cmd(page,'runtime.hit',points[0])).name).toBe('MaskedHit');expect((await cmd(page,'runtime.hit',points[1])).name).toBe('Behind');expect(await cmd(page,'runtime.hit',await at(300,-200))).toBeNull();
    await page.mouse.click(points[0].x,points[0].y);await page.keyboard.press('1');let s=await cmd<RuntimeSnapshot>(page,'runtime.snapshot');expect(s.logs.some(l=>l.message==='MaskedHit:click')).toBe(true);expect(s.logs.some(l=>l.message==='barrier:key')).toBe(true);expect(s.logs.some(l=>l.message==='behind:key')).toBe(false);
    await cmd(page,'runtime.invoke',{path:id,method:'HideMask'});expect((await cmd(page,'runtime.hit',points[0])).name).toBe('Behind');
    const moved=await at(-400,300),shifted=await at(-230,300);
    await cmd(page,'runtime.invoke',{path:id,method:'MoveMask'});
    expect(await sample(await cmd<string>(page,'runtime.capture'),[points[0],moved,points[5]])).toEqual([[0,0,0,255],[0,255,0,255],[255,0,0,255]]);
    expect((await cmd(page,'runtime.hit',moved)).name).toBe('MaskedHit');
    await cmd(page,'runtime.invoke',{path:id,method:'ShiftPivot'});
    expect((await cmd(page,'runtime.hit',shifted)).name).toBe('MaskedHit');
    expect(await sample(await cmd<string>(page,'runtime.capture'),[shifted])).toEqual([[0,255,0,255]]);
    await cmd(page,'runtime.invoke',{path:id,method:'LowerMask'});
    expect((await cmd(page,'runtime.hit',shifted)).name).toBe('Behind');
    expect(await sample(await cmd<string>(page,'runtime.capture'),[shifted])).toEqual([[0,0,0,255]]);
    await cmd(page,'runtime.invoke',{path:id,method:'DisableCursor'});await page.mouse.click(points[0].x,points[0].y);s=await cmd(page,'runtime.snapshot');expect(s.logs.some(l=>l.message==='Behind:click')).toBe(false);expect(s.errors).toBe(0);
    await cmd(page,'runtime.invoke',{path:id,method:'Unsupported'});s=await cmd(page,'runtime.snapshot');expect(s.logs.some(l=>l.kind==='unsupported'&&l.message.includes('enableSoftEdge')&&l.source?.endsWith('.lua'))).toBe(true);
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/render-contract.png`,Buffer.from(capture.split(',')[1],'base64'));await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/render-contract.json`,JSON.stringify({requirements:['R04','R06','R08'],pixels,points,logs:s.logs,browserErrors},null,2));expect(browserErrors).toEqual([]);
    const wide=await cmd<RuntimeSnapshot>(page,'runtime.reload',{aspect:'21:9'});expect(wide.width).toBe(2100);expect(wide.height).toBe(900);expect(wide.errors).toBe(0);await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/render-21-9.png`,fullPage:true});
  }finally{const project=path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`,id);if(!inside(path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`),project)||!inside(os.tmpdir(),file))throw new Error('Unsafe render fixture cleanup');await fs.rm(project,{recursive:true,force:true});await fs.rm(file,{force:true});}
});
