import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { primitives } from '../src/shared/primitives.ts';

// Explicit offline batch import only; normal startup/build never launches a browser.
if(process.argv.includes('--import-monochrome')){
  const {chromium}=await import('@playwright/test');
  const sourceDir='assets-source/function-monochrome',outputDir='public/assets/function-monochrome';
  const batch=JSON.parse(await fs.readFile(path.join(sourceDir,'batch.json'),'utf8')) as {
    category:string;defaultSize:[number,number];sizeSource:string;cropSize:number;background:number[];foreground:number[];
    sheets:{file:string;firstId:number;count:number;columns:number;origin:number[];step:number[];cropSize?:number;defaultSize?:[number,number];background?:number[];backgroundMode?:'row-sampled'}[];names:string[];
  };
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage();const entries:unknown[]=[];let nameIndex=0;
    await fs.mkdir(outputDir,{recursive:true});
    for(const sheet of batch.sheets){
      const cropSize=sheet.cropSize??batch.cropSize,defaultSize=sheet.defaultSize??batch.defaultSize;
      const source=await fs.readFile(path.join(sourceDir,sheet.file));
      const extracted=await page.evaluate(async({url,sheet,batch})=>{
        const image=new Image();image.src=url;await image.decode();
        const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
        const ctx=canvas.getContext('2d',{willReadFrequently:true})!;ctx.drawImage(image,0,0);
        const result=[];
        for(let i=0;i<sheet.count;i++){
          const size=sheet.cropSize??batch.cropSize,background=sheet.background??batch.background;
          const x=Math.round(sheet.origin[0]+(i%sheet.columns)*sheet.step[0]-size/2);
          const y=Math.round(sheet.origin[1]+Math.floor(i/sheet.columns)*sheet.step[1]-size/2);
          if(x<0||y<0||x+size>image.width||y+size>image.height)throw new Error('裁切超出截图');
          const pixels=ctx.getImageData(x,y,size,size),out=document.createElement('canvas');out.width=out.height=size;
          // Larger thumbnails reach the card's dark bottom gradient. Sample clean
          // margins per row before mutating pixels; never bake that card into alpha.
          const rowBackgrounds=Array.from({length:size},(_,row)=>background.map((base,c)=>sheet.backgroundMode==='row-sampled'?[0,1,size-2,size-1].reduce((sum,col)=>sum+pixels.data[(row*size+col)*4+c],0)/4:base));
          let visible=0;const bounds=[size,size,-1,-1];
          for(let p=0;p<pixels.data.length;p+=4){
            let numerator=0,denominator=0;
            for(let c=0;c<3;c++){
              const base=rowBackgrounds[Math.floor(p/4/size)][c],delta=batch.foreground[c]-base;
              numerator+=(pixels.data[p+c]-base)*delta;denominator+=delta*delta;
            }
            let a=Math.max(0,Math.min(255,Math.round(255*numerator/denominator)));
            if(sheet.backgroundMode==='row-sampled'&&a<=2)a=0;
            pixels.data[p]=pixels.data[p+1]=pixels.data[p+2]=255;pixels.data[p+3]=a;
            if(a>2){visible++;const px=p/4%size,py=Math.floor(p/4/size);bounds[0]=Math.min(bounds[0],px);bounds[1]=Math.min(bounds[1],py);bounds[2]=Math.max(bounds[2],px);bounds[3]=Math.max(bounds[3],py);}
          }
          if(!visible||bounds[0]===0||bounds[1]===0||bounds[2]===size-1||bounds[3]===size-1)throw new Error(`资源 ${sheet.firstId+i} 为空或碰到裁切边界`);
          out.getContext('2d')!.putImageData(pixels,0,0);
          result.push({id:sheet.firstId+i,png:out.toDataURL('image/png'),crop:[x,y,size,size],contentBounds:bounds});
        }
        return result;
      },{url:`data:image/png;base64,${source.toString('base64')}`,sheet,batch});
      for(const icon of extracted){
        await fs.writeFile(path.join(outputDir,`${icon.id}.png`),Buffer.from(icon.png.split(',')[1],'base64'));
        entries.push({id:icon.id,name:batch.names[nameIndex++],category:batch.category,defaultSize,sizeSource:batch.sizeSource,pixelSize:[cropSize,cropSize],url:`/assets/function-monochrome/${icon.id}.png`,format:'PNG',fidelity:'screenshot-reconstructed',source:{file:`${sourceDir}/${sheet.file}`,sha256:createHash('sha256').update(source).digest('hex'),crop:icon.crop,contentBounds:icon.contentBounds,method:sheet.backgroundMode==='row-sampled'?'white-over-row-sampled-background-alpha':'white-over-flat-background-alpha'}});
      }
    }
    if(nameIndex!==batch.names.length)throw new Error('资源数量与名称数量不一致');
    await fs.writeFile(path.join(outputDir,'index.json'),JSON.stringify(entries,null,2)+'\n');
    console.log(`已导入 ${entries.length} 张截图资源，默认尺寸按各截图的批次说明保存`);
  }finally{await browser.close();}
}
await fs.mkdir('public/assets/primitives',{recursive:true});
await fs.copyFile('node_modules/rainsi-lua/wasm/lua-5.3.6.wasm','public/assets/lua-5.3.6.wasm');
for(const p of primitives)await fs.writeFile(`public/assets/primitives/${p.id}.svg`,p.svg);
await fs.writeFile('public/assets/primitives/index.json',JSON.stringify(primitives.map(({svg,...p})=>({...p,file:`${p.id}.svg`})),null,2)+'\n');
console.log('Lua 5.3.6 WASM 与六图元已本地化');
