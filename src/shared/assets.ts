import monochrome from '../../public/assets/function-monochrome/index.json' with {type:'json'};
import { primitives } from './primitives';

export interface ImageAsset {
  id:number;
  name:string;
  category:string;
  defaultSize:number[];
  pixelSize:number[];
  url:string;
  format:string;
  fidelity:string;
  sizeSource:string;
  source?:{file:string;sha256:string;crop:number[];contentBounds:number[];method:string};
}

// One registry drives the browser, renderer, Lua diagnostics and agent queries.
export const imageAssets:readonly ImageAsset[]=[
  ...primitives.map(p=>({id:p.id,name:p.name,category:'基础图元',defaultSize:p.defaultSize,pixelSize:[170,170],url:`/assets/primitives/${p.id}.svg`,format:'SVG',fidelity:p.fidelity,sizeSource:'用户确认'})),
  ...monochrome,
];
export const imageAssetById=new Map(imageAssets.map(asset=>[asset.id,asset]));
if(imageAssetById.size!==imageAssets.length)throw new Error('图片资源 ID 重复');
export const imageCategories=[...new Set(imageAssets.map(asset=>asset.category))];
export const hasImageAsset=(id:number)=>imageAssetById.has(id);
