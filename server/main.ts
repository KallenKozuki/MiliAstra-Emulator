import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { ExternalProjects } from './external.ts';
import { watch } from 'chokidar';
import { ZodError } from 'zod';
import { ProjectStore, StorageError, safePath, walk, inside } from './storage.ts';
import { longMapSchema } from '../src/editor/longmap.ts';
import { parsePrefab } from '../src/editor/prefab.ts';
import { instanceStageSchema, composeInstances } from '../src/editor/instances.ts';

const appRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const workspace=path.resolve(process.env.MILIASTRA_WORKSPACE || path.join(appRoot,'../MiliAstra-Workspace'));
if(inside(appRoot,workspace)||inside(workspace,appRoot))throw new Error('请选择模拟器目录以外的独立工作区');
await fs.mkdir(workspace,{recursive:true});
const realRoot=await fs.realpath(appRoot),realWorkspace=await fs.realpath(workspace);
if(inside(realRoot,realWorkspace)||inside(realWorkspace,realRoot))throw new Error('工作区与模拟器路径重叠');
for(const folder of ['projects','library','maps','cache','exports','logs'])
  await fs.mkdir(await safePath(workspace,folder,true),{recursive:true});
const store=new ProjectStore(path.join(workspace,'projects'));
await store.init();
const libraryStore=new ProjectStore(workspace);
let port=Number(process.env.MILIASTRA_PORT ?? 4310);
let origin=`http://127.0.0.1:${port}`;
const token=randomBytes(32).toString('hex');
const clients=new Set<ServerResponse>();
function notify(event:string,file:string){
  const message=JSON.stringify({event,path:file});
  for(const client of clients)client.write('data: '+message+'\n\n');
}
const external=new ExternalProjects(workspace,notify);
await external.init();
const flag=process.argv.indexOf('--project');
if(flag>=0&&!process.argv[flag+1])throw new Error('--project 需要工程绝对路径');
const startup=flag<0?undefined:(await external.register({source:process.argv[flag+1],temporary:process.argv.includes('--temporary')})).project.id;
const production=process.argv.includes('--production');
const vite=production ? undefined : await (await import('vite')).createServer({root:appRoot,cacheDir:path.join(workspace,'cache/vite'),server:{middlewareMode:true,hmr:false},appType:'spa'});
const json=(res:ServerResponse,status:number,data:unknown) => { res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data)); };
async function body(req:IncomingMessage) {
  let size=0;const parts:Buffer[]=[];
  for await(const chunk of req) { size+=chunk.length;if(size>8*1024*1024) throw new StorageError('请求超过8MB',413);parts.push(chunk); }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new StorageError('请求不是有效JSON'); }
}
function authorize(req:IncomingMessage, url:URL) {
  if(req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) throw new StorageError('无效Host',403);
  if(req.headers.origin && ![origin,`http://localhost:${port}`].includes(req.headers.origin)) throw new StorageError('来源不被允许',403);
  if(req.headers['sec-fetch-site']==='cross-site') throw new StorageError('禁止跨站请求',403);
  if(url.pathname==='/api/session' && req.method==='GET') return;
  const auth=req.headers['x-session-token'] ?? (url.pathname==='/api/events' ? url.searchParams.get('token') : '');
  if(typeof auth!=='string' || auth.length!==token.length || !timingSafeEqual(Buffer.from(auth),Buffer.from(token))) throw new StorageError('本地会话已失效，请刷新',401);
}
const server=http.createServer(async(req,res)=>{
  try {
    const url=new URL(req.url ?? '/',origin);
    if(url.pathname.startsWith('/api/')) {
      authorize(req,url);
      if(url.pathname==='/api/session' && req.method==='GET') return json(res,200,{token,workspace:store.root,version:'0.1.0',startup,player:process.argv.includes('--play')});
      if(url.pathname==='/api/projects' && req.method==='GET') return json(res,200,[...external.list(),...await store.list()]);
      if(url.pathname==='/api/external' && req.method==='POST')return json(res,201,await external.register(await body(req)));
      const actionMatch=url.pathname.match(/^\/api\/external\/(ext-[a-f0-9]{24})\/(pin|touch|remove|folder)$/);
      if(actionMatch && req.method==='POST'){
        const [,id,op]=actionMatch;
        if(op==='folder'){
          if(process.platform!=='win32')throw new StorageError('此平台请手动打开目录');
          const folder=await external.folder(id);
          const explorer=spawn('explorer.exe',[folder],{stdio:'ignore',windowsHide:true});
          await new Promise<void>((resolve,reject)=>{explorer.once('spawn',resolve);explorer.once('error',reject);});
          explorer.unref();
          return json(res,200,{folder});
        }
        return json(res,200,await external.update(id,op as 'pin'|'touch'|'remove'));
      }
      if(url.pathname==='/api/maps' && req.method==='GET')
        return json(res,200,(await walk(path.join(workspace,'maps'))).filter(f=>f.path.endsWith('.level.json')));
      if(url.pathname==='/api/maps/file'){
        const file=url.searchParams.get('path')??'';
        if(!file.endsWith('.level.json'))throw new StorageError('无效地图文件名');
        if(req.method==='GET')return json(res,200,await libraryStore.read('maps',file));
        if(req.method==='PUT'){
          const data=await body(req);
          if(typeof data.content!=='string'||!(data.revision===null||typeof data.revision==='string'))throw new StorageError('需要地图和版本');
          let doc:unknown;
          try{doc=JSON.parse(data.content);}catch{throw new StorageError('地图 JSON 无效');}
          longMapSchema.parse(doc);
          return json(res,200,await libraryStore.write('maps',file,data.content,data.revision));
        }
      }
      if(url.pathname==='/api/library' && req.method==='GET') return json(res,200,(await walk(path.join(workspace,'library'))).filter(f=>f.path.endsWith('.prefab.lua')));
      if(url.pathname==='/api/library/file' && req.method==='GET') return json(res,200,await libraryStore.read('library',url.searchParams.get('path')??''));
      if(url.pathname==='/api/library/file' && req.method==='PUT') {
        const d=await body(req);if(typeof d.content!=='string'||typeof d.path!=='string'||!d.path.endsWith('.prefab.lua')||!(d.revision===null||typeof d.revision==='string'))throw new StorageError('无效预制体文件');
        parsePrefab(d.content);return json(res,200,await libraryStore.write('library',d.path,d.content,d.revision));
      }
      if(url.pathname==='/api/library/instances' && req.method==='GET') return json(res,200,await libraryStore.read('library',url.searchParams.get('path')??''));
      if(url.pathname==='/api/library/instances' && req.method==='PUT') {
        const d=await body(req);
        if(typeof d.content!=='string'||typeof d.path!=='string'||!d.path.endsWith('.instances.json')||!(d.revision===null||typeof d.revision==='string'))throw new StorageError('无效实例场景');
        const stage=instanceStageSchema.parse(JSON.parse(d.content));
        const prefab=parsePrefab((await libraryStore.read('library',stage.prefabPath)).content).prefab;
        composeInstances(prefab,stage);
        return json(res,200,await libraryStore.write('library',d.path,JSON.stringify(stage,null,2)+'\n',d.revision));
      }
      if(url.pathname==='/api/projects/import' && req.method==='POST') {const data=await body(req); if(external.has(data.id))throw new StorageError('外部项目标识已存在',409);return json(res,201,await store.importSource(data.source,data.id,data.manifest));}
      if(url.pathname==='/api/events' && req.method==='GET') {
        res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});res.write(': connected\n\n');clients.add(res);req.on('close',()=>clients.delete(res));return;
      }
      const match=url.pathname.match(/^\/api\/projects\/([a-z0-9_-]+)(?:\/(file|bundle|export))?$/);
      if(match) {
        const [,id,action]=match;
        const projects=external.has(id)?external:store;
        if(projects===external && action==='export')throw new StorageError('外部项目不支持导出副本，请使用复制导入',403);
        if(projects===external && action==='bundle' && req.method==='GET')return json(res,200,await external.bundle(id));
        if(action==='export' && req.method==='POST')return json(res,201,await store.exportDirectory(id));
        if(!action && req.method==='GET') return json(res,200,await projects.open(id));
        if(action==='file' && req.method==='GET') return json(res,200,await projects.read(id,url.searchParams.get('path') ?? ''));
        if(action==='file' && req.method==='PUT') {const d=await body(req);if(typeof d.content!=='string' || !(d.revision===null || typeof d.revision==='string')) throw new StorageError('缺少文件内容或版本');return json(res,200,await projects.write(id,d.path,d.content,d.revision));}
        if(action==='bundle' && req.method==='GET') {
          const loaded=await store.open(id);const scripts:Record<string,string>={};
          const load=async(hosts:typeof loaded.project.hosts)=>{for(const h of hosts){if(h.script) scripts[h.script]=(await store.read(id,h.script)).content;await load(h.children);}};
          await load(loaded.project.hosts);return json(res,200,{...loaded,scripts});
        }
      }
      return json(res,404,{error:'接口不存在'});
    }
    // Validate Host on HTML/assets too: avoids DNS-rebinding access to the session endpoint.
    if(req.headers.host!==`127.0.0.1:${port}` && req.headers.host!==`localhost:${port}`) return json(res,403,{error:'无效Host'});
    if(vite) return vite.middlewares(req,res,()=>json(res,404,{error:'页面不存在'}));
    const rel=decodeURIComponent(url.pathname).replace(/^\//,'') || 'index.html';
    const filename=await safePath(path.join(appRoot,'dist'),rel);
    const mime:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.wasm':'application/wasm','.json':'application/json'};
    res.writeHead(200,{'Content-Type':mime[path.extname(filename)] ?? 'application/octet-stream'});res.end(await fs.readFile(filename));
  } catch(e) {
    const status=e instanceof StorageError ? e.status : e instanceof ZodError ? 400 : (e as NodeJS.ErrnoException).code==='ENOENT' ? 404 : 500;
    if(status===500) console.error(e);
    json(res,status,{error:e instanceof Error?e.message:String(e)});
  }
});
const watcher=watch(store.root,{ignoreInitial:true,ignored:/(^|[\/\\])\.|\.tmp-/});
watcher.on('all',(event,filename)=>notify(event,path.relative(store.root,filename).split(path.sep).join('/')));
const autoOpen=process.argv.includes('--open');
server.once('error',(err:NodeJS.ErrnoException)=>{
  if((!autoOpen&&!process.argv.includes('--auto-port'))||err.code!=='EADDRINUSE')throw err;
  console.warn('端口 '+port+' 已被占用，正在选择空闲端口');
  server.listen(0,'127.0.0.1');
});
server.once('listening',()=>{
  port=(server.address() as {port:number}).port;
  origin='http://127.0.0.1:'+port;
  console.log('千星工坊 Local: '+origin+'\n工作区: '+store.root+'\nCtrl+C 停止服务');
  if(autoOpen&&process.platform==='win32')spawn('explorer.exe',[origin],{windowsHide:true,stdio:'ignore'}).unref();
});
server.listen(port,'127.0.0.1');
let stopping=false;
async function stop(){if(stopping)return;stopping=true;for(const c of clients)c.end();await watcher.close();await external.close();await vite?.close();server.close(()=>process.exit(0));}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
