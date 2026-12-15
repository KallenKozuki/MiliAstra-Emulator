import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {MiliastraRuntime} from '../src/runtime/runtime';
import {projectSchema,type Project} from '../src/shared/project';
import {full} from './fixtures';
const bootstrap=await fs.readFile('src/runtime/bootstrap.lua','utf8'),wasm=await fs.readFile('public/assets/lua-5.3.6.wasm');
const base=projectSchema.parse({...full,hosts:[{id:'root',name:'Root',script:'Root.lua',active:true,children:[]}]});
const boot=(code:string,project:Project=base)=>MiliastraRuntime.create({project,scripts:{'Root.lua':code}},bootstrap,wasm);
const noErrors=(r:MiliastraRuntime)=>assert.equal(r.snapshot().errors,0,JSON.stringify(r.snapshot().logs));

test('script lifecycle follows a reparented host through previously script-free containers and ignores identical activation',async()=>{
  const project=projectSchema.parse({...base,hosts:[{...base.hosts[0],children:[{id:'child',name:'Child',script:'Child.lua',active:true,children:[]}]}]});
  const r=await MiliastraRuntime.create({project,scripts:{'Root.lua':`local gate,child
function OnStart()gate=game.InstantiateClientUIControl(Prefab_Container,script.object);child=script.object:GetChild("Child")end
function MoveIn()child.parent=gate end
function Activate()gate:SetActive(true);gate:SetActive(true)end
function MoveOut()child.parent=script.object;gate:SetActive(false);gate:SetActive(true)end`,
    'Child.lua':`local enabled,disabled,ticks=0,0,0
function OnStart()script:EnableUpdate(true)end
function OnEnable()enabled=enabled+1 end
function OnDisable()disabled=disabled+1 end
function OnUpdate()ticks=ticks+1 end
function State()return {enabled,disabled,ticks}end`}},bootstrap,wasm);
  try{r.step();assert.deepEqual(r.invoke('Child','State'),[1,0,1]);r.invoke('Root','MoveIn');r.step();assert.deepEqual(r.invoke('Child','State'),[1,1,1]);r.invoke('Root','Activate');r.step();assert.deepEqual(r.invoke('Child','State'),[2,1,2]);r.invoke('Root','MoveOut');r.step();assert.deepEqual(r.invoke('Child','State'),[2,1,3]);noErrors(r);}finally{r.close();}
});

test('typed controls, inactive template roots, configured child properties and reference unwrapping',async()=>{
  const project=projectSchema.parse({...base,hosts:[{...base.hosts[0],children:[{id:'ref',name:'Ref',kind:'reference',active:true,properties:{referencedPrefabIndex:123},children:[{id:'image',name:'Image',kind:'image',active:true,properties:{imageId:100003,sizeDeltaX:90,sizeDeltaY:70},children:[]}]}]}],templates:base.templates.map(t=>t.name==='Prefab_Image'?{...t,properties:{imageColor:[10,20,30,40]},children:[{name:'Label',kind:'text',properties:{text:'模板子树',fontSize:17}}]}:t)});
  const r=await boot(`function OnStart()
 local c=game.InstantiateClientUIControl(Prefab_Image,script.object)
 assert(not c.active and not c.activeInHierarchy and c.imageColor[1]==10)
 c.imageColor[1]=99;local other=game.InstantiateClientUIControl(Prefab_Image,script.object);assert(other.imageColor[1]==10,"template instances must not share mutable color data")
 assert(c:GetChild("Label").text=="模板子树" and c:GetChild("Label").fontSize==17)
 assert(c.AddCursorEventListener==nil)
end
function Check()
 local ref=script.object:GetChild("Ref");assert(typeof(ref)=="ClientUIReferenceControl" and ref.referencedPrefabIndex==123)
 assert(ref.SetImage==nil and ref.text==nil and ref.AddCursorEventListener==nil)
 local image=ref:GetChild("Image");assert(typeof(image)=="ClientUIImageControl" and image.imageId==100003)
 image:SetImage(Enum.ImageSource.StaticReference,100002);assert(image.imageId==100002)
 assert(game.FindClientUIRoot("Root")==script.object and game.GetClientUIControl(image.id)==image and #game.GetClientUIRoots()==1)
end
function ReadOnly()assert(not pcall(function()script.object.active=false end));assert(not pcall(function()return Enum.UnknownGroup.Value end))end`,project);
  try{r.invoke('Root','Check');noErrors(r);r.invoke('Root','ReadOnly');assert(r.snapshot().logs.some(l=>l.kind==='unsupported'&&l.message.includes('Read-only')));assert(r.snapshot().logs.some(l=>l.kind==='unsupported'&&l.message==='Enum.UnknownGroup'));}finally{r.close();}
  assert.equal(projectSchema.safeParse({...base,templates:base.templates.map(t=>t.name==='Prefab_Image'?{...t,kind:'text'}:t)}).success,false);
  assert.equal(projectSchema.safeParse({...base,templates:[base.templates[0],{...base.templates[0],name:'Other',aliases:[]}]}).success,false);
});

test('pooled controls retain state, destruction callbacks cannot recursively destroy and destroyed scripts stop',async()=>{
  const project={...base,hosts:[{...base.hosts[0],children:[{id:'child',name:'Child',active:true,script:'Child.lua',children:[]}]}]};
  const r=await MiliastraRuntime.create({project,scripts:{'Root.lua':`function Toggle()local c=script.object:GetChild("Child");c:SetActive(false);c:SetActive(true)end
function Remove()game.DestroyClientUIControl(script.object:GetChild("Child"))end`,
  'Child.lua':`local count=0;local starts=0
function OnStart()starts=starts+1;script:EnableUpdate(true)end
function OnUpdate()count=count+1 end
function State()return {count,starts}end
function OnDestroy()game.DestroyClientUIControl(script.object.parent);print("destroy-once")end`}},bootstrap,wasm);
  try{r.step(3);r.invoke('Root','Toggle');r.step(2);assert.deepEqual(r.invoke('Child','State'),[5,1]);r.invoke('Root','Remove');r.step(2);noErrors(r);assert.equal(r.snapshot().nodes.length,1);assert.equal(r.snapshot().logs.filter(l=>l.message==='destroy-once').length,1);assert(r.snapshot().logs.some(l=>l.kind==='warning'));}finally{r.close();}
});

test('tween kill semantics and finite/looping audio mocks use simulated time',async()=>{
  const r=await boot(`local image,tween,done= nil,nil,0;local one,loop
function OnStart()
 image=game.InstantiateClientUIControl(Prefab_Image,script.object);image:SetActive(true)
 tween=game.Tween(image,{anchoredPositionX=100},1):SetOnComplete(function()done=done+1 end):Play()
 one=game.PlayAudio2D(7);loop=game.PlayAudio2D(8)
end
function Kill(value)tween:Kill(value)end
function State()return {image.anchoredPositionX,done,game.IsAudioAlive(one),game.IsAudioAlive(loop)}end
function Stop()game.StopAudio(loop)end
function DestroyTween()tween=game.Tween(image,{anchoredPositionX=200},1):SetOnComplete(function()done=done+1 end):Play();game.DestroyClientUIControl(image)end`,{...base,mocks:{'audio.duration.7':.5,'audio.loop.8':true}});
  try{r.step(15);const before=r.invoke('Root','State');assert.equal(before[1],0);r.invoke('Root','Kill',[true]);r.invoke('Root','Kill',[true]);r.step(40);assert.deepEqual(r.invoke('Root','State'),[100,1,false,true]);r.invoke('Root','Stop');assert.equal(r.invoke('Root','State')[3],false);r.invoke('Root','DestroyTween');r.step(61);assert.equal(r.invoke('Root','State')[1],1);noErrors(r);}finally{r.close();}
});

test('instruction budget stops a Lua loop with source diagnostic; a fresh VM remains usable',async()=>{
  const started=performance.now();const r=await boot('function OnStart() while true do end end');
  try{assert(r.snapshot().errors>0);assert(r.snapshot().logs.some(l=>l.message.includes('instruction budget exceeded')&&l.message.includes('Root.lua')));assert(performance.now()-started<6000);}finally{r.close();}
  const next=await boot('function OnStart()assert(io==nil and os==nil and require==nil and package==nil and debug==nil and load==nil)end');try{noErrors(next);}finally{next.close();}
});
