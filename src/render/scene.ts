import { Application, Assets, Container, Graphics, Rectangle, Sprite, Text, Texture, Point } from 'pixi.js';
import { primitives,primitiveUrl } from '../shared/primitives';
import { imageAssets } from '../shared/assets';
import type { SceneNode, RuntimeSnapshot } from '../runtime/types';
import {polygons,fillRect,maskContains} from './geometry';
interface Item {container:Container;clipped:Container;content:Container;visual?:Sprite|Text|Graphics;shapeMask?:Graphics;fillMask?:Graphics;background?:Graphics;node:SceneNode;width:number;height:number}
const rgb=(c:number[])=>((Math.round(c[0])&255)<<16)|((Math.round(c[1])&255)<<8)|(Math.round(c[2])&255);
const visible=(c:Container):boolean=>c.visible&&(!c.parent||visible(c.parent));
const sameColor=(a?:number[],b?:number[])=>a===b||!!a&&!!b&&a.every((v,i)=>v===b[i])&&a.length===b.length;

// mergeSnapshot preserves node and children references. A resized or repivoted
// parent also changes the local coordinates of otherwise unchanged children.
function localChanges(previous:RuntimeSnapshot,next:RuntimeSnapshot){
  if(previous.width!==next.width||previous.height!==next.height||previous.nodes.length!==next.nodes.length)return;
  const changed:SceneNode[]=[];
  for(let i=0;i<next.nodes.length;i++){
    const a=previous.nodes[i],b=next.nodes[i];
    if(a===b)continue;
    if(a.id!==b.id||a.parent!==b.parent||a.children!==b.children)return;
    if(b.children.length&&(a.width!==b.width||a.height!==b.height||a.pivotX!==b.pivotX||a.pivotY!==b.pivotY||
      a.anchorMinX!==b.anchorMinX||a.anchorMaxX!==b.anchorMaxX||a.anchorMinY!==b.anchorMinY||a.anchorMaxY!==b.anchorMaxY))return;
    changed.push(b);
  }
  return changed;
}

function sameVisual(a:SceneNode,b:SceneNode){
  if(a===b)return true;
  if(a.kind!==b.kind||a.pivotX!==b.pivotX||a.pivotY!==b.pivotY||a.enableMask!==b.enableMask)return false;
  if(b.kind==='image')return a.imageId===b.imageId&&a.reverseMaskArea===b.reverseMaskArea&&a.fillType===b.fillType&&
    a.fillAmount===b.fillAmount&&a.fillHorizontalType===b.fillHorizontalType&&a.fillVerticalType===b.fillVerticalType;
  if(b.kind==='text')return a.text===b.text&&a.fontSize===b.fontSize&&sameColor(a.fontColor,b.fontColor)&&sameColor(a.bgColor,b.bgColor)&&
    a.horizontalAlignment===b.horizontalAlignment&&a.verticalAlignment===b.verticalAlignment&&a.enableOutline===b.enableOutline&&
    sameColor(a.outlineColor,b.outlineColor)&&a.adaptiveFontSize===b.adaptiveFontSize&&a.minimumFontSize===b.minimumFontSize;
  return b.kind!=='effect'||a.animationPlaying===b.animationPlaying;
}
export class SceneRenderer {
  app=new Application();
  root=new Container();
  private overlay=new Graphics();
  private textures=new Map<number,Texture>();
  private items=new Map<number,Item>();
  private ordered:Item[]=[];
  private snapshot?:RuntimeSnapshot;
  private hits=false;
  private selected?:number;
  private selections=new Set<number>();
  private observer?:ResizeObserver;
  private disposed=false;
  private element?:HTMLElement;
  private camera={zoom:1,x:0,y:0};
  private calibration=1;
  private calibrationRequest=1;
  private calibrationLoad:Promise<void>=Promise.resolve();
  private baselineTextures=new Map<number,Texture>();
  private ownedTextures:Texture[]=[];
  async init(element:HTMLElement){
    this.element=element;
    await this.app.init({background:'#0b0e13',antialias:true,resolution:window.devicePixelRatio,autoDensity:true,preference:'webgl',preserveDrawingBuffer:true,autoStart:false});
    if(this.disposed){this.app.destroy(true);return;}
    element.appendChild(this.app.canvas);this.app.canvas.setAttribute('aria-label','千星游戏运行画布');this.app.canvas.setAttribute('role','img');
    this.app.stage.addChild(this.root,this.overlay);
    await Promise.all(imageAssets.map(async p=>this.textures.set(p.id,await Assets.load<Texture>(p.url))));
    this.baselineTextures=new Map(this.textures);
    if(this.disposed)return;
    this.observer=new ResizeObserver(()=>this.resize(element.clientWidth,element.clientHeight));this.observer.observe(element);this.resize(element.clientWidth,element.clientHeight);
  }
  private resize(width:number,height:number){
    if(this.disposed)return;this.app.renderer.resize(Math.max(1,width),Math.max(1,height));this.fit();this.app.render();
  }
  private fit(){
    if(!this.snapshot)return;const scale=Math.min(this.app.screen.width/this.snapshot.width,this.app.screen.height/this.snapshot.height);
    this.root.scale.set(scale*this.camera.zoom);this.root.position.set((this.app.screen.width-this.snapshot.width*scale*this.camera.zoom)/2+this.camera.x,(this.app.screen.height-this.snapshot.height*scale*this.camera.zoom)/2+this.camera.y);
    this.overlay.position.copyFrom(this.root.position);this.overlay.scale.copyFrom(this.root.scale);
  }
  render(snapshot:RuntimeSnapshot,force=false){
    if(this.disposed||!this.app.renderer)return;
    const previous=this.snapshot;this.snapshot=snapshot;
    if(!force&&previous?.nodes===snapshot.nodes&&previous.width===snapshot.width&&previous.height===snapshot.height&&previous.primitiveBottomAlpha===snapshot.primitiveBottomAlpha)return;
    const calibration=snapshot.primitiveBottomAlpha??1;
    if(calibration!==this.calibrationRequest){this.calibrationRequest=calibration;this.calibrationLoad=this.changeCalibration(calibration);}
    const changed=!force&&previous&&localChanges(previous,snapshot);
    if(changed){
      if(!changed.length)return;
      for(const node of changed){
        const parent=node.parent===null?undefined:this.items.get(node.parent);
        this.update(this.items.get(node.id)!,node,parent,snapshot,false);
      }
    }else{
      this.layout(snapshot,force);
      this.fit();
    }
    if(this.hits||this.selections.size)this.drawOverlay();
    this.app.render();
  }
  private layout(snapshot:RuntimeSnapshot,force:boolean){
    this.ordered=[];
    const live=new Map(snapshot.nodes.map(n=>[n.id,n]));
    for(const [id,item]of this.items)if(!live.has(id)){item.visual?.destroy();item.background?.destroy();item.clipped.setMask({mask:null});item.content.setMask({mask:null});item.shapeMask?.destroy();item.fillMask?.destroy();for(const container of new Set([item.content,item.clipped,item.container]))container.destroy({children:false});this.items.delete(id);}
    const place=(node:SceneNode,slot:number,parent?:Item)=>{
      let item=this.items.get(node.id);
      const fresh=!item;
      if(!item){
        const container=new Container({label:node.name,eventMode:'none'});
        item={container,clipped:container,content:container,node,width:node.width,height:node.height};
        this.items.set(node.id,item);
      }
      const c=item.container,host=parent?.content??this.root;
      if(c.parent!==host)host.addChildAt(c,Math.min(slot,host.children.length));else if(host.children[slot]!==c)host.setChildIndex(c,slot);
      this.update(item,node,parent,snapshot,fresh||force);
      this.ordered.push(item);
      let childSlot=Number(!!item.visual)+Number(!!item.background);
      for(const id of node.children){const child=live.get(id);if(child)place(child,childSlot++,item);}
    };
    let slot=0;
    for(const node of snapshot.nodes)if(node.parent===null)place(node,slot++);
  }
  private update(item:Item,node:SceneNode,parent:Item|undefined,snapshot:RuntimeSnapshot,force:boolean){
    const c=item.container;
    const w=node.width+(node.anchorMaxX-node.anchorMinX)*(parent?.width??snapshot.width);
    const h=node.height+(node.anchorMaxY-node.anchorMinY)*(parent?.height??snapshot.height);
    const redraw=force||w!==item.width||h!==item.height||!sameVisual(item.node,node);
    item.node=node;item.width=w;item.height=h;
    const ax=node.anchorMinX+(node.anchorMaxX-node.anchorMinX)*node.pivotX;
    const ay=node.anchorMinY+(node.anchorMaxY-node.anchorMinY)*node.pivotY;
    c.position.set(node.x+(parent?(ax-parent.node.pivotX)*parent.width:ax*snapshot.width),parent?-(node.y+(ay-parent.node.pivotY)*parent.height):snapshot.height-(node.y+ay*snapshot.height));
    c.scale.set(node.scaleX,node.scaleY);c.rotation=-node.rotation*Math.PI/180;c.visible=node.active&&node.visible;
    c.alpha=node.kind==='image'?node.imageColor[3]/255:1;
    if(redraw)this.draw(item);
    if(item.visual instanceof Sprite)item.visual.tint=rgb(node.imageColor);
  }
  private async changeCalibration(alpha:number){
    const generated:Texture[]=[];const textures=new Map(this.baselineTextures);
    if(alpha!==1)await Promise.all(primitives.map(async p=>{const image=new Image();image.src=primitiveUrl(p,alpha);await image.decode();const texture=Texture.from(image);generated.push(texture);textures.set(p.id,texture);}));
    if(this.disposed||alpha!==this.calibrationRequest){generated.forEach(t=>t.destroy(true));return;}
    const previous=this.ownedTextures;this.ownedTextures=generated;this.textures=textures;this.calibration=alpha;if(this.snapshot)this.render(this.snapshot,true);previous.forEach(t=>t.destroy(true));
  }
  private draw(item:Item){
    const n=item.node;const x=-n.pivotX*item.width,y=-(1-n.pivotY)*item.height;
    if(item.visual){item.visual.destroy();item.visual=undefined;}
    item.background?.destroy();item.background=undefined;item.clipped.setMask({mask:null});item.content.setMask({mask:null});item.shapeMask?.destroy();item.fillMask?.destroy();item.shapeMask=undefined;item.fillMask=undefined;
    if(n.enableMask&&item.clipped===item.container){const children=item.container.removeChildren();item.clipped=new Container();item.content=new Container();item.container.addChild(item.clipped);item.clipped.addChild(item.content);for(const child of children)item.content.addChild(child);}
    if(n.kind==='image'){
      const texture=this.textures.get(n.imageId);
      if(texture){const image=new Sprite(texture);image.position.set(x,y);image.width=item.width;image.height=item.height;item.visual=image;}
      else{const graphic=new Graphics().rect(x,y,item.width,item.height).fill({color:0xb34a9d,alpha:.45}).moveTo(x,y).lineTo(x+item.width,y+item.height).moveTo(x+item.width,y).lineTo(x,y+item.height).stroke({width:2,color:0xf49be2});item.visual=graphic;}
    }else if(n.kind==='effect'&&n.animationPlaying){
      item.visual=new Graphics().rect(x,y,item.width,item.height).stroke({color:0xbb88dd,width:2,alpha:.5}).moveTo(x,y).lineTo(x+item.width,y+item.height).moveTo(x+item.width,y).lineTo(x,y+item.height).stroke({color:0xbb88dd,width:1,alpha:.3});
    }else if(n.kind==='text'){
      const text=new Text({text:n.text,style:{fontFamily:'Microsoft YaHei, sans-serif',fontSize:n.fontSize,fill:rgb(n.fontColor),stroke:n.enableOutline?{color:rgb(n.outlineColor??[0,0,0,255]),width:2,alpha:(n.outlineColor?.[3]??255)/255}:undefined,align:n.horizontalAlignment==='Left'?'left':n.horizontalAlignment==='Right'?'right':'center',wordWrap:true,wordWrapWidth:Math.max(1,item.width),breakWords:true,padding:2}});
      if(n.adaptiveFontSize){const min=Math.min(n.fontSize,n.minimumFontSize??10);while(text.style.fontSize>min&&(text.width>item.width||text.height>item.height))text.style.fontSize=Math.max(min,Number(text.style.fontSize)-1);}
      text.alpha=n.fontColor[3]/255;
      text.position.set(x+(n.horizontalAlignment==='Left'?0:n.horizontalAlignment==='Right'?item.width-text.width:(item.width-text.width)/2),y+(n.verticalAlignment==='Top'?0:n.verticalAlignment==='Bottom'?item.height-text.height:(item.height-text.height)/2));item.visual=text;
      if(n.bgColor[3]>0){item.background=new Graphics().rect(x,y,item.width,item.height).fill({color:rgb(n.bgColor),alpha:n.bgColor[3]/255});item.content.addChildAt(item.background,0);}
    }
    if(item.visual)item.content.addChildAt(item.visual,item.background?1:0);
    if(n.kind==='image'&&n.enableMask){
      const mask=new Graphics();if(n.imageId===100002||n.imageId===100006){mask.ellipse(x+item.width/2,y+item.height/2,item.width/2,item.height/2).fill(0xffffff);if(n.imageId===100006)mask.ellipse(x+item.width/2,y+item.height/2,item.width*.4,item.height*.4).cut();}
      else mask.poly((polygons[n.imageId]??polygons[100001]).map((v,i)=>i%2?y+v/170*item.height:x+v/170*item.width)).fill(0xffffff);
      item.shapeMask=mask;item.container.addChild(mask);item.clipped.setMask({mask,inverse:n.reverseMaskArea??false});
    }
    if(n.kind==='image'&&n.fillType&&n.fillType!=='Unused'){
      const r=fillRect(n),mask=new Graphics().rect(x+r.x*item.width,y+r.y*item.height,r.width*item.width,r.height*item.height).fill(0xffffff);item.fillMask=mask;item.container.addChild(mask);
      (n.enableMask?item.content:item.visual)?.setMask({mask});
    }
  }
  point(clientX:number,clientY:number){const rect=this.app.canvas.getBoundingClientRect();const global=new Point((clientX-rect.left)*this.app.screen.width/rect.width,(clientY-rect.top)*this.app.screen.height/rect.height);const p=this.root.toLocal(global);return{x:p.x,y:(this.snapshot?.height??900)-p.y,global};}
  hit(clientX:number,clientY:number,inspect=false){
    const {global}=this.point(clientX,clientY);
    for(let i=this.ordered.length-1;i>=0;i--){const item=this.ordered[i],n=item.node;
      if(!inspect&&!(n.raycastTarget&&n.interactable)&&!(n.kind==='container'&&n.blockCursor))continue;
      if(!visible(item.container))continue;
      const p=item.container.toLocal(global);if(!new Rectangle(-n.pivotX*item.width,-(1-n.pivotY)*item.height,item.width,item.height).contains(p.x,p.y))continue;
      let ancestor:Item|undefined=item,clipped=false;
      while(ancestor){if(ancestor.node.enableMask){const point=ancestor.container.toLocal(global);if(!maskContains(ancestor.node,point.x/ancestor.width+ancestor.node.pivotX,point.y/ancestor.height+1-ancestor.node.pivotY)){clipped=true;break;}}ancestor=ancestor.node.parent?this.items.get(ancestor.node.parent):undefined;}
      if(clipped)continue;if(inspect||(n.raycastTarget&&n.interactable))return n;if(n.kind==='container'&&n.blockCursor)return undefined;
    }return undefined;
  }
  showHits(value:boolean){this.hits=value;if(this.app.renderer&&!this.disposed){this.drawOverlay();this.app.render();}}
  select(id?:number){this.selectMany(id===undefined?[]:[id]);}
  selectMany(ids:number[]){this.selected=ids[0];this.selections=new Set(ids);if(this.app.renderer&&!this.disposed){this.drawOverlay();this.app.render();}}
  private drawOverlay(){
    this.overlay.clear();if(!this.hits&&!this.selections.size)return;
    for(const item of this.ordered){const n=item.node;if(!(this.hits&&n.raycastTarget)&&!this.selections.has(n.id))continue;if(!visible(item.container))continue;
      const x=-n.pivotX*item.width,y=-(1-n.pivotY)*item.height;
      const points=[[x,y],[x+item.width,y],[x+item.width,y+item.height],[x,y+item.height]].map(([x,y])=>this.root.toLocal(item.container.toGlobal(new Point(x,y))));
      this.overlay.poly(points).stroke({color:n.id===this.selected?0xffde82:0x66dfd3,width:1.5/this.root.scale.x,alpha:.8});
    }
  }
  async capture(){
    await this.calibrationLoad;await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    if(!this.element?.clientWidth||!this.element.clientHeight)throw new Error('画布当前隐藏，请切换到对应视图后截图');
    this.resize(this.element.clientWidth,this.element.clientHeight);this.app.render();return this.app.canvas.toDataURL('image/png');
  }
  screenPoint(x:number,y:number){const p=this.root.toGlobal(new Point(x,(this.snapshot?.height??900)-y));const rect=this.app.canvas.getBoundingClientRect();return{x:rect.left+p.x*rect.width/this.app.screen.width,y:rect.top+p.y*rect.height/this.app.screen.height};}
  setCamera(zoom:number,x=0,y=0){this.camera={zoom:Math.max(.1,Math.min(8,zoom)),x,y};if(this.app.renderer){this.fit();this.drawOverlay();this.app.render();}}
  localDelta(id:number,from:{x:number;y:number},to:{x:number;y:number}){const item=this.items.get(id);if(!item)throw new Error('控件不存在');const parent=item.container.parent??this.root;const a=parent.toLocal(this.point(from.x,from.y).global),b=parent.toLocal(this.point(to.x,to.y).global);return{x:b.x-a.x,y:a.y-b.y};}
  locate(id:number){const item=this.items.get(id);if(!item)throw new Error('控件不存在');const n=item.node;const p=item.container.toGlobal(new Point((.5-n.pivotX)*item.width,(n.pivotY-.5)*item.height));const rect=this.app.canvas.getBoundingClientRect();return{x:rect.left+p.x*rect.width/this.app.screen.width,y:rect.top+p.y*rect.height/this.app.screen.height};}
  geometry(id:number){
    const item=this.items.get(id);if(!item)throw new Error('控件不存在');const n=item.node,rect=this.app.canvas.getBoundingClientRect();
    const at=(x:number,y:number)=>{const p=item.container.toGlobal(new Point(x,y));return{x:rect.left+p.x*rect.width/this.app.screen.width,y:rect.top+p.y*rect.height/this.app.screen.height};};
    const x=-n.pivotX*item.width,y=-(1-n.pivotY)*item.height;
    const corners=[at(x,y),at(x+item.width,y),at(x+item.width,y+item.height),at(x,y+item.height)];
    return{corners,pivot:at(0,0),rotate:at(x+item.width/2,y-25/Math.max(.01,Math.abs(this.root.scale.x*n.scaleY))),width:item.width,height:item.height,
      left:Math.min(...corners.map(p=>p.x)),right:Math.max(...corners.map(p=>p.x)),top:Math.min(...corners.map(p=>p.y)),bottom:Math.max(...corners.map(p=>p.y))};
  }
  dispose(){this.disposed=true;this.observer?.disconnect();if(this.app.renderer)this.app.destroy(true,{children:true});this.ownedTextures.forEach(t=>t.destroy(true));}
}
