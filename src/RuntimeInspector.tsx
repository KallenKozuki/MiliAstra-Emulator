import { useState } from 'react';
import { hasImageAsset } from './shared/assets';
import type { RuntimeSnapshot,SceneNode } from './runtime/types';

export function RuntimeInspector({snapshot,selected,onSelect,onSource}:{snapshot:RuntimeSnapshot|null;selected?:number;onSelect:(id:number)=>void;onSource:(path:string,line:number)=>void}){
  const [filter,setFilter]=useState(''),[expanded,setExpanded]=useState<Set<number>>(new Set());
  const nodes=snapshot?.nodes??[],node=nodes.find(n=>n.id===selected);
  const rows: {node:SceneNode;depth:number}[]=[];
  const missingImages=[...new Set(nodes.filter(n=>n.kind==='image'&&!hasImageAsset(n.imageId)).map(n=>n.imageId))];
  const byId=new Map(nodes.map(n=>[n.id,n]));
  function visit(n:SceneNode,depth:number){rows.push({node:n,depth});if(expanded.has(n.id))n.children.forEach(id=>{const child=byId.get(id);if(child)visit(child,depth+1);});}
  if(filter)nodes.filter(n=>n.name.toLowerCase().includes(filter.toLowerCase())||String(n.id)===filter).forEach(node=>rows.push({node,depth:0}));
  else nodes.filter(n=>n.parent===null).forEach(n=>visit(n,0));
  return <><section><h3>运行控件树 <span>{nodes.length} 节点</span></h3><input className="runtime-filter" aria-label="搜索运行控件" placeholder="名称或控件编号" value={filter} onChange={e=>setFilter(e.target.value)}/><div className="runtime-tree" role="tree" aria-label="运行控件树">{rows.slice(0,250).map(({node:n,depth})=><div key={n.id} role="treeitem" aria-selected={selected===n.id} className={`runtime-tree-row ${selected===n.id?'selected':''} ${!n.active?'inactive':''}`} style={{paddingLeft:depth*12}}>{n.children.length>0?<button aria-label={`${expanded.has(n.id)?'折叠':'展开'} ${n.name}`} onClick={()=>setExpanded(old=>{const next=new Set(old);next.has(n.id)?next.delete(n.id):next.add(n.id);return next;})}>{expanded.has(n.id)?'▾':'▸'}</button>:<span className="tree-spacer"/>}<button title={`#${n.id} · ${n.kind}`} onClick={()=>onSelect(n.id)}>{n.name}</button></div>)}{rows.length>250&&<p>显示前250项，请缩小搜索范围。</p>}</div></section><section><details><summary>缺失图片 {missingImages.length}</summary>{missingImages.map(id=><code key={id} style={{display:"block"}}>{id} · 使用占位</code>)}</details><h3>所选控件</h3>{node?<div className="runtime-selection"><b>{node.name}</b><code>#{node.id} · {node.kind} · 父级 {node.parent??'画布'}</code><span>位置 {node.x}, {node.y} · 尺寸 {node.width} × {node.height}</span><span>缩放 {node.scaleX}, {node.scaleY} · 旋转 {node.rotation}°</span><span>锚点 {node.anchorMinX},{node.anchorMinY} → {node.anchorMaxX},{node.anchorMaxY}</span><span>{node.active?'激活':'未激活'} · {node.visible?'可见':'隐藏'} · {node.raycastTarget?'参与命中':'不参与命中'}</span>{node.source&&<button className="source-link" onClick={()=>onSource(node.source,node.line)}>源码 {node.source}:{node.line}</button>}</div>:<p>从画布或控件树选择节点。</p>}</section></>;
}
