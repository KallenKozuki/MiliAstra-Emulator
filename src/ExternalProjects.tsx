import { useState, type FormEvent } from 'react';
import { readFile } from './api';
import type { ProjectSummary, Project, Host } from './shared/project';

export function LocalDialog({projects,onClose,onOpen}:{projects:ProjectSummary[];onClose:()=>void;onOpen:(data:unknown)=>Promise<void>}){
  const [source,setSource]=useState('');
  const [mode,setMode]=useState('readonly');
  const [manifest,setManifest]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function reuse(id:string){
    if(!id)return;
    setBusy(true);setError('');
    try{
      const config:Project=JSON.parse((await readFile(id,'project.json')).content.replace(/^\uFEFF/,''));
      const single=/\.lua$/i.test(source.trim().replace(/"$/,''));
      const adapt=(host:Host)=>{
        if(host.script)host.script=(single?'':'external_lua_file/')+host.script.split('/').pop();
        host.children?.forEach(adapt);
      };
      config.hosts.forEach(adapt);
      setManifest(JSON.stringify(config,null,2));
    }catch(e){setError(String(e));}finally{setBusy(false);}
  }
  async function submit(e:FormEvent){
    e.preventDefault();
    if(busy)return;
    setBusy(true);
    try{
      await onOpen({source:source.trim().replace(/^"|"$/g,''),editable:mode==='edit',temporary:mode==='temporary',
        manifest:manifest.trim()?JSON.parse(manifest):undefined});
      onClose();
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  }
  return <div className="modal-backdrop">
    <form className="modal local-dialog" role="dialog" aria-label="打开本地工程" onSubmit={submit}>
      <h2>打开本地工程</h2>
      <p>直接读取原位置的脚本。支持项目目录、project.json、单个 Lua 文件和千星关卡目录。</p>
      <label>本机绝对路径<input autoFocus required placeholder="粘贴本地工程或 Lua 文件的绝对路径" value={source} onChange={e=>setSource(e.target.value)}/></label>
      <label>打开方式<select value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="readonly">只读预览 · 记住路径</option>
        <option value="temporary">临时运行 · 服务关闭后忘记路径</option>
        <option value="edit">编辑原始 Lua · 仅限普通项目</option>
      </select></label>
      {mode==='edit'&&<p className="unsaved">保存会直接改动原文件。构建生成的脚本请使用只读预览。</p>}
      <details><summary>单脚本与千星关卡的模拟清单</summary>
        <p>单脚本默认使用基础模板。多脚本或依赖真实模板编号时，填写完整项目 JSON。关卡的脚本路径从 external_lua_file/ 开始，模拟器不解析 .gil。</p>
        <label>套用已有项目配置<select value="" disabled={busy||!source.trim()} onChange={e=>void reuse(e.target.value)}>
          <option value="">选择后可核对宿主与脚本路径</option>
          {projects.map(item=><option key={item.id} value={item.id}>{item.name} · {item.external?'本地':'副本'}</option>)}
        </select></label>
        <textarea className="import-manifest" aria-label="本地模拟清单" value={manifest} onChange={e=>setManifest(e.target.value)}/>
      </details>
      {error&&<p role="alert">{error}</p>}
      <div className="modal-actions"><button disabled={busy} type="button" onClick={onClose}>取消</button>
        <button disabled={busy} type="submit" className="primary">{busy?'正在打开…':'打开并运行'}</button></div>
    </form>
  </div>;
}

type Action='pin'|'remove'|'folder';
export function LocalCard({item,selected,disabled,open,manage}:{
  item:ProjectSummary;selected:boolean;disabled:boolean;open:()=>void;manage:(action:Action)=>void
}){
  const ext=item.external!;
  const tag=ext.temporary?'临时':ext.editable?'可编辑':'只读';
  return <div className={'local-card'+(selected?' selected':'')}>
    <button className="local-open" disabled={disabled} onClick={open} title={ext.source}>
      <small>{ext.pinned?'★ 已固定 · ':''}{ext.mode==='level'?'千星关卡':ext.mode==='lua'?'Lua':'外部工程'} · {tag}</small>
      <strong>{item.name}</strong><span dir="rtl">{ext.source}</span>
    </button>
    <div className="local-actions">
      {!ext.temporary&&<button disabled={disabled} onClick={()=>manage('pin')}>{ext.pinned?'取消固定':'固定'}</button>}
      <button disabled={disabled} onClick={()=>manage('folder')}>打开目录</button>
      <button disabled={disabled} title="仅从列表移除，保留磁盘文件" onClick={()=>manage('remove')}>移除</button>
    </div>
  </div>;
}
