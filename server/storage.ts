import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { projectSchema, type Project, type LoadedProject, type FileEntry } from '../src/shared/project.ts';

export class StorageError extends Error { constructor(message: string, public status = 400) { super(message); } }
export const hash = (content: string | Buffer) => createHash('sha256').update(content).digest('hex');
export const inside = (root: string, candidate: string) => {
  const rel = path.relative(root, candidate); return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
};
async function renameDirectory(source:string,destination:string){
  for(let attempt=0;;attempt++){
    try{await fs.rename(source,destination);return;}catch(e){
      if(attempt>=8||!['EPERM','EBUSY','EACCES'].includes((e as NodeJS.ErrnoException).code??''))throw e;
      try{await fs.lstat(destination);throw new StorageError('目标目录已存在',409);}catch(check){if((check as NodeJS.ErrnoException).code!=='ENOENT')throw check;}
      // Windows indexers can briefly hold a newly-written directory open.
      await new Promise(resolve=>setTimeout(resolve,50*(attempt+1)));
    }
  }
}

// Every existing segment is checked. Links/junctions are forbidden rather than trusted.
export async function safePath(root: string, relative: string, allowMissing = false) {
  if (!relative || relative.includes('\\') || relative.includes(':') || path.isAbsolute(relative)
    || relative.split('/').some(s => !s || s === '.' || s === '..')) throw new StorageError('路径必须位于工作区内');
  const absoluteRoot = path.resolve(root);
  const rootStat = await fs.lstat(absoluteRoot);
  if (rootStat.isSymbolicLink()) throw new StorageError('工作区根不能是链接');
  let current = absoluteRoot;
  for (const part of relative.split('/')) {
    current = path.join(current, part);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink()) throw new StorageError('禁止访问链接或目录联接');
      if (!inside(await fs.realpath(absoluteRoot), await fs.realpath(current))) throw new StorageError('路径离开工作区');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT' || !allowMissing) throw e;
    }
  }
  return current;
}

export async function walk(root: string, prefix = ''): Promise<FileEntry[]> {
  const result: FileEntry[] = [];
  for (const entry of await fs.readdir(path.join(root, prefix), {withFileTypes: true})) {
    if (entry.isSymbolicLink()) throw new StorageError(`项目含链接：${prefix}/${entry.name}`);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) result.push(...await walk(root, rel));
    else if (entry.isFile()) result.push({path: rel, bytes: (await fs.stat(path.join(root, rel))).size});
  }
  return result.sort((a,b) => a.path.localeCompare(b.path));
}

export class ProjectStore {
  private locks = new Map<string, Promise<unknown>>();
  constructor(public root: string) { this.root = path.resolve(root); }
  async init() { await fs.mkdir(this.root, {recursive: true}); }
  private id(id: string) { if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) throw new StorageError('无效项目ID'); return id; }
  async list() {
    await this.init();
    const result = [];
    for (const dir of await fs.readdir(this.root, {withFileTypes:true})) {
      if (!dir.isDirectory() || dir.name.startsWith('.')) continue;
      try {
        const loaded = await this.open(dir.name);
        const stat = await fs.stat(path.join(this.root, dir.name, 'project.json'));
        const scripts=new Set<string>();
        const collect=(hosts:typeof loaded.project.hosts)=>{for(const host of hosts){if(host.script)scripts.add(host.script);collect(host.children);}};
        collect(loaded.project.hosts);
        result.push({id: loaded.project.id, name: loaded.project.name, scriptCount: scripts.size, updatedAt: stat.mtime.toISOString()});
      } catch { /* Invalid folders remain inaccessible; explicit open provides the diagnosis. */ }
    }
    return result;
  }
  async open(id: string): Promise<LoadedProject> {
    const filename = await safePath(this.root, `${this.id(id)}/project.json`);
    const content = await fs.readFile(filename, 'utf8');
    const project = projectSchema.parse(JSON.parse(content));
    if (project.id !== id) throw new StorageError('目录名与项目ID不一致');
    const directory = path.dirname(filename);
    const files = await walk(directory);
    const checkHosts = async (hosts: Project['hosts']) => { for (const h of hosts) { if(h.script) await safePath(directory, h.script); await checkHosts(h.children); } };
    await checkHosts(project.hosts);
    return {project, revision: hash(content), files};
  }
  async read(id: string, relative: string) {
    const filename = await safePath(this.root, `${this.id(id)}/${relative}`);
    const stat = await fs.stat(filename);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new StorageError('文件不是可编辑文本或超过8MB');
    const content = await fs.readFile(filename, 'utf8');
    return {content, revision:hash(content)};
  }
  async write(id: string, relative: string, content: string, revision: string | null) {
    if (!/\.(lua|json|md|txt|svg)$/.test(relative) || relative.startsWith('provenance/')) throw new StorageError('只允许写入项目文本资源');
    const key = `${this.id(id)}/${relative}`;
    const previous = this.locks.get(key) ?? Promise.resolve();
    const job = previous.catch(() => {}).then(async () => {
      const filename = await safePath(this.root, key, true);
      if (relative === 'project.json') {
        const project = projectSchema.parse(JSON.parse(content));
        if(project.id !== id) throw new StorageError('不能修改项目ID');
      }
      let current: string | null = null;
      try { current = hash(await fs.readFile(filename)); } catch(e) { if((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
      if (current !== revision) throw new StorageError('文件已被外部修改，请重新载入或另存副本', 409);
      await fs.mkdir(path.dirname(filename), {recursive:true});
      await safePath(this.root, key, true);
      const temp = filename + `.tmp-${randomUUID()}`;
      try { await fs.writeFile(temp, content, {flag:'wx'}); await fs.rename(temp, filename); }
      finally { await fs.rm(temp, {force:true}); }
      return {revision:hash(content)};
    });
    this.locks.set(key, job);
    try { return await job; } finally { if(this.locks.get(key) === job) this.locks.delete(key); }
  }
  async importDirectory(source: string, id: string, manifest?: unknown) {
    this.id(id);
    if (!path.isAbsolute(source)) throw new StorageError('导入源必须是绝对路径');
    const realSource = await fs.realpath(source);
    if (inside(realSource, this.root) || inside(this.root, realSource)) throw new StorageError('导入源与工作区不可互相包含');
    if ((await fs.lstat(source)).isSymbolicLink()) throw new StorageError('导入源不能是链接');
    const entries = await walk(realSource);
    if (entries.reduce((sum,e) => sum + e.bytes,0) > 512 * 1024 * 1024) throw new StorageError('项目超过512MB');
    const parsed = projectSchema.parse(manifest ?? JSON.parse(await fs.readFile(path.join(realSource,'project.json'),'utf8')));
    const project = {...parsed,id};
    const destination = await safePath(this.root, id, true);
    try { await fs.lstat(destination); throw new StorageError('项目ID已存在',409); } catch(e) { if((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    const staging = path.join(this.root, `.import-${randomUUID()}`);
    await fs.mkdir(staging);
    try {
      const provenance = [];
      for(const entry of entries) {
        // Copy bytes ourselves: no execution of source scripts, no link creation.
        const sourceFile = await safePath(realSource, entry.path);
        const bytes = await fs.readFile(sourceFile);
        const target = path.join(staging, entry.path);
        await fs.mkdir(path.dirname(target), {recursive:true}); await fs.writeFile(target,bytes);
        provenance.push({path:entry.path, bytes:bytes.length, sha256:hash(bytes)});
      }
      const checkHosts = async (hosts: Project['hosts']) => { for (const h of hosts) { if(h.script) await safePath(staging,h.script); await checkHosts(h.children); } };
      await checkHosts(project.hosts);
      await fs.writeFile(path.join(staging,'project.json'),JSON.stringify(project,null,2)+'\n');
      await fs.mkdir(path.join(staging,'provenance'),{recursive:true});
      await fs.writeFile(path.join(staging,'provenance','source.json'),JSON.stringify({source:realSource, copiedAt:new Date().toISOString(), files:provenance},null,2)+'\n');
      await renameDirectory(staging,destination);
    } catch(e) { await fs.rm(staging,{recursive:true,force:true}); throw e; }
    return this.open(id);
  }
  async importSource(source:string,id:string,manifest?:unknown){
    if(typeof source!=='string'||!path.isAbsolute(source))throw new StorageError('导入源必须是绝对路径');
    const stat=await fs.lstat(source);
    if(stat.isSymbolicLink())throw new StorageError('导入源不能是链接');
    if(stat.isDirectory())return this.importDirectory(source,id,manifest);
    if(!stat.isFile()||path.extname(source).toLowerCase()!=='.lua'||stat.size>8*1024*1024)throw new StorageError('单文件导入仅支持8MB以内的Lua脚本');
    this.id(id);const realSource=await fs.realpath(source);
    if(inside(this.root,realSource))throw new StorageError('不能将工作区文件作为外部导入源');
    const name=path.basename(source),bytes=await fs.readFile(realSource);
    const project=projectSchema.parse(manifest??{schemaVersion:1,id,name:path.basename(name,'.lua'),canvas:{width:1600,height:900},seed:42,
      hosts:[{id:'root',name:path.basename(name,'.lua'),script:name,active:true,children:[]}],
      templates:[['Prefab_Image','image'],['Prefab_TextField','text'],['Prefab_Container','container'],['Prefab_CursorArea','cursor'],['Prefab_Button','button']].map(([name,kind])=>({name,kind,realIds:[],imageId:kind==='image'?100001:undefined})),
      notes:['由单Lua导入生成；仅设置一个根宿主。依赖其它脚本、子宿主或项目状态时，请配置project.json。真实模板ID需按目标千星项目填写。']});
    project.id=id;
    const destination=await safePath(this.root,id,true),staging=path.join(this.root,`.import-${randomUUID()}`);
    try{await fs.lstat(destination);throw new StorageError('项目ID已存在',409);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
    await fs.mkdir(staging);
    try{
      await fs.writeFile(path.join(staging,name),bytes);
      const check=async(hosts:Project['hosts'])=>{for(const h of hosts){if(h.script)await safePath(staging,h.script);await check(h.children);}};await check(project.hosts);
      await fs.writeFile(path.join(staging,'project.json'),JSON.stringify(project,null,2)+'\n');await fs.mkdir(path.join(staging,'provenance'));
      await fs.writeFile(path.join(staging,'provenance/source.json'),JSON.stringify({source:realSource,copiedAt:new Date().toISOString(),files:[{path:name,bytes:bytes.length,sha256:hash(bytes)}]},null,2)+'\n');
      await renameDirectory(staging,destination);
    }catch(e){if(!inside(this.root,staging))throw new StorageError('暂存路径异常');await fs.rm(staging,{recursive:true,force:true});throw e;}
    return this.open(id);
  }
  async exportDirectory(id:string){
    const loaded=await this.open(id),directory=await safePath(this.root,this.id(id));
    const exportRoot=path.join(path.dirname(this.root),'exports');
    await fs.mkdir(exportRoot,{recursive:true});
    if((await fs.lstat(exportRoot)).isSymbolicLink())throw new StorageError('导出目录不能是链接');
    const exportId=`${id}-${Date.now()}-${randomUUID().slice(0,8)}`;
    const destination=await safePath(exportRoot,exportId,true),staging=await safePath(exportRoot,`.export-${randomUUID()}`,true);
    if(loaded.files.reduce((sum,f)=>sum+f.bytes,0)>512*1024*1024)throw new StorageError('项目超过512MB');
    await fs.mkdir(staging);
    try{
      const files:{path:string;bytes:number;sha256:string}[]=[];
      for(const entry of loaded.files){const bytes=await fs.readFile(await safePath(directory,entry.path));const output=await safePath(staging,entry.path,true);await fs.mkdir(path.dirname(output),{recursive:true});await fs.writeFile(output,bytes,{flag:'wx'});files.push({path:entry.path,bytes:bytes.length,sha256:hash(bytes)});}
      const after=await walk(directory);
      if(after.length!==files.length||after.some(f=>!files.some(a=>a.path===f.path)))throw new StorageError('导出期间文件列表变化，请重试',409);
      for(const file of files)if(hash(await fs.readFile(await safePath(directory,file.path)))!==file.sha256)throw new StorageError('导出期间文件内容变化，请重试',409);
      // Sidecar index belongs to the export container, not the copied project.
      await renameDirectory(staging,destination);
      const index={schemaVersion:1,projectId:id,exportedAt:new Date().toISOString(),directory:destination,files};
      await fs.writeFile(path.join(exportRoot,exportId+'.manifest.json'),JSON.stringify(index,null,2)+'\n',{flag:'wx'});
      return index;
    }catch(e){if(!inside(exportRoot,staging))throw new StorageError('暂存路径异常');await fs.rm(staging,{recursive:true,force:true});throw e;}
  }
}
