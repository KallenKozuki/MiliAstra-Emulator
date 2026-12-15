type Handler=(args:any)=>unknown|Promise<unknown>;
const handlers=new Map<string,Handler>();
export function registerCommand(name:string,handler:Handler){handlers.set(name,handler);return()=>{if(handlers.get(name)===handler)handlers.delete(name);};}
export async function command<T=unknown>(name:string,args:unknown={}):Promise<T>{const handler=handlers.get(name);if(!handler)throw new Error(`命令尚未就绪：${name}`);return await handler(args) as T;}
export const agentAPI={command,commands:()=>[...handlers.keys()].sort(),version:1};
declare global {interface Window {miliastra:typeof agentAPI}}
window.miliastra=agentAPI;
