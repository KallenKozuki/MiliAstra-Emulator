import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {inside} from '../../server/storage';
import type {RuntimeSnapshot} from '../../src/runtime/types';
async function cmd<T=any>(page:Page,name:string,args:unknown={}):Promise<T>{return page.evaluate(({name,args})=>window.miliastra.command<T>(name,args),{name,args});}

test('114 screenshot icons preserve transparency, IDs, default sizes, tint and primitive calibration isolation',async({page,request})=>{
  const id='icons-e2e-'+randomUUID(),file=path.join(os.tmpdir(),id+'.lua');
  const browserErrors:string[]=[];page.on('pageerror',e=>browserErrors.push(e.message));
  await fs.writeFile(file,`function OnStart()
 for i=1,114 do
  local c=game.InstantiateClientUIControl(Prefab_Image,script.object);c.name="Icon"..i;c:SetActive(true)
  c:SetAnchoredPosition(-440+((i-1)%12)*80,360-math.floor((i-1)/12)*80);c:SetSizeDelta(48,48);c:SetImage(Enum.ImageSource.StaticReference,100100+i)
  if i==1 then c.imageColor=Color(0,200,160,128) end
 end
 local missing=game.InstantiateClientUIControl(Prefab_Image,script.object);missing.name="Missing";missing:SetActive(true);missing:SetAnchoredPosition(600,0);missing:SetImage(Enum.ImageSource.StaticReference,999999)
end`);
  try{
    const index=await(await request.get('/assets/function-monochrome/index.json')).json();
    expect(index.map((a:any)=>[a.id,a.category,a.defaultSize])).toEqual(Array.from({length:114},(_,i)=>[100101+i,'功能图片-单色',i<40?[21.33,21.33]:i<50?[32,32]:[42.67,42.67]]));
    await page.goto('/');await expect(page.getByText('本地服务已连接',{exact:true})).toBeVisible();
    await expect(page.getByRole('tab',{name:'功能图片-单色 114'})).toHaveAttribute('aria-selected','true');
    expect(await cmd<any[]>(page,'assets.list')).toHaveLength(120);
    await page.getByLabel('搜索图片资源').fill('100129');await page.getByRole('button',{name:'圆点 100129',exact:true}).click();
    await expect(page.locator('.inspector-content')).toContainText('21.33');expect(await page.locator('.asset-card').count()).toBe(1);
    const batch=JSON.parse(await fs.readFile('assets-source/function-monochrome/batch.json','utf8'));
    const originals=Object.fromEntries(await Promise.all([...new Set<string>(index.map((a:any)=>a.source.file))].map(async file=>[file,{url:'data:image/png;base64,'+(await fs.readFile(file)).toString('base64'),background:batch.sheets.find((sheet:any)=>file.endsWith('/'+sheet.file)).background??batch.background}])));
    const pixels=await page.evaluate(async({index,originals})=>Promise.all(index.map(async(a:any)=>{
      const img=new Image();img.src=a.url;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0);const d=ctx.getImageData(0,0,c.width,c.height).data;
      let area=0,border=0,soft=0,maxAlpha=0;
      for(let p=0;p<d.length;p+=4){const x=p/4%c.width,y=Math.floor(p/4/c.width),alpha=d[p+3];if(alpha>2)area++;if(alpha>2&&alpha<250)soft++;maxAlpha=Math.max(maxAlpha,alpha);if(x===0||x===c.width-1||y===0||y===c.height-1)border=Math.max(border,alpha);if(alpha&&!(d[p]===255&&d[p+1]===255&&d[p+2]===255))throw new Error('Non-white tint base');}
      // Compare composited output to the provided pixels, not to the extraction formula.
      const source=originals[a.source.file],reference=new Image();reference.src=source.url;await reference.decode();
      const ref=document.createElement('canvas');ref.width=c.width;ref.height=c.height;const rc=ref.getContext('2d')!;rc.drawImage(reference,...a.source.crop as [number,number,number,number],0,0,c.width,c.height);
      const original=rc.getImageData(0,0,c.width,c.height).data;
      for(let y=0;y<c.height;y++){const bg=a.source.method.includes('row-sampled')?[0,1,2].map(channel=>[0,1,c.width-2,c.width-1].reduce((sum,x)=>sum+original[(y*c.width+x)*4+channel],0)/4):source.background;ctx.fillStyle='rgb('+bg.join(',')+')';ctx.fillRect(0,y,c.width,1);}ctx.drawImage(img,0,0);const composite=ctx.getImageData(0,0,c.width,c.height).data;
      let sourceError=0;for(let p=0;p<original.length;p++)if(p%4!==3)sourceError=Math.max(sourceError,Math.abs(original[p]-composite[p]));
      return{id:a.id,size:[c.width,c.height],area,border,soft,maxAlpha,sourceError};
    })),{index,originals});
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/monochrome-pixel-comparison.json`,JSON.stringify(pixels,null,2));
    for(const sample of pixels){expect(sample.size).toEqual(sample.id<100141?[32,32]:sample.id<100151?[48,48]:[64,64]);expect(sample.border).toBe(0);expect(sample.area).toBeGreaterThan(15);expect(sample.soft).toBeGreaterThan(0);expect(sample.sourceError,'source pixel mismatch for '+sample.id).toBeLessThanOrEqual(4);}
    expect(pixels.find(p=>p.id===100129)!.area).toBeLessThan(pixels.find(p=>p.id===100101)!.area/2);
    await page.getByLabel('搜索图片资源').fill('');await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/function-monochrome-library.png`,fullPage:true});
    await cmd(page,'project.import',{source:file,id});await cmd(page,'project.open',{id});await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();await cmd(page,'runtime.pause');
    const state=await cmd<RuntimeSnapshot>(page,'runtime.snapshot');expect(state.errors).toBe(0);expect(state.nodes.filter(n=>n.name.startsWith('Icon'))).toHaveLength(114);
    expect(state.logs.filter(l=>l.kind==='asset').map(l=>l.message)).toEqual(['Missing image 999999']);
    await expect(page.getByText('缺失图片 1',{exact:true})).toBeVisible();
    const flat=await cmd<string>(page,'runtime.capture');await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/function-monochrome-runtime.png`,Buffer.from(flat.split(',')[1],'base64'));
    const whiteCounts=await page.evaluate(async({url})=>{
      const image=new Image();image.src=url;await image.decode();const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d')!;ctx.drawImage(image,0,0);
      const bounds=document.querySelector('.runtime-stage canvas')!.getBoundingClientRect(),counts=[];
      for(let i=1;i<=114;i++){
        const x=360+((i-1)%12)*80,y=810-Math.floor((i-1)/12)*80;
        const a=await window.miliastra.command<{x:number;y:number}>('runtime.screenPoint',{x:x-24,y:y+24}),b=await window.miliastra.command<{x:number;y:number}>('runtime.screenPoint',{x:x+24,y:y-24});
        const data=ctx.getImageData(Math.round((a.x-bounds.left)*image.width/bounds.width),Math.round((a.y-bounds.top)*image.height/bounds.height),Math.max(1,Math.round((b.x-a.x)*image.width/bounds.width)),Math.max(1,Math.round((b.y-a.y)*image.height/bounds.height))).data;
        let count=0;for(let p=0;p<data.length;p+=4)if(i===1?data[p]<30&&data[p+1]>70&&data[p+2]>50:data[p]>180&&Math.abs(data[p]-data[p+1])<5&&Math.abs(data[p+1]-data[p+2])<5)count++;counts.push(count);
      }
      return counts;
    },{url:flat});
    for(const count of whiteCounts)expect(count).toBeGreaterThan(3);
    await cmd(page,'view.open',{id:'assets'});await page.getByRole('tab',{name:'基础图元 6'}).click();await cmd(page,'assets.calibrate',{bottomAlpha:0});await cmd(page,'view.open',{id:'preview'});await cmd(page,'runtime.reload');await cmd(page,'runtime.pause');
    expect(await cmd<string>(page,'runtime.capture')).toBe(flat);
    await page.reload();await expect(page.getByText('本地服务已连接',{exact:true})).toBeVisible();expect((await cmd<any>(page,'assets.get',{id:100140})).defaultSize).toEqual([21.33,21.33]);
    expect((await cmd<any>(page,'assets.get',{id:100141})).defaultSize).toEqual([32,32]);expect((await cmd<any>(page,'assets.get',{id:100214})).defaultSize).toEqual([42.67,42.67]);expect((await cmd<any>(page,'assets.get',{id:100151})).source.file).toContain('100151-corrected.png');
    expect(browserErrors).toEqual([]);
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/function-monochrome-validation.json`,JSON.stringify({result:'passed',count:114,pixels,renderedPixelCounts:whiteCounts,calibrationDoesNotAffectIcons:true,unknownId:999999,browserErrors},null,2));
  }finally{const target=path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`,id);if(!inside(path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`),target)||!inside(os.tmpdir(),file))throw new Error('Unsafe icons fixture cleanup');await fs.rm(target,{recursive:true,force:true});await fs.rm(file,{force:true});}
});
test('six 170px primitives, transformed colors and per-project gradient calibration persist and render',async({page,request})=>{
  const id='primitives-e2e-'+randomUUID(),file=path.join(os.tmpdir(),id+'.lua');
  const browserErrors:string[]=[];page.on('pageerror',e=>browserErrors.push(e.message));
  await fs.writeFile(file,`function OnStart()
 for i=1,6 do
  local c=game.InstantiateClientUIControl(Prefab_Image,script.object);c.name="Primitive"..i;c:SetActive(true);c:SetAnchoredPosition(-500+(i-1)*200,120);c:SetImage(Enum.ImageSource.StaticReference,100000+i)
  local t=game.InstantiateClientUIControl(Prefab_Image,script.object);t.name="Transform"..i;t:SetActive(true);t:SetAnchoredPosition(-500+(i-1)*200,-120);t:SetImage(Enum.ImageSource.StaticReference,100000+i);t:SetLocalScale(1.3,.7,1);t:SetLocalRotation(0,0,35);t.imageColor=Color(0,200,160,128)
 end
end`);
  try{
    const index=await(await request.get('/assets/primitives/index.json')).json();expect(index.map((p:any)=>[p.id,p.defaultSize])).toEqual(Array.from({length:6},(_,i)=>[100001+i,[170,170]]));
    await page.goto('/');await expect(page.getByText('本地服务已连接',{exact:true})).toBeVisible();await cmd(page,'project.import',{source:file,id});await cmd(page,'project.open',{id});await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();await cmd(page,'runtime.pause');
    const s=await cmd<RuntimeSnapshot>(page,'runtime.snapshot');expect(s.errors).toBe(0);expect(s.nodes.filter(n=>n.kind==='image').every(n=>n.width===170&&n.height===170)).toBe(true);expect(s.nodes.filter(n=>n.name.startsWith('Transform')).every(n=>n.rotation===35&&n.scaleX===1.3&&n.scaleY===.7&&n.imageColor[3]===128)).toBe(true);
    const flat=await cmd<string>(page,'runtime.capture');await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/six-primitives-flat.png`,Buffer.from(flat.split(',')[1],'base64'));
    await cmd(page,'view.open',{id:'assets'});await page.getByRole('tab',{name:'基础图元 6'}).click();await expect(page.getByText('截图渐变校准',{exact:true})).toBeVisible();await cmd(page,'assets.calibrate',{bottomAlpha:0});await cmd(page,'view.open',{id:'preview'});const calibrated=await cmd<RuntimeSnapshot>(page,'runtime.reload');expect(calibrated.primitiveBottomAlpha).toBe(0);const gradient=await cmd<string>(page,'runtime.capture');expect(gradient).not.toBe(flat);
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/six-primitives-gradient.png`,Buffer.from(gradient.split(',')[1],'base64'));
    const samples=await page.evaluate(async({url})=>{const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d')!;ctx.drawImage(img,0,0);const points=await Promise.all([160,50].map(y=>window.miliastra.command<{x:number;y:number}>('runtime.screenPoint',{x:300,y:450+y})));const bounds=document.querySelector('.runtime-stage canvas')!.getBoundingClientRect();return points.map(p=>Array.from(ctx.getImageData(Math.floor((p.x-bounds.left)*img.width/bounds.width),Math.floor((p.y-bounds.top)*img.height/bounds.height),1,1).data));},{url:gradient});
    expect(samples[0][0]).toBeGreaterThan(245);expect(samples[1][0]).toBeLessThan(100);
    await page.reload();await expect(page.getByText('本地服务已连接',{exact:true})).toBeVisible();await cmd(page,'project.open',{id});await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();await cmd(page,'runtime.pause');expect((await cmd<RuntimeSnapshot>(page,'runtime.snapshot')).primitiveBottomAlpha).toBe(0);expect(browserErrors).toEqual([]);
    await fs.writeFile(`${process.env.MILIASTRA_TEST_ROOT}/evidence/primitives-calibration.json`,JSON.stringify({requirements:['R04'],index,samples,transformed:s.nodes.filter(n=>n.name.startsWith('Transform')),persistedBottomAlpha:0,browserErrors},null,2));
  }finally{const project=path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`,id);if(!inside(path.resolve(`${process.env.MILIASTRA_TEST_ROOT}/workspace/projects`),project)||!inside(os.tmpdir(),file))throw new Error('Unsafe primitives fixture cleanup');await fs.rm(project,{recursive:true,force:true});await fs.rm(file,{force:true});}
});
