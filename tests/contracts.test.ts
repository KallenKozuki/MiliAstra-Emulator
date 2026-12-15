import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { MiliastraRuntime } from '../src/runtime/runtime.ts';
import { full } from './fixtures.ts';
const bootstrap=await fs.readFile('src/runtime/bootstrap.lua','utf8');
const wasm=await fs.readFile('public/assets/lua-5.3.6.wasm');
test('independent environments, lifecycle, transform tuples, zero-based order and no-return Invoke',async()=>{
  const project={...full,hosts:[{id:'root',name:'Root',active:true,script:'Root.lua',children:[{id:'child',name:'Child',active:false,script:'Child.lua',children:[]}]}]};
  const runtime=await MiliastraRuntime.create({project,scripts:{
    'Root.lua':`isolated="root"
local result={}
function OnInit() result[#result+1]="init";assert(#script.object:GetScripts()==0);assert(script.object:GetScriptByPath("Root")==nil) end
function OnEnable() result[#result+1]="enable" end
function OnStart()
 result[#result+1]="start"
 assert(io==nil and os==nil and require==nil and debug==nil and coroutine==nil)
 local w,h=game.GetUICanvasSize(); assert(w==1600 and h==900)
 local rx,ry=script.object:GetAnchoredPosition(); assert(rx==0 and ry==0,"root local origin must not include canvas center")
 local child=script.object:GetChild("Child"); assert(not child.activeInHierarchy)
 child:SetActive(true)
 local h=child:GetScriptByPath("Child"); assert(h:Invoke("Check")==nil)
 local a=game.InstantiateClientUIControl(Prefab_Image,script.object)
 local b=game.InstantiateClientUIControl(Prefab_Image,script.object)
 a:SetAnchoredPosition(12,34);local x,y=a:GetAnchoredPosition();assert(x==12 and y==34)
 a:SetLocalScale(2,3,1);local sx,sy,sz=a:GetLocalScale();assert(sx==2 and sy==3 and sz==1)
 assert(a:GetSiblingIndex()==1 and b:GetSiblingIndex()==2)
 assert(not a:SetAsLastSibling() and a:GetSiblingIndex()==1)
 assert(pcall(function()game.DestroyClientUIControl(a)end) and a.alive)
 child:SetVisible(false);h:Invoke("CheckVisible")
 child:SetActive(false);child:SetActive(true)
end
function GetOrder() return table.concat(result,",") end
function SortOutsideLifecycle()
 local children=script.object:GetChildren();local a=children[2]
 assert(a:SetAsLastSibling() and a:GetSiblingIndex()==2)
 assert(not a:SetSiblingIndex(3));assert(a:GetSiblingIndex()==2)
end
function ToggleChild()local child=script.object:GetChild("Child");child:SetActive(false);child:SetActive(true)end`,
    'Child.lua':`isolated="child"
local result={}
function OnInit()result[#result+1]="init"end
function OnEnable()result[#result+1]="enable"end
function OnStart()result[#result+1]="start";script:EnableUpdate(true)end
function OnDisable()result[#result+1]="disable"end
function Check()assert(isolated=="child");return 123 end
function CheckVisible()assert(script.object.activeInHierarchy and not script.object.visible)end
function GetOrder()return table.concat(result,",")end`,
  }},bootstrap,wasm);
  try{assert.equal(runtime.snapshot().errors,0,JSON.stringify(runtime.snapshot().logs));assert.equal(runtime.invoke('Root','GetOrder'),'init,start,enable');assert.equal(runtime.invoke('Child','GetOrder'),'init,start,enable');runtime.invoke('Root','SortOutsideLifecycle');runtime.invoke('Root','ToggleChild');assert.equal(runtime.invoke('Child','GetOrder'),'init,start,enable,disable,enable');assert.equal(runtime.snapshot().errors,0,JSON.stringify(runtime.snapshot().logs));assert(runtime.snapshot().logs.some(l=>l.kind==='warning'&&l.message.includes('排序')));}finally{runtime.close();}
});
test('tween values and completion advance with simulated time; pcall cannot hide missing APIs',async()=>{
  const project={...full,hosts:[{id:'root',name:'Root',active:true,script:'Root.lua',children:[]}]};
  const runtime=await MiliastraRuntime.create({project,scripts:{'Root.lua':`
local image,done
function OnStart()
 image=game.InstantiateClientUIControl(Prefab_Image,script.object)
 game.Tween(image,{anchoredPositionX=100,imageColor=Color(0,100,200,100)},1):SetEase(Enum.EaseType.Linear):SetOnComplete(function()done=true end):Play()
end
function State()return {x=image.anchoredPositionX,done=done or false,color=image.imageColor}end
function Bad()local ok=pcall(function()game.NonexistentMethod()end);assert(not ok)end
`}},bootstrap,wasm);
  try{runtime.step(30);let state=runtime.invoke('Root','State');assert(Math.abs(state.x-50)<.0001);assert.equal(state.done,false);runtime.step(31);state=runtime.invoke('Root','State');assert.equal(state.x,100);assert.equal(state.done,true);assert.deepEqual(state.color,[0,100,200,100]);runtime.invoke('Root','Bad');assert(runtime.snapshot().logs.some(l=>l.kind==='unsupported'&&l.message==='game.NonexistentMethod'&&l.source==='Root.lua'));}finally{runtime.close();}
});
