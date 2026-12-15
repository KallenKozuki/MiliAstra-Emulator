import { parse } from 'luaparse';
import type { Project } from '../shared/project';
export interface SourceChange { symbol:string; from:number; to:number; line:number; start:number; end:number }
export function templateHandles(project:Project){return project.templates.map((t,i)=>({...t,handle:10000000+i}));}
export function transformTemplates(source:string,project:Project){
  const ast=parse(source,{luaVersion:'5.3',ranges:true,locations:true,scope:true,encodingMode:'none'});
  const symbols=new Map(templateHandles(project).flatMap(t=>[t.name,...t.aliases].map(name=>[name,t.handle] as const)));
  const changes:SourceChange[]=[];const diagnostics:string[]=[];
  const declared=new Set<string>();
  function replace(symbol:string,node:any){
    const handle=symbols.get(symbol);if(handle===undefined)return;
    if(node?.type!=='NumericLiteral'){diagnostics.push(`${symbol}: 模板声明必须是数字常量；复杂表达式保留原样`);return;}
    changes.push({symbol,from:node.value,to:handle,line:node.loc.start.line,start:node.range[0],end:node.range[1]});
  }
  // Only the chunk's configuration declarations are rewritten. Inner locals/parameters
  // shadow normally; all uses and gameplay expressions remain exactly as authored.
  for(const statement of ast.body){
    if(statement.type!=='LocalStatement' && statement.type!=='AssignmentStatement')continue;
    statement.variables.forEach((variable:any,i:number)=>{
      if(variable.type!=='Identifier')return;const value=statement.init[i];if(!value)return;
      const relevant=symbols.has(variable.name)||[...symbols.keys()].some(s=>s.startsWith(variable.name+'.'));
      if(relevant&&declared.has(variable.name)){diagnostics.push(`${variable.name}: 后续重声明/赋值保留原样，避免改写同名局部变量`);return;}
      if(relevant)declared.add(variable.name);
      if(value.type==='TableConstructorExpression')for(const field of value.fields){if(field.type==='TableKeyString')replace(`${variable.name}.${field.key.name}`,field.value);}
      else replace(variable.name,value);
    });
  }
  let code=source;for(const c of [...changes].sort((a,b)=>b.start-a.start))code=code.slice(0,c.start)+String(c.to)+code.slice(c.end);
  return {code,changes,diagnostics};
}
