import { test,expect } from '@playwright/test';
import type { RuntimeSnapshot,SceneNode } from '../../src/runtime/types';
test('runtime tree selects art, jumps to exact source line, preserves scene across tabs and saves replay',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'输入测试 1 份运行脚本'}).click();await page.getByRole('button',{name:'运行预览',exact:true}).click();await expect(page.getByText('运行时已载入',{exact:true})).toBeVisible();
  await page.evaluate(()=>window.miliastra.command('runtime.pause'));await page.evaluate(()=>window.miliastra.command('runtime.step',{count:5}));
  const snapshot=await page.evaluate(()=>window.miliastra.command<RuntimeSnapshot>('runtime.snapshot')),title=snapshot.nodes.find(n=>n.text==='输入测试')!;
  const matches=await page.evaluate(name=>window.miliastra.command<SceneNode[]>('runtime.query',{name,kind:'text'}),title.name);expect(matches.some(n=>n.id===title.id)).toBe(true);
  await page.getByRole('textbox',{name:'搜索运行控件'}).fill(String(title.id));await page.getByRole('treeitem').getByRole('button',{name:title.name,exact:true}).click();await page.screenshot({path:`${process.env.MILIASTRA_TEST_ROOT}/evidence/runtime-tree-source.png`,fullPage:true});
  await page.getByRole('button',{name:`源码 ${title.source}:${title.line}`,exact:true}).click();
  const source=page.getByRole('textbox',{name:'Lua 源码编辑器'});await expect(source).toBeVisible();
  const cursorLine=await source.evaluate((el:HTMLTextAreaElement)=>el.value.slice(0,el.selectionStart).split('\n').length);expect(cursorLine).toBe(title.line);
  await page.getByRole('button',{name:'运行预览',exact:true}).click();const after=await page.evaluate(()=>window.miliastra.command<RuntimeSnapshot>('runtime.snapshot'));expect(after.frame).toBe(snapshot.frame);
  const saved=await page.evaluate(()=>window.miliastra.command<{path:string}>('runtime.saveRecording',{path:'replays/inspector-test.replay.json'}));expect(saved.path).toBe('replays/inspector-test.replay.json');
  await page.evaluate(()=>window.miliastra.command('runtime.step',{count:10}));await page.evaluate(()=>window.miliastra.command('runtime.replayFile',{path:'replays/inspector-test.replay.json'}));expect(await page.evaluate(()=>window.miliastra.command('runtime.snapshot'))).toEqual(snapshot);
  const logs=await page.evaluate(()=>window.miliastra.command<{logs:unknown[];signals:unknown[];diagnostics:unknown[]}>('runtime.logs'));expect(Array.isArray(logs.logs)&&Array.isArray(logs.signals)&&Array.isArray(logs.diagnostics)).toBe(true);
});
