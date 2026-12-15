import { useRef,useState } from 'react';

/** A document stays immutable while a load/save is in flight. This also covers
 * Agent commands, which cannot rely on a disabled HTML input for protection. */
export function useDocumentIO(){
  const pending=useRef(false),[busy,setBusy]=useState(false);
  const assertIdle=()=>{if(pending.current)throw new Error('文件操作尚未完成，不能同时修改或切换文档');};
  async function run<T>(operation:()=>Promise<T>):Promise<T>{
    assertIdle();pending.current=true;setBusy(true);
    try{return await operation();}finally{pending.current=false;setBusy(false);}
  }
  return{pending,busy,assertIdle,run};
}
