import type { ArtNode } from './prefab';
/** Pointer delta is expressed in the parent UI coordinates (positive Y up). */
export function scaleFromDrag(node:ArtNode,corner:number,dimensions:[number,number],delta:{x:number;y:number},uniform=false):[number,number]{
  const angle=-node.rotation*Math.PI/180,x=delta.x*Math.cos(angle)-delta.y*Math.sin(angle),y=delta.x*Math.sin(angle)+delta.y*Math.cos(angle);
  const ux=((corner===1||corner===2?1:0)-node.pivot[0])*dimensions[0],uy=((corner<2?1:0)-node.pivot[1])*dimensions[1];
  let sx=Math.abs(ux)>.001?node.scale[0]+x/ux:node.scale[0],sy=Math.abs(uy)>.001?node.scale[1]+y/uy:node.scale[1];
  if(uniform){const factor=Math.abs(sx-node.scale[0])>Math.abs(sy-node.scale[1])?sx/(node.scale[0]||1):sy/(node.scale[1]||1);sx=node.scale[0]*factor;sy=node.scale[1]*factor;}
  // Keep inversion possible, but prevent a singular transform during manipulation.
  const clamp=(v:number)=>Math.abs(v)<.01?(v<0?-.01:.01):v;
  return[clamp(sx),clamp(sy)];
}
export function rotationFromDrag(original:number,start:{x:number;y:number},end:{x:number;y:number},snap=false){
  let delta=(Math.atan2(end.y,end.x)-Math.atan2(start.y,start.x))*180/Math.PI;
  delta=((delta+540)%360)-180;const value=original+delta;return snap?Math.round(value/15)*15:value;
}
