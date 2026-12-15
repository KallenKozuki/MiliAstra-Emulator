import {flushSync} from 'react-dom';
import {useEffect,useState} from 'react';
import {primitives,primitiveUrl} from './shared/primitives';
import type {LoadedProject} from './shared/project';
import {writeFile} from './api';
import {useUnsaved} from './editor/unsaved';
import {registerCommand} from './commands';
import {useDocumentIO} from './editor/document-io';
export function PrimitiveCalibration({loaded,onSave,onError}:{loaded:LoadedProject|null;onSave:(p:LoadedProject)=>void;onError:(s:string)=>void}){
  const saved=loaded?.project.primitiveCalibration?.bottomAlpha??1;
  const [alpha,setAlpha]=useState(saved),io=useDocumentIO();const busy=io.busy;
  useEffect(()=>setAlpha(saved),[loaded?.project.id,saved]);
  useUnsaved('assets',Boolean(loaded)&&(alpha!==saved||busy),'图元校准');
  async function save(value=alpha){if(!loaded)throw new Error('先选择项目');if(!Number.isFinite(value)||value<0||value>1)throw new Error('底部不透明度应为0至1');return io.run(async()=>{const project={...loaded.project,primitiveCalibration:{bottomAlpha:value}};const result=await writeFile(project.id,'project.json',JSON.stringify(project,null,2)+'\n',loaded.revision);return {project,revision:result.revision};}).then(({project,revision})=>{
    flushSync(()=>{setAlpha(value);onSave({...loaded,project,revision});});
    return project.primitiveCalibration;
  });}
  useEffect(()=>registerCommand('assets.calibrate',({bottomAlpha})=>save(bottomAlpha)),[loaded,busy,alpha]);
  return <div className="primitive-calibration"><b>截图渐变校准</b><p>默认使用纯白透明图元。截图底部渐变可能来自资源卡片；如需模拟，可按项目保存底部不透明度，重载后应用于预览。该参数不改动千星资源。</p><div className="calibration-strip checker">{primitives.map(p=><img key={p.id} src={primitiveUrl(p,alpha)} alt={`${p.name}校准预览`}/>)}</div><label>底部不透明度 <input aria-label="图元底部不透明度" type="range" min="0" max="1" step="0.05" value={alpha} disabled={busy} onChange={e=>setAlpha(Number(e.target.value))}/><output>{Math.round(alpha*100)}%</output></label><button disabled={!loaded||busy} onClick={()=>void save().catch(e=>onError(String(e)))}>保存到当前项目</button><button disabled={busy} onClick={()=>setAlpha(1)}>纯白基准</button><small>{loaded?`保存位置：${loaded.project.id}/project.json；预览中重新加载后生效。`:'选择项目后可保存校准。'} 原始大小始终为170 × 170。</small></div>;
}
