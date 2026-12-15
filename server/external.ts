import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { watch, type FSWatcher } from 'chokidar';
import { z } from 'zod';
import { projectSchema, type Host, type Project, type ProjectSummary, type LoadedProject } from '../src/shared/project.ts';
import { hash, inside, safePath, StorageError } from './storage.ts';

const options = z.object({
  source:z.string().trim().min(1), editable:z.boolean().default(false), temporary:z.boolean().default(false),
  manifest:projectSchema.optional()
});
const record = options.extend({
  id:z.string().regex(/^ext-[a-f0-9]{24}$/), mode:z.enum(['level','lua','project']),
  name:z.string(), pinned:z.boolean(), updatedAt:z.string(), scriptCount:z.number()
});
type Entry = z.infer<typeof record>;
const info = ({source,mode,editable,temporary,pinned}:Entry)=>({source,mode,editable,temporary,pinned});
const key = (s:string)=>process.platform==='win32'?s.toLowerCase():s;
const identity = (source:string, temporary:boolean)=>'ext-'+hash((temporary?'temp:':'local:')+key(source)).slice(0,24);
const sizeLimit=8*1024*1024;
function scripts(project:Project) {
  const paths=new Set<string>();
  function visit(h:Host) {
    if(h.script){
      if(!/\.lua$/i.test(h.script))throw new StorageError('外部项目只允许挂载 Lua');
      paths.add(h.script);
    }
    h.children.forEach(visit);
  }
  project.hosts.forEach(visit);
  return [...paths];
}
function defaultProject(id:string, file:string) {
  const name=path.parse(file).name;
  return projectSchema.parse({schemaVersion:1,id,name,canvas:{width:1600,height:900},
    hosts:[{id:'root',name,script:file,children:[]}],
    templates:['Image','TextField','Container','CursorArea','Button'].map(type=>({
      name:'Prefab_'+type,kind:({TextField:'text',CursorArea:'cursor'} as Record<string,string>)[type]??type.toLowerCase(),
      imageId:type==='Image'?100001:undefined
    }))});
}
async function readText(root:string,file:string) {
  const name=await safePath(root,file);
  const stat=await fs.stat(name);
  if(!stat.isFile()||stat.size>sizeLimit)throw new StorageError('需要 8 MB 以内的项目文本文件');
  const content=await fs.readFile(name,'utf8');
  return {content,revision:hash(content)};
}
async function locate(source:string) {
  if(!path.isAbsolute(source)||/^[\\/]{2}/.test(source))throw new StorageError('请输入本机绝对路径');
  const resolved=path.resolve(source);
  const root=path.parse(resolved).root;
  if(root===resolved)throw new StorageError('请选择具体项目');
  return safePath(root,path.relative(root,resolved).split(path.sep).join('/'));
}
async function detect(source:string) {
  const stat=await fs.stat(source);
  if(stat.isFile()){
    if(/\.lua$/i.test(source))return {source,mode:'lua' as const};
    if(path.basename(source)==='project.json')return {source:path.dirname(source),mode:'project' as const};
    if(/\.gil$/i.test(source))source=path.dirname(source);
    else throw new StorageError('请选择项目目录、project.json、.gil 或 .lua');
  }
  if(await fs.stat(path.join(source,'project.json')).then(s=>s.isFile(),()=>false))return {source,mode:'project' as const};
  if(await fs.stat(path.join(source,'game/project.json')).then(s=>s.isFile(),()=>false))
    return {source:await safePath(source,'game'),mode:'project' as const};
  if(await fs.stat(path.join(source,'external_lua_file')).then(s=>s.isDirectory(),()=>false))
    return {source,mode:'level' as const};
  throw new StorageError('未找到 project.json、game/project.json 或 external_lua_file');
}

export class ExternalProjects {
  private entries=new Map<string,Entry>();
  private watchers=new Map<string,{signature:string; watcher:FSWatcher}>();
  private queue=Promise.resolve();
  private directory:string;
  constructor(private workspace:string,private notify:(event:string,file:string)=>void=()=>{}){
    this.directory=path.join(workspace,'external');
  }
  private serial<T>(fn:()=>Promise<T>){
    const result=this.queue.then(fn);
    this.queue=result.then(()=>{},()=>{});
    return result;
  }
  async init(){
    await fs.mkdir(await safePath(this.workspace,'external',true),{recursive:true});
    for(const name of await fs.readdir(this.directory)){
      if(!/^ext-[a-f0-9]{24}\.json$/.test(name))continue;
      try {
        const e=record.parse(JSON.parse((await readText(this.directory,name)).content));
        if(!e.temporary && e.id+'.json'===name && identity(e.source,false)===e.id)this.entries.set(e.id,e);
      } catch { console.warn('跳过无效的外部项目记录',name); }
    }
  }
  private get(id:string){
    const e=this.entries.get(id);
    if(!e)throw new StorageError('外部项目已移除，请重新打开',404);
    return e;
  }
  private async save(e:Entry){
    if(!e.temporary){
      const dest=await safePath(this.directory,e.id+'.json',true);
      const tmp=dest+'.tmp-'+randomUUID();
      await fs.writeFile(tmp,JSON.stringify(e,null,2),{flag:'wx'});
      try{await fs.rename(tmp,dest);}catch(err){await fs.unlink(tmp);throw err;}
    }
    this.entries.set(e.id,e);
  }
  private async describe(e:Entry){
    const root=e.mode==='lua'?path.dirname(e.source):e.source;
    await locate(root);
    if(inside(this.workspace,root))throw new StorageError('请从副本列表打开工作区项目');
    let project:Project,content:string;
    if(e.mode==='project'){
      content=(await readText(root,'project.json')).content;
      project=projectSchema.parse(JSON.parse(content.replace(/^\uFEFF/,'')));
    }else{
      let file=path.basename(e.source);
      if(e.mode==='level'&&!e.manifest){
        const names=(await fs.readdir(await safePath(root,'external_lua_file'))).filter(n=>/\.lua$/i.test(n));
        if(names.length!==1)throw new StorageError('多脚本关卡请填写模拟清单，或直接选择一个 Lua 文件');
        file='external_lua_file/'+names[0];
      }
      project=e.manifest??defaultProject(e.id,file);
      content=JSON.stringify(project,null,2);
    }
    const paths=scripts(project);
    if(e.mode==='lua'&&(paths.length!==1||paths[0]!==path.basename(e.source)))throw new StorageError('单脚本仅可挂载所选文件名');
    if(e.mode==='level'&&paths.some(s=>!s.startsWith('external_lua_file/')))throw new StorageError('关卡脚本请填写 external_lua_file/文件名.lua');
    return {root,content,paths,project:{...project,id:e.id}};
  }
  private async snapshot(e:Entry){
    const {root,content,paths,project}=await this.describe(e);
    const files=[{path:'project.json',bytes:Buffer.byteLength(content)}];
    const sources:Record<string,string>=Object.create(null);
    for(const file of paths){
      const data=await readText(root,file);
      sources[file]=data.content;
      files.push({path:file,bytes:Buffer.byteLength(data.content)});
    }
    const loaded:LoadedProject={project,files,revision:hash(content),external:info(e)};
    const inputs=e.mode==='project'?['project.json',...paths]:paths;
    return {loaded,sources,inputs,root};
  }
  private async monitor(e:Entry,root:string,inputs:string[]){
    const signature=JSON.stringify(inputs);
    const old=this.watchers.get(e.id);
    if(old?.signature===signature)return;
    await old?.watcher.close();
    const watcher=watch(inputs.map(s=>path.join(root,s)),{ignoreInitial:true,followSymlinks:false,awaitWriteFinish:{stabilityThreshold:180,pollInterval:50}});
    watcher.on('all',(event,file)=>this.notify(event,e.id+'/'+path.relative(root,file).split(path.sep).join('/')));
    watcher.on('error',err=>console.warn('外部文件监听失败',err));
    this.watchers.set(e.id,{signature,watcher});
  }
  register(input:unknown){return this.serial(async()=>{
    const opts=options.parse(input);
    const {source,mode}=await detect(await locate(opts.source));
    if(inside(this.workspace,source))throw new StorageError('模拟器工作区内的项目请直接从项目列表打开');
    if(mode==='project'&&opts.manifest)throw new StorageError('已有 project.json，请留空模拟清单');
    if(opts.editable&&(mode!=='project'||opts.temporary||await fs.stat(path.join(source,'external_lua_file')).then(()=>true,()=>false)))
      throw new StorageError('仅普通清单工程可开启源码编辑');
    const id=identity(source,opts.temporary);
    if(await fs.stat(path.join(this.workspace,'projects',id)).then(()=>true,()=>false))throw new StorageError('外部标识与已有副本冲突',409);
    const previous=this.entries.get(id);
    const e:Entry={...opts,source,mode,id,name:'',scriptCount:0,pinned:previous?.pinned??false,updatedAt:new Date().toISOString()};
    if(!opts.manifest&&previous?.manifest&&mode===previous.mode)e.manifest=previous.manifest;
    const {loaded,inputs,root}=await this.snapshot(e);
    e.name=loaded.project.name;e.scriptCount=loaded.files.length-1;
    await this.save(e);
    await this.monitor(e,root,inputs);
    return loaded;
  });}
  list():ProjectSummary[]{
    return [...this.entries.values()].sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.updatedAt.localeCompare(a.updatedAt))
      .map(e=>({id:e.id,name:e.name,scriptCount:e.scriptCount,updatedAt:e.updatedAt,external:info(e)}));
  }
  has(id:string){return this.entries.has(id);}
  folder(id:string){const e=this.get(id);return locate(e.mode==='lua'?path.dirname(e.source):e.source);}
  update(id:string,action:'remove'|'pin'|'touch'){return this.serial(async()=>{
    const e=this.get(id);
    if(action==='remove'){
      if(!e.temporary)await fs.unlink(await safePath(this.directory,e.id+'.json'));
      this.entries.delete(id);
      await this.watchers.get(id)?.watcher.close();
      this.watchers.delete(id);
    }else await this.save({...e,pinned:action==='pin'?!e.pinned:e.pinned,updatedAt:new Date().toISOString()});
    return {id};
  });}
  bundle(id:string){return this.serial(async()=>{
    const e=this.get(id);
    const {loaded,sources,inputs,root}=await this.snapshot(e);
    if(loaded.project.name!==e.name||e.scriptCount!==loaded.files.length-1){
      await this.save({...e,name:loaded.project.name,scriptCount:loaded.files.length-1});
    }
    await this.monitor(e,root,inputs);
    return {...loaded,scripts:sources};
  });}
  async open(id:string){
    const {scripts,...loaded}=await this.bundle(id);
    return loaded;
  }
  async read(id:string,file:string){
    const {root,content,paths}=await this.describe(this.get(id));
    if(file==='project.json')return {content,revision:hash(content)};
    if(!paths.includes(file))throw new StorageError('仅可读取项目清单及已挂载的脚本',403);
    return readText(root,file);
  }
  write(id:string,file:string,content:string,revision:string|null){return this.serial(async()=>{
    const e=this.get(id);
    if(!e.editable||e.mode!=='project'||e.temporary)throw new StorageError('外部项目只读',403);
    const {root,paths}=await this.describe(e);
    if(!paths.includes(file)||!revision||Buffer.byteLength(content)>sizeLimit)throw new StorageError('仅可保存已挂载的 Lua 源码',403);
    const dest=await safePath(root,file);
    const tmp=dest+'.tmp-'+randomUUID();
    await fs.writeFile(tmp,content,{flag:'wx'});
    try{
      if((await readText(root,file)).revision!==revision)throw new StorageError('文件已被外部修改，请重新载入',409);
      await fs.rename(tmp,dest);
    }finally{await fs.rm(tmp,{force:true});}
    return {revision:hash(content)};
  });}
  async close(){await Promise.all([...this.watchers.values()].map(w=>w.watcher.close()));this.watchers.clear();}
}
