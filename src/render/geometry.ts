import type {SceneNode} from '../runtime/types';
// Normalized coordinates match the six reconstructed SVG silhouettes.
export const polygons:Record<number,number[]>={
  100001:[0,0,170,0,170,170,0,170],100003:[85,0,170,170,0,170],
  100004:[85,0,105,65,170,85,105,105,85,170,65,105,0,85,65,65],
  100005:[85,0,105,59,167,59,117,96,136,155,85,119,34,155,53,96,3,59,65,59],
};
export function primitiveContains(id:number,x:number,y:number){
  if(x<0||x>1||y<0||y>1)return false;
  const distance=(x-.5)**2+(y-.5)**2;
  if(id===100002)return distance<=.25;
  if(id===100006)return distance<=.25&&distance>=.16;
  const polygon=polygons[id]??polygons[100001];x*=170;y*=170;let inside=false;
  for(let i=0,j=polygon.length-2;i<polygon.length;j=i,i+=2){const ax=polygon[i],ay=polygon[i+1],bx=polygon[j],by=polygon[j+1];if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;}
  return inside;
}
export function fillRect(n:Pick<SceneNode,'fillType'|'fillAmount'|'fillHorizontalType'|'fillVerticalType'>){
  const a=Math.max(0,Math.min(1,n.fillAmount??1));
  if(n.fillType==='Horizontal')return{x:n.fillHorizontalType==='Right'?1-a:0,y:0,width:a,height:1};
  if(n.fillType==='Vertical')return{x:0,y:n.fillVerticalType==='Top'?0:1-a,width:1,height:a};
  return{x:0,y:0,width:1,height:1};
}
export function maskContains(n:SceneNode,x:number,y:number){const r=fillRect(n);const fill=x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height;return fill&&(primitiveContains(n.imageId,x,y)!==Boolean(n.reverseMaskArea));}
