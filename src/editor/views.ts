import type { ComponentType } from 'react';
import type { Project } from '../shared/project';
import { editors } from './plugin';
import type { RuntimeBundle } from '../runtime/types';
export interface EditorViewProps {project:Project|null;onPlay:(bundle:RuntimeBundle)=>Promise<void>;onError:(message:string)=>void}
const views=new Map<string,ComponentType<EditorViewProps>>();
export function registerEditorView(id:string,view:ComponentType<EditorViewProps>){editors.get(id);if(views.has(id))throw new Error(`Editor视图重复：${id}`);views.set(id,view);}
export function editorViews(){return editors.list().filter(p=>views.has(p.id)).map(p=>({...p,Component:views.get(p.id)!}));}
