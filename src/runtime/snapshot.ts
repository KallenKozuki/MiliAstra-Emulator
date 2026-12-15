import type {RuntimeSnapshot,SceneNode} from './types';

/** Wire packets carry changed nodes only; callers still receive an immutable full view. */
export type ScenePatch=Partial<SceneNode>&{id:number;unset?:string[]};
export interface SnapshotDelta extends Omit<RuntimeSnapshot,'logs'|'nodes'> {nodes:ScenePatch[];removed:number[];logs?:RuntimeSnapshot['logs'];logsAppend?:RuntimeSnapshot['logs']}
export function mergeSnapshot(previous:RuntimeSnapshot|undefined,delta:SnapshotDelta):RuntimeSnapshot {
  const {removed,logsAppend,...state}=delta;
  let nodes:SceneNode[];
  if(previous&&!removed.length&&!delta.nodes.length)nodes=previous.nodes;
  else{
    const byId=new Map(previous?.nodes.map(n=>[n.id,n])??[]);
    for(const id of removed)byId.delete(id);
    for(const patch of delta.nodes){const {unset,...fields}=patch;const node={...byId.get(patch.id),...fields} as SceneNode;for(const key of unset??[])delete (node as any)[key];byId.set(node.id,node);}
    nodes=[...byId.values()];
  }
  const logs=delta.logs??(logsAppend?.length?[...(previous?.logs??[]),...logsAppend].slice(-500):(previous?.logs??[]));
  return {...state,nodes,logs};
}
