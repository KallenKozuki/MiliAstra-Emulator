import { useEffect, useLayoutEffect } from 'react';
const dirtyEditors=new Map<string,string>();
/** Protect UI navigation and programmatic navigation with the same dirty state. */
export function useUnsaved(id:string,dirty:boolean,label:string){
  useLayoutEffect(()=>{if(dirty)dirtyEditors.set(id,label);else dirtyEditors.delete(id);return()=>{dirtyEditors.delete(id);};},[id,dirty,label]);
  useEffect(()=>{const unload=(e:BeforeUnloadEvent)=>{if(dirtyEditors.size){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',unload);return()=>window.removeEventListener('beforeunload',unload);},[]);
}
export function allowLeave(ids:string[],interactive:boolean){const names=ids.map(id=>dirtyEditors.get(id)).filter(Boolean);if(!names.length)return true;const message=`${names.join('、')}有未保存修改。`;
  if(!interactive)throw new Error(message+'请先保存，或显式调用对应面板的重载命令放弃修改。');
  return window.confirm(message+'放弃这些修改并继续？');
}
