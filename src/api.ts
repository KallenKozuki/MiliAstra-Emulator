import type { LoadedProject, ProjectSummary } from './shared/project';
let token='';
export async function api<T>(url:string, init:RequestInit={}):Promise<T> {
  const response=await fetch(`/api${url}`,{...init,headers:{'Content-Type':'application/json','X-Session-Token':token,...init.headers}});
  const data=await response.json();if(!response.ok)throw new Error(data.error ?? `HTTP ${response.status}`);return data;
}
export async function session(){const data=await api<{token:string;workspace:string;startup?:string;player?:boolean}>('/session');token=data.token;return data;}
export const listProjects=()=>api<ProjectSummary[]>('/projects');
export const openProject=(id:string)=>api<LoadedProject>(`/projects/${id}`);
export const readFile=(id:string,path:string)=>api<{content:string;revision:string}>(`/projects/${id}/file?path=${encodeURIComponent(path)}`);
export const writeFile=(id:string,path:string,content:string,revision:string|null)=>api<{revision:string}>(`/projects/${id}/file`,{method:'PUT',body:JSON.stringify({path,content,revision})});
export function watchFiles(onChange:(event:{event:string;path:string})=>void){const source=new EventSource(`/api/events?token=${token}`);source.onmessage=e=>onChange(JSON.parse(e.data));return()=>source.close();}
