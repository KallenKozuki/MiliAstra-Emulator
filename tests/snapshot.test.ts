import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {MiliastraRuntime} from '../src/runtime/runtime';
import {projectSchema} from '../src/shared/project';
import {full} from './fixtures';
import type {RuntimeSnapshot} from '../src/runtime/types';
import {RuntimeTimeline} from '../src/runtime/timeline';

const bootstrap=await fs.readFile('src/runtime/bootstrap.lua','utf8'),wasm=await fs.readFile('public/assets/lua-5.3.6.wasm');
function fullReference(runtime:MiliastraRuntime):RuntimeSnapshot {
  // Independent full Lua export remains available only to this test, not game code.
  const raw=(runtime as any).engine.run('return EMU_SNAPSHOT(false)').values[0] as RuntimeSnapshot;
  raw.diagnostics=[...runtime.diagnostics];
  for(const key of ['nodes','logs','signals','keyListeners'] as const)if(!Array.isArray(raw[key]))(raw as any)[key]=[];
  for(const n of raw.nodes){if(!n.parent)n.parent=null;if(!Array.isArray(n.children))n.children=[];if(!Array.isArray(n.events))n.events=[];}
  return raw;
}
test('delta snapshots equal independent full exports through mutation, hierarchy, events, animation and destruction',async()=>{
  const project=projectSchema.parse({...full,hosts:[{id:'root',name:'Root',script:'Root.lua',active:true,children:[]}],templates:[...full.templates,{name:'Effect',kind:'effect',realIds:[987654],aliases:[],children:[]}]});
  const runtime=await MiliastraRuntime.create({project,scripts:{'Root.lua':`
local a,b,c,text,hit,effect,cb,aliasColor
function OnStart()
 a=game.InstantiateClientUIControl(Prefab_Container,script.object);a.name="A";a:SetActive(true)
 b=game.InstantiateClientUIControl(Prefab_Container,script.object);b.name="B";b:SetActive(true)
 c=game.InstantiateClientUIControl(Prefab_Image,a);c.name="Image";c:SetActive(true)
 text=game.InstantiateClientUIControl(Prefab_TextField,a);text:SetActive(true)
 hit=game.InstantiateClientUIControl(Prefab_CursorArea,a);hit:SetActive(true)
 effect=game.InstantiateClientUIControl(987654,a);effect:SetActive(true)
 cb=function()text.text="clicked"end
end
function Change(i)
 if i==1 then c:SetAnchoredPosition(12,34);c:SetSizeDelta(45,67);c:SetPivot(.2,.8);c:SetAnchorMin(0,0);c:SetAnchorMax(1,1);c:SetLocalScale(2,3,1);c:SetLocalRotation(0,0,35)
 elseif i==2 then c.imageColor[1]=37;text.fontColor[2]=60;text.bgColor[4]=55;text.outlineColor[3]=99;text.text="changed";text.fontSize=19;c:SetImage(Enum.ImageSource.StaticReference,100003)
 elseif i==3 then c.parent=b;text:SetAsFirstSibling();a:SetSizeDelta(200,100);text.minimumFontSize=nil
 elseif i==4 then b:SetActive(false);a:SetVisible(false)
 elseif i==5 then b:SetActive(true);a:SetVisible(true);hit:AddCursorEventListener(Enum.CursorEventType.CursorClick,cb);script.object:AddKeyEventListener(Enum.KeyEventType.KeyboardJumpKeyDown,cb)
 elseif i==6 then hit:RemoveCursorEventListener(Enum.CursorEventType.CursorClick,cb);script.object:RemoveAllKeyEventListeners();effect:PlayAnimation()
 elseif i==7 then game.Tween(c,{anchoredPositionX=300,imageColor=Color(90,100,110,120)},.3):Play()
 elseif i==8 then effect:StopAnimation();c:SetVisible(false)
 elseif i==9 then game.DestroyClientUIControl(a)
 elseif i==10 then c.imageColor[4]=18;game.DestroyClientUIControl(b)
 end
end
function ReplaceEqualColor()aliasColor=Color(255,255,255,255);c.imageColor=aliasColor end
function MutateAlias()aliasColor[2]=17 end
function Burst(count)for i=1,count do print("entry "..i)end end`}},bootstrap,wasm);
  const verify=()=>{const actual=runtime.snapshot();assert.equal(actual.errors,0,JSON.stringify(actual.logs));assert.deepEqual(actual,fullReference(runtime));return actual;};
  try{
    const first=verify();const stable=verify();assert.equal(stable.nodes,first.nodes);assert.equal(runtime.lastDelta.nodes.length,0);
    runtime.invoke('Root','ReplaceEqualColor');verify();assert.equal(runtime.lastDelta.nodes.length,0);
    runtime.invoke('Root','MutateAlias');assert.equal(verify().nodes.find(n=>n.name==='Image')!.imageColor[1],17);assert.equal(first.nodes.find(n=>n.name==='Image')!.imageColor[1],255);
    for(let i=1;i<=10;i++){runtime.invoke('Root','Change',[i]);verify();if(i===1){assert.equal(runtime.lastDelta.nodes.length,1);assert.equal(runtime.lastDelta.nodes[0].x,12);assert(!('name'in runtime.lastDelta.nodes[0]));assert(!('children'in runtime.lastDelta.nodes[0]));}for(let n=0;n<65;n++){runtime.step();verify();}}
    assert.equal(runtime.snapshot().nodes.length,1);assert.equal(first.nodes.length,7,'previous snapshots remain unchanged');
    runtime.invoke('Root','Burst',[600]);const capped=verify();assert.equal(capped.logs.length,500);assert.equal(capped.logs.at(-1)!.message,'entry 600');
    assert.equal(verify().logs,capped.logs);assert.equal(runtime.lastDelta.logsAppend!.length,0);
    runtime.invoke('Root','Burst',[3]);const appended=verify();assert.equal(appended.logs.length,500);assert.equal(appended.logs.at(-1)!.message,'entry 3');assert.equal(capped.logs.at(-1)!.message,'entry 600');
  }finally{runtime.close();}
});

test('replacing a subtree between snapshots preserves order and routes input only to live controls',async()=>{
  const project=projectSchema.parse({...full,hosts:[{id:'root',name:'Root',script:'Root.lua',active:true,children:[]}]});
  const runtime=await MiliastraRuntime.create({project,scripts:{'Root.lua':`
local panel,hit,clicks,jumps
function Replace(listen)
 local old,child=panel,hit
 if old then game.DestroyClientUIControl(old) end
 panel=game.InstantiateClientUIControl(Prefab_Container,nil);panel.name="Panel";panel:SetActive(true)
 hit=game.InstantiateClientUIControl(Prefab_CursorArea,panel);hit.name="Hit";hit:SetActive(true)
 if old then
  assert(old.alive==false and child.alive==false)
  assert(game.GetClientUIControl(old.id)==nil and game.GetClientUIControl(child.id)==nil)
 end
 assert(#game.GetClientUIRoots()==2 and game.FindClientUIRoot("Panel"):FindChild("Hit")==hit)
 assert(game.GetClientUIControl(hit.id)==hit)
 clicks,jumps=0,0
 hit:AddCursorEventListener(Enum.CursorEventType.CursorClick,function()clicks=clicks+1 end)
 if listen then panel:AddKeyEventListener(Enum.KeyEventType.KeyboardJumpKeyDown,function()jumps=jumps+1 end) end
end
function OnStart()
 Replace(true)
 game.InstantiateClientUIControl(Prefab_TextField,script.object)
 game.InstantiateClientUIControl(Prefab_Image,script.object)
end
function Counts()return {clicks,jumps}end`}},bootstrap,wasm);
  try{
    let target=runtime.snapshot().nodes.find(n=>n.kind==='cursor')!.id;
    for(const listen of [false,true,false]){
      runtime.invoke('Root','Replace',[true]); // Never exported before the next replacement.
      runtime.invoke('Root','Replace',[listen]);
      const next=runtime.snapshot(),key='KeyboardJumpKeyDown';
      assert.equal(next.errors,0,JSON.stringify(next.logs));
      assert.deepEqual(next,fullReference(runtime));
      assert.deepEqual(next.nodes.map(n=>n.kind),['container','text','image','container','cursor']);
      assert.deepEqual(next.keyListeners,listen?[key]:[]);
      runtime.input({type:'CursorClick',target});
      assert.deepEqual(runtime.invoke('Root','Counts'),[0,0]);
      const hit=next.nodes.at(-1)!;
      assert(hit.id>target);assert.deepEqual(hit.events,['CursorClick']);
      target=hit.id;
      runtime.input({type:'CursorClick',target});
      runtime.input({type:'key',key});
      assert.deepEqual(runtime.invoke('Root','Counts'),[1,Number(listen)]);
    }
    assert.equal(runtime.snapshot().errors,0);
  }finally{runtime.close();}
});

test('script retirement during load and update leaves later callbacks intact',async()=>{
  const hosts=['First','Self','Pending','Last'].map(name=>({id:name,name,script:name+'.lua',active:true,children:[]}));
  const project=projectSchema.parse({...full,hosts});
  const runtime=await MiliastraRuntime.create({project,scripts:{
    'First.lua':'function OnInit() error("retired host initialized") end',
    'Self.lua':`
game.DestroyClientUIControl(game.FindClientUIRoot("First"))
game.DestroyClientUIControl(game.FindClientUIRoot("Pending"))
function OnStart() script:EnableUpdate(true) end
function OnUpdate() game.DestroyClientUIControl(script.object) end
function OnDestroy() print("retired") end`,
    'Pending.lua':'error("loaded script on destroyed host")',
    'Last.lua':`
function OnInit() print("init") end
function OnStart() script:EnableUpdate(true) end
function OnUpdate() print("updated") end`
  }},bootstrap,wasm);
  try{
    assert.deepEqual(runtime.snapshot().nodes.map(n=>n.name),['Self','Last']);
    runtime.step();runtime.snapshot();runtime.step();
    const state=runtime.snapshot();
    assert.equal(state.errors,0,JSON.stringify(state.logs));
    assert.deepEqual(state.logs.map(l=>l.message),['init','retired','updated','updated']);
    assert.deepEqual(state.nodes.map(n=>n.name),['Last']);
    assert.deepEqual(state,fullReference(runtime));
  }finally{runtime.close();}
});

test('destroyed subtrees and listener closures can be collected while the game stays open',async()=>{
  const project=projectSchema.parse({...full,hosts:[{id:'root',name:'Root',script:'Root.lua',active:true,children:[]}]});
  const runtime=await MiliastraRuntime.create({project,scripts:{'Root.lua':`
local weak=setmetatable({},{__mode='k'})
local page,held
function Rebuild()
 if page then game.DestroyClientUIControl(page) end
 page=game.InstantiateClientUIControl(Prefab_Container,script.object)
 page:SetActive(true)
 local icon=game.InstantiateClientUIControl(Prefab_Image,page)
 local hit=game.InstantiateClientUIControl(Prefab_CursorArea,page)
 icon.imageColor=Color(60,70,80,255)
 hit:AddCursorEventListener(Enum.CursorEventType.CursorClick,function() icon.imageColor[1]=100 end)
 page:AddKeyEventListener(Enum.KeyEventType.KeyboardJumpKeyDown,function() hit:SetActive(true) end)
 weak[page],weak[icon],weak[hit]=true,true,true
 if not held then held=icon end
end
function Count()
 assert(not held.alive and not held.activeInHierarchy and game.GetClientUIControl(held.id)==nil)
 local n=0
 for _ in pairs(weak) do n=n+1 end
 return n
end`}},bootstrap,wasm);
  try{
    for(let i=0;i<100;i++){
      runtime.invoke('Root','Rebuild');
      const state=runtime.snapshot();
      assert.equal(state.errors,0);
      assert.equal(state.nodes.length,4);
    }
    // Exercise the existing VM from the test harness, without exposing GC to games.
    const result=(runtime as any).engine.run("collectgarbage('collect');collectgarbage('collect')");
    assert(result.ok,result.error);
    assert.equal(runtime.invoke('Root','Count'),4,'one retained handle plus the three live controls');
    assert.equal(runtime.snapshot().errors,0);
  }finally{runtime.close();}
});

test('unsubscribed pointer events remain recorded without a Worker trip; preceding callbacks can add listeners',async()=>{
  const project=projectSchema.parse({...full,hosts:[{id:'root',name:'Root',script:'Root.lua',active:true,children:[]}]});
  const scripts={'Root.lua':`local hit,label
function OnStart()
 hit=game.InstantiateClientUIControl(Prefab_CursorArea,script.object);hit:SetActive(true)
 label=game.InstantiateClientUIControl(Prefab_TextField,script.object);label:SetActive(true);label.text="before"
 hit:AddCursorEventListener(Enum.CursorEventType.CursorDown,function()
   hit:RemoveAllCursorEventListeners()
   hit:AddCursorEventListener(Enum.CursorEventType.CursorUp,function()label.text="after"end)
 end)
end`};
  const runtimes=await Promise.all([0,1].map(()=>MiliastraRuntime.create({project,scripts},bootstrap,wasm)));let trips=0;
  const timelines=runtimes.map(rt=>new RuntimeTimeline({async command(type,payload:any){trips++;assert.equal(type,'input');rt.input(payload);return{snapshot:rt.snapshot(),diagnostics:[]};}},rt.snapshot(),{projectId:'test',seed:42,aspect:'16:9'},()=>{}));
  try{
    const target=timelines[0].snapshot.nodes.find(n=>n.kind==='cursor')!.id;
    await Promise.all(['CursorEnter','CursorDown','CursorUp','CursorDown'].map(type=>timelines[0].input({type,target})));
    assert.equal(trips,2);assert.equal(timelines[0].recording().actions.length,4);assert(timelines[0].snapshot.nodes.some(n=>n.text==='after'));
    await timelines[1].replay(timelines[0].recording());assert.equal(trips,4);assert.deepEqual(timelines[1].snapshot,timelines[0].snapshot);
  }finally{timelines.forEach(t=>t.close());runtimes.forEach(r=>r.close());}
});
