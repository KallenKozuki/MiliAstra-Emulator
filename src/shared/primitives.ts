export interface Primitive { id:number; name:string; defaultSize:[number,number]; svg:string; fidelity:'reconstructed' }
const paths = [
  ['方形','<rect x="0" y="0" width="170" height="170"/>'],
  ['圆形','<circle cx="85" cy="85" r="85"/>'],
  ['三角形','<path d="M85 0 170 170 0 170Z"/>'],
  ['四角星','<path d="M85 0 105 65 170 85 105 105 85 170 65 105 0 85 65 65Z"/>'],
  ['五角星','<path d="M85 0 105 59 167 59 117 96 136 155 85 119 34 155 53 96 3 59 65 59Z"/>'],
  ['圆环','<path fill-rule="evenodd" d="M85 0a85 85 0 1 0 0 170A85 85 0 0 0 85 0Zm0 17a68 68 0 1 1 0 136A68 68 0 0 1 85 17Z"/>'],
] as const;
export const primitives:Primitive[]=paths.map(([name,shape],i)=>({
  id:100001+i,name,defaultSize:[170,170],fidelity:'reconstructed',
  svg:`<svg xmlns="http://www.w3.org/2000/svg" width="170" height="170" viewBox="0 0 170 170"><g fill="white">${shape}</g></svg>`,
}));
export function calibratedSvg(p:Primitive,bottomAlpha=1){
  const alpha=Math.max(0,Math.min(1,bottomAlpha));if(alpha===1)return p.svg;
  return p.svg.replace('<g fill="white">',`<defs><linearGradient id="calibration" x1="0" y1="0" x2="0" y2="1"><stop offset="0.5" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="${alpha}"/></linearGradient></defs><g fill="url(#calibration)">`);
}
export const primitiveUrl=(p:Primitive,bottomAlpha=1)=>`data:image/svg+xml;charset=utf-8,${encodeURIComponent(calibratedSvg(p,bottomAlpha))}`;
// Solid white is the calibration baseline. Card overlays in the reference are not baked into alpha.
