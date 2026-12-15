import type { ZodType } from 'zod';
import type { Prefab } from './prefab';
import type { Project } from '../shared/project';

export interface EditorResources { prefabs:Record<string,Prefab> }
export interface EditorIssue { path:string; message:string }
export interface EditorPlugin<T> {
  id:string; title:string; extension:string;
  schema:ZodType<T>;
  create():T;
  validate(document:T,resources:EditorResources):EditorIssue[];
  serialize(document:T):string;
  deserialize(source:string):T;
  exportLua(document:T,resources:EditorResources,target:Project):string;
  tools:readonly {id:string;label:string}[];
}
export class EditorRegistry {
  private plugins=new Map<string,EditorPlugin<unknown>>();
  register<T>(plugin:EditorPlugin<T>){if(this.plugins.has(plugin.id))throw new Error(`Editor已注册：${plugin.id}`);this.plugins.set(plugin.id,plugin as EditorPlugin<unknown>);return()=>this.plugins.delete(plugin.id);}
  get<T>(id:string){const plugin=this.plugins.get(id);if(!plugin)throw new Error(`Editor未注册：${id}`);return plugin as EditorPlugin<T>;}
  list(){return [...this.plugins.values()].map(({id,title,extension,tools})=>({id,title,extension,tools}));}
}
export const editors=new EditorRegistry();
