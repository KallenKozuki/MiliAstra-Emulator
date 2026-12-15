import { useEffect, useState, useRef } from 'react';
import { api, session, listProjects, openProject, readFile, writeFile, watchFiles } from './api';
import type { Host, LoadedProject, ProjectSummary } from './shared/project';
import { imageAssets, imageAssetById, imageCategories } from './shared/assets';
import { LocalCard, LocalDialog } from './ExternalProjects';
import { RuntimePanel } from './RuntimePanel';
import { PrimitiveCalibration } from './PrimitiveCalibration';
import { registerCommand } from './commands';
import { PrefabPanel } from './PrefabPanel';
import { InstancesPanel } from './InstancesPanel';
import './editor/builtins';
import { editorViews } from './editor/views';
import { useUnsaved, allowLeave } from './editor/unsaved';
import type { Prefab } from './editor/prefab';

import type { RuntimeBundle } from './runtime/types';
export function App(){
  const [preview,setPreview]=useState<RuntimeBundle>();

  const [projects,setProjects]=useState<ProjectSummary[]>([]);
  const [current,setCurrent]=useState<LoadedProject|null>(null);
  const [localDialog,setLocalDialog]=useState(false);
  const [player,setPlayer]=useState(false);
  const [openCount,setOpenCount]=useState(0);
  const ext=current?.external;
  const [workspace,setWorkspace]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('正在连接本地服务…');
  const [tab,setTab]=useState('assets');
  const extensions=editorViews();
  const extension=extensions.find(p=>tab===`editor:${p.id}`);
  const [extracted,setExtracted]=useState<Prefab>();
  const [file,setFile]=useState('');const [content,setContent]=useState('');const [revision,setRevision]=useState('');const [dirty,setDirty]=useState(false);
  const locked=!!ext&&(!ext.editable||file==='project.json');
  useEffect(()=>{
    const toggle=(event:KeyboardEvent)=>{
      if(event.key==='F8'&&ext&&tab==='preview'&&!localDialog&&!event.repeat){
        event.preventDefault();setPlayer(value=>!value);
      }
    };
    window.addEventListener('keydown',toggle);
    return ()=>window.removeEventListener('keydown',toggle);
  },[ext,tab,localDialog]);
  const [selected,setSelected]=useState(100101);
  const [assetCategory,setAssetCategory]=useState('功能图片-单色');
  const [assetSearch,setAssetSearch]=useState('');
  const [importing,setImporting]=useState(false);const [source,setSource]=useState('');const [newId,setNewId]=useState('');
  const sourceEditor=useRef<HTMLTextAreaElement>(null);const [sourceLine,setSourceLine]=useState(0);
  useEffect(()=>{if(tab==='source'&&sourceLine>0&&sourceEditor.current){const el=sourceEditor.current;const text=el.value;const start=text.split('\n').slice(0,sourceLine-1).join('\n').length+(sourceLine>1?1:0);el.focus();el.setSelectionRange(start,text.indexOf('\n',start)<0?text.length:text.indexOf('\n',start));el.scrollTop=Math.max(0,(sourceLine-5)*21.45);}},[file,sourceLine,tab]);
  const sourcePending=useRef(false);const [sourceIO,setSourceIO]=useState(false);const [manifestText,setManifestText]=useState('');
  async function sourceOperation<T>(job:()=>Promise<T>){if(sourcePending.current)throw new Error('项目文件操作尚未完成');sourcePending.current=true;setSourceIO(true);try{return await job();}finally{sourcePending.current=false;setSourceIO(false);}}
  const [changed,setChanged]=useState<string[]>([]);
  useUnsaved('source',dirty||sourceIO,'源码');
  function navigate(id:string){if(sourcePending.current)return;if(id===tab||tab==='source'||allowLeave([tab],true))setTab(id);}
  const attempt=async(fn:()=>Promise<void>)=>{setError('');try{await fn();}catch(e){setError(String(e instanceof Error?e.message:e));}};
  useEffect(()=>{let disposed=false;let close:(()=>void)|undefined;
    session().then(async s=>{const list=await listProjects();if(disposed)return;setWorkspace(s.workspace);setProjects(list);setNotice('本地服务已连接');close=watchFiles(e=>{setChanged(prev=>[e.path,...prev.filter(p=>p!==e.path)].slice(0,10));});
      if(!disposed&&s.startup&&list.some(p=>p.id===s.startup)){
        await load(s.startup);setTab('preview');setPlayer(!!s.player);
      }
    }).catch(e=>setError(String(e)));
    return()=>{disposed=true;close?.();};
  },[]);
  async function load(id:string){if(sourcePending.current)throw new Error('项目文件操作尚未完成');if(dirty && !window.confirm('放弃尚未保存的源码修改？'))return;return sourceOperation(async()=>{const loaded=await openProject(id);if(loaded.external){
      await api('/external/'+id+'/touch',{method:'POST'});
      setProjects(await listProjects());
    }
    setPreview(undefined);setPlayer(false);setError('');setCurrent(loaded);if(loaded.external)setOpenCount(n=>n+1);setFile('');setDirty(false);setNotice(`已打开 ${loaded.project.name} · ${loaded.files.length} 个文件`);});}
  async function registerLocal(data:unknown){
    allowLeave(['source',tab],false);
    const loaded=await api<LoadedProject>('/external',{method:'POST',body:JSON.stringify(data)});
    await load(loaded.project.id);
    setTab('preview');
    return loaded;
  }
  async function manage(id:string,action:'pin'|'folder'|'remove'){
    if(action==='remove'&&id===current?.project.id)allowLeave(['source',tab],false);
    await api('/external/'+id+'/'+action,{method:'POST'});
    if(action==='remove'&&id===current?.project.id){
      setCurrent(null);setFile('');setPlayer(false);setNotice('已从列表移除，原文件保留');
    }
    setProjects(await listProjects());
  }
  async function editFile(path:string,line=0){if(!current||(tab!=='source'&&!allowLeave([tab],true)))return;if(dirty && !window.confirm('放弃尚未保存的源码修改？'))return;return sourceOperation(async()=>{const result=await readFile(current.project.id,path);setFile(path);setContent(result.content);setRevision(result.revision);setDirty(false);setSourceLine(line);setTab('source');});}
  async function save(){if(!current)return;return sourceOperation(async()=>{const result=await writeFile(current.project.id,file,content,revision);setRevision(result.revision);setDirty(false);setNotice(ext?'已保存到原始 Lua':'已保存到项目副本');});}
  useEffect(()=>{const cleanups=[
    registerCommand('view.open',({id})=>{if(!['preview','source','assets','prefab','instances',...extensions.map(p=>'editor:'+p.id)].includes(id))throw new Error('未知视图');allowLeave([tab],false);setTab(id);return{id};}),
    registerCommand('assets.list',()=>imageAssets),
    registerCommand('assets.get',({id})=>{const asset=imageAssetById.get(id);if(!asset)throw new Error('未知图片资源 ID');return asset;}),
    registerCommand('project.external',registerLocal),
    registerCommand('project.forget',({id})=>manage(id,'remove')),
    registerCommand('project.list',listProjects),
    registerCommand('project.open',async({id})=>{allowLeave(['source',tab],false);await load(id);setTab('preview');return{id};}),
    registerCommand('project.read',({id,path})=>readFile(id,path)),
    registerCommand('project.write',({id,path,content,revision})=>writeFile(id,path,content,revision)),
    registerCommand('project.import',async data=>{const result=await api('/projects/import',{method:'POST',body:JSON.stringify(data)});setProjects(await listProjects());return result;}),
    registerCommand('project.export',async({id=current?.project.id}={})=>{allowLeave(['source',tab],false);if(!id)throw new Error('先选择项目');const result=await api<{directory:string}>(`/projects/${id}/export`,{method:'POST'});setNotice(`已导出项目副本：${result.directory}`);return result;}),
  ];return()=>cleanups.forEach(fn=>fn());},[current,dirty,tab]);
  function tree(hosts:Host[]){return <ul className="tree">{hosts.map(h=><li key={h.id}><button className="tree-item" onClick={()=>h.script&&attempt(()=>editFile(h.script!))}><span className={h.active?'dot':'dot inactive'}/><span>{h.name}</span><small>{h.script?'Lua':''}</small></button>{h.children.length>0&&tree(h.children)}</li>)}</ul>;}
  const asset=imageAssetById.get(selected)??imageAssets[0];
  const listedAssets=imageAssets.filter(p=>p.category===assetCategory&&(`${p.id} ${p.name}`).includes(assetSearch.trim()));
  return <div className={player&&ext&&tab==='preview'&&!error?'app local-player':'app'}>
    <header className="topbar"><div className="brand"><span className="brand-icon">✦</span><b>千星工坊</b><span className="badge">LOCAL</span></div><div className="project-title">{(preview&&tab==='preview'?preview.project.name:current?.project.name) ?? '项目工作区'}<span> / 本地模拟器</span></div><button className="primary" disabled={sourceIO} onClick={()=>setLocalDialog(true)}>打开本地工程</button><button disabled={!current||!!ext||!!preview||sourceIO||dirty} onClick={()=>attempt(async()=>{const result=await api<{directory:string}>(`/projects/${current!.project.id}/export`,{method:'POST'});setNotice(`已导出项目副本：${result.directory}`);})}>导出项目</button><button onClick={()=>setImporting(true)}>＋ 导入项目</button></header>
    <div className="toolbar"><nav aria-label="工作视图">{([['preview','运行预览'],['prefab','预制体编辑'],['instances','实例场景'],...extensions.map(p=>['editor:'+p.id,p.title.replace('编辑器','编辑')]),['assets','素材库'],['source','Lua 源码']] as const).map(([id,label])=><button key={id} disabled={sourceIO} className={tab===id?'active':''} onClick={()=>navigate(id)}>{label}</button>)}</nav><span className="toolbar-note">{ext?(ext.editable?'原始 Lua 可编辑':'外部只读')+' · F8 试玩':'副本工作区 · 离线资源'}</span></div>
    {error&&<div role="alert" className="alert"><b>操作未完成</b> {error}<button onClick={()=>setError('')}>关闭</button></div>}
    <main className={`layout ${(tab==='prefab'||tab==='instances'||Boolean(extension))?'wide-editor':''}`}><aside className="sidebar"><div className="panel-title">项目 <span>{projects.length}</span></div><div className="project-list">
      {!projects.length&&<p className="empty-small">尚未打开工程。选择上方「打开本地工程」直接运行，也可以先创建预制体或地图。</p>}
      {projects.some(p=>p.external)&&<div className="local-section">本地工程 · 最近打开</div>}
      {projects.filter(p=>p.external).map(p=><LocalCard key={p.id} item={p} selected={current?.project.id===p.id} disabled={sourceIO}
        open={()=>attempt(async()=>{allowLeave(['source',tab],false);await load(p.id);setTab('preview');})}
        manage={action=>attempt(()=>manage(p.id,action))}/>)}
      {projects.some(p=>p.external)&&<div className="local-section">工作区副本</div>}
      {projects.filter(p=>!p.external).map(p=><button className={`project-card ${current?.project.id===p.id?'selected':''}`} disabled={sourceIO} key={p.id} onClick={()=>attempt(()=>load(p.id))}><span className="project-symbol">{p.name.slice(0,1)}</span><span><strong>{p.name}</strong><small>{p.scriptCount} 份运行脚本</small></span><span>›</span></button>)}</div><div className="panel-title">宿主层级 <span>{current?'PROJECT':'—'}</span></div>{current?tree(current.project.hosts):<p className="empty-small">打开项目，查看脚本挂载与初始状态。</p>}<div className="sidebar-bottom"><span className="dot"/> 本地文件服务已启用<small title={ext?.source??workspace}>{ext?.source??workspace}</small></div></aside>
    <section className="workspace">
      {tab==='assets'&&<div hidden={assetCategory!=='基础图元'}><PrimitiveCalibration loaded={ext?null:current} onSave={setCurrent} onError={setError}/></div>}
      {tab==='assets'&&<><div className="section-heading"><div><div className="eyebrow">LOCAL IMAGE LIBRARY</div><h1>图片素材库</h1><p>按千星资源 ID 加载 · 默认尺寸与图片像素尺寸独立</p></div><span className="pill">{imageAssets.length} 个本地资源</span></div><div className="asset-filters"><div role="tablist" aria-label="素材分类">{imageCategories.map(category=><button role="tab" aria-selected={assetCategory===category} key={category} onClick={()=>{setAssetCategory(category);setAssetSearch('');setSelected(imageAssets.find(p=>p.category===category)!.id);}}>{category} <small>{imageAssets.filter(p=>p.category===category).length}</small></button>)}</div><input aria-label="搜索图片资源" placeholder="搜索 ID 或名称" value={assetSearch} onChange={e=>setAssetSearch(e.target.value)}/></div><div className={'asset-grid'+(assetCategory==='基础图元'?'':' compact-assets')}>{listedAssets.map(p=><button aria-label={p.name+' '+p.id} className={'asset-card '+(p.id===selected?'selected':'')} key={p.id} onClick={()=>setSelected(p.id)}><div className="asset-art checker"><img src={p.url} alt={p.name}/></div><div className="asset-caption"><b>{p.name}</b><code>{p.id}</code></div><small>{p.defaultSize.join(' × ')} · {p.format}</small></button>)}</div>{listedAssets.length===0&&<p className="empty-small">没有匹配的资源。</p>}<div className="info-block"><b>按资源 ID 直接使用</b><p>功能图片由用户截图裁切并估算透明度，保留图标相对大小；分类和默认尺寸由用户确认。支持着色、透明度及缩放，放大清晰度受截图限制。</p></div></>}
      {tab==='source'&&(file?<div className="source-editor"><div className="source-header"><code>{file}</code><div>{dirty&&<span className="unsaved">未保存</span>}<button onClick={()=>attempt(()=>editFile(file))}>重新载入</button><button className="primary" disabled={locked||!dirty||sourceIO} onClick={()=>attempt(save)}>{locked?'只读':ext?'保存原文件':'保存副本'}</button></div></div><textarea readOnly={locked||sourceIO} ref={sourceEditor} aria-label="Lua 源码编辑器" spellCheck={false} value={content} onChange={e=>{setContent(e.target.value);setDirty(true);}}/><div className="source-footer">UTF-8 · {content.split('\n').length} 行 · 保存时检查外部修改</div></div>:<div className="empty"><span>〈 / 〉</span><h2>从宿主层级打开 Lua 脚本</h2><p>{ext?(ext.editable?'保存将改动原始 Lua。':'当前为只读预览。'):'修改仅保存至模拟器工作区中的项目副本。'}</p>{current&&<button onClick={()=>attempt(()=>editFile('project.json'))}>{ext?'查看项目清单':'编辑项目清单'}</button>}</div>)}
      {preview?<div className="preview-host" hidden={tab!=='preview'}><RuntimePanel key={'memory:'+openCount} memory={preview} projectId={preview.project.id} active={tab==='preview'} onSource={()=>setTab('editor:longmap')} onError={setError} onExtract={doc=>{setExtracted(doc);setTab('prefab');}}/></div>:current?<div className="preview-host" hidden={tab!=='preview'}><RuntimePanel external={!!ext} onExternalLoad={setCurrent} key={current.project.id+':'+openCount} projectId={current.project.id} active={tab==='preview'} onSource={(path,line)=>void attempt(()=>editFile(path,line))} onError={setError} onExtract={doc=>{setExtracted(doc);setTab('prefab');}}/></div>:tab==='preview'&&<div className="empty"><span>▷</span><h2>选择一个项目</h2><p>选择本地工程或工作区副本。</p></div>}
      {extension&&<extension.Component project={current?.project??null} onError={setError} onPlay={async bundle=>{setPreview(bundle);setOpenCount(n=>n+1);setNotice('正在试玩地图 · 返回长地图编辑可继续修改');setTab('preview');}}/>}
      {tab==='instances'&&<InstancesPanel project={current?.project??null} onError={setError}/>} 
      {tab==='prefab'&&<PrefabPanel project={current?.project??null} initial={extracted} onError={setError}/>}
    </section>
    <aside className="inspector"><div className="panel-title">资源属性 <span>INSPECTOR</span></div><div className="inspector-content"><div className="inspect-preview checker"><img src={asset.url} alt="所选图片预览"/></div><h2>{asset.name}</h2><dl><dt>资源 ID</dt><dd><code>{asset.id}</code></dd><dt>分类</dt><dd>{asset.category}</dd><dt>默认宽度</dt><dd>{asset.defaultSize[0]}</dd><dt>默认高度</dt><dd>{asset.defaultSize[1]}</dd><dt>图片像素</dt><dd>{asset.pixelSize.join(" × ")} · {asset.format}</dd><dt>重建状态</dt><dd><span className="status-amber">{asset.fidelity==='screenshot-reconstructed'?'截图提取 · 透明度近似':'轮廓近似'}</span></dd><dt>背景</dt><dd>透明</dd></dl><p className="muted">图片尺寸与模板控件尺寸独立。真实千星模板 ID 保留在每个项目的清单中。</p></div><div className="panel-title">文件变化</div><div className="change-list">{changed.length?changed.map(p=><div key={p} title={p}>{p}</div>):<p className="muted">尚无外部文件变化</p>}</div></aside></main>
    <footer className="statusbar"><span><i className="dot"/>{notice}</span><span>Lua 5.3 目标 · {ext?.editable?'原始 Lua 可编辑':'原项目只读'}</span></footer>
    {localDialog&&<LocalDialog projects={projects} onOpen={async data=>{await registerLocal(data);}} onClose={()=>setLocalDialog(false)}/>}
    {importing&&<div className="modal-backdrop"><form className="modal" onSubmit={e=>{e.preventDefault();attempt(async()=>{await api('/projects/import',{method:'POST',body:JSON.stringify({source,id:newId,...(manifestText.trim()?{manifest:JSON.parse(manifestText)}:{})})});setProjects(await listProjects());setImporting(false);await load(newId);});}}><h2>导入项目副本</h2><p>可导入含 project.json 的目录，或单个 .lua 文件。单脚本自动创建基础项目；依赖其它脚本时请导入完整目录并配置宿主。不执行安装脚本。</p><label>目录或 Lua 文件绝对路径<input value={source} onChange={e=>setSource(e.target.value)} required placeholder="D:/Projects/MyGame"/></label><label>项目 ID<input value={newId} onChange={e=>setNewId(e.target.value)} pattern="[a-z0-9][a-z0-9_-]*" required placeholder="my-game"/></label><details><summary>自定义项目清单（可选）</summary><p>无 project.json 的目录可在这里填写清单，定义宿主树、脚本挂载、模板名称和真实 ID。</p><textarea aria-label="导入项目清单" className="import-manifest" value={manifestText} onChange={e=>setManifestText(e.target.value)} placeholder='{"schemaVersion":1,"id":"my-game",…}'/></details><div className="modal-actions"><button type="button" onClick={()=>setImporting(false)}>取消</button><button className="primary" type="submit">复制并导入</button></div></form></div>}
  </div>;
}





