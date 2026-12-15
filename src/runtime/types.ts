import type { Project } from '../shared/project';
export interface RuntimeBundle {project:Project;scripts:Record<string,string>}
export interface SceneNode {
  id:number;name:string;kind:string;parent:number|null;children:number[];active:boolean;visible:boolean;alive:boolean;
  x:number;y:number;width:number;height:number;anchorMinX:number;anchorMinY:number;anchorMaxX:number;anchorMaxY:number;pivotX:number;pivotY:number;
  scaleX:number;scaleY:number;rotation:number;imageId:number;imageColor:number[];fontColor:number[];bgColor:number[];text:string;fontSize:number;
  horizontalAlignment:string;verticalAlignment:string;raycastTarget:boolean;interactable:boolean;blockCursor:boolean;events:string[];source:string;line:number;
  showCursor?:boolean;enableMask?:boolean;reverseMaskArea?:boolean;fillType?:string;fillHorizontalType?:string;fillVerticalType?:string;fillAmount?:number;
  enableOutline?:boolean;outlineColor?:number[];adaptiveFontSize?:boolean;minimumFontSize?:number;
  animationPlaying?:boolean;
}
export interface RuntimeLog {kind:string;message:string;source?:string;line?:number;frame:number}
export interface RuntimeSnapshot {frame:number;time:number;width:number;height:number;primitiveBottomAlpha?:number;diagnostics?:string[];keyListeners?:string[];nodes:SceneNode[];logs:RuntimeLog[];signals:{name:string;args:unknown[];frame:number}[];errors:number}
export interface RuntimeInput {type:string;target?:number;x?:number;y?:number;dx?:number;dy?:number;pressX?:number;pressY?:number;key?:string;dragging?:boolean;touchId?:number}
