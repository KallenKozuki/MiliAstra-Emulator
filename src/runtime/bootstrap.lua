-- Emulator-owned compatibility model. Game chunks receive only the allowlisted environment.
local debugInfo, traceback, sethook = debug.getinfo, debug.traceback, debug.sethook
local nativeLoad, nativePcall = load, pcall
-- IDs never recycle. Only live nodes are indexed; a retained, destroyed handle
-- can still report its ID and alive=false without pinning other controls.
local nodes, handles, envs, hostScripts = {}, {}, {}, {}
local data = setmetatable({}, {__mode='k'})
local retiredScripts = false
local logs, signals, tweens, audio = {}, {}, {}, {}
local logSerial,lastExportedLog=0,0
local dirtyNodes,watchedColors,playingEffects,containers,removedNodes={},{},{},{},{}
local frame, clock, serial, errors, initialized = 0, 0, 0, 0, false
local canvasW, canvasH = 1600, 900
local primitiveBottomAlpha=1
local availableImages={}
for _,id in ipairs(EMU_IMAGE_IDS or {}) do availableImages[id]=true end
EMU_IMAGE_IDS=nil
local templates, mocks, names = {}, {}, {}
local budget = 0
local initializing, lifecycleRunning, lifecyclePending = false, false, false
local lifecyclePhase, destroying = nil, false
local function hook()
    budget = budget - 10000
    if budget <= 0 then error('Lua instruction budget exceeded', 0) end
end
local function resetBudget() budget = 30000000; sethook(hook, '', 10000) end
local function location()
    for i = 3, 15 do
        local info = debugInfo(i, 'Sl')
        if not info then break end
        if info.source:sub(1,1) == '@' then return info.source:sub(2), info.currentline end
    end
    return '', 0
end
local function log(kind, message)
    local source,line = location()
    logs[#logs+1] = {kind=kind,message=tostring(message),source=source,line=line,frame=frame}
    logSerial=logSerial+1
    if kind == 'error' or kind == 'unsupported' then errors = errors+1 end
    if #logs > 500 then table.remove(logs,1) end
end
local function unsupported(name)
    log('unsupported',name)
    error('Unsupported API: '..name,2)
end
local function call(fn,...)
    if type(fn)~='function' then return end
    local args=table.pack(...)
    local ok,value=xpcall(function() return fn(table.unpack(args,1,args.n)) end,traceback)
    if not ok then log('error',value) end
    return value
end
local function lifecycleCall(phase,fn)
    local previous=lifecyclePhase;lifecyclePhase=phase;call(fn);lifecyclePhase=previous
end
local function active(n)
    if not n then return true end
    local d=data[n]
    return d.alive and d.active and active(d.parent)
end
local function visible(n)
    if not n then return true end
    return data[n].visible and visible(data[n].parent)
end
local function lifecycle()
    if not initialized then return end
    if lifecycleRunning then lifecyclePending=true;return end
    lifecycleRunning=true
    repeat
        lifecyclePending=false
        for _,h in ipairs(handles) do
            local on=h.alive and active(h.object)
            if on and not h.started then h.started=true;lifecycleCall('OnStart',envs[h].OnStart);on=h.alive and active(h.object) end
            if on~=h.enabled then h.enabled=on;local phase=on and 'OnEnable' or 'OnDisable';lifecycleCall(phase,envs[h][phase]) end
        end
    until not lifecyclePending
    lifecycleRunning=false
end
local methods={}
local colorFields={imageColor=true,fontColor=true,bgColor=true,outlineColor=true}
local function mark(d)if d.alive then dirtyNodes[d.id]=true end end
local function markTree(n)mark(data[n]);for _,child in ipairs(data[n].children)do markTree(child)end end
local function equalColors(a,b)return type(a)=='table'and type(b)=='table'and #a==#b and a[1]==b[1]and a[2]==b[2]and a[3]==b[3]and a[4]==b[4]end
local function detach(n)
    local p=data[n].parent
    if p then mark(data[p]);for i,c in ipairs(data[p].children) do if c==n then table.remove(data[p].children,i);break end end end
end
local function setParent(n,p)
    if not data[n].alive or data[n].destroying then return end
    if p and (not data[p].alive or data[p].destroying) then return end
    local candidate=p
    while candidate do if candidate==n then error('Parent cycle',2) end;candidate=data[candidate].parent end
    detach(n);data[n].parent=p;markTree(n);if p then table.insert(data[p].children,n);mark(data[p]) end;lifecycle()
end
local known={alive=true,id=true,prefabIndex=true,active=true,activeInHierarchy=true,visible=true,name=true,parent=true,
    anchoredPositionX=true,anchoredPositionY=true,sizeDeltaX=true,sizeDeltaY=true,anchorMinX=true,anchorMinY=true,anchorMaxX=true,anchorMaxY=true,
    pivotX=true,pivotY=true,localScaleX=true,localScaleY=true,localScaleZ=true,localRotationX=true,localRotationY=true,localRotationZ=true,
    canControllerFocus=true,raycastTarget=true,interactable=true,disableCursorEventPassthrough=true,disableKeyEventPassthrough=true,showCursor=true,
    text=true,fontSize=true,fontColor=true,bgColor=true,enableOutline=true,outlineColor=true,adaptiveFontSize=true,minimumFontSize=true,
    horizontalAlignment=true,verticalAlignment=true,imageId=true,imageColor=true,imageType=true,imageSource=true,fillAmount=true,
    enableMask=true,reverseMaskArea=true,fillType=true,fillHorizontalType=true,fillVerticalType=true,referencedPrefabIndex=true}
local fieldKinds={text='text',fontSize='text',fontColor='text',bgColor='text',enableOutline='text',outlineColor='text',adaptiveFontSize='text',minimumFontSize='text',horizontalAlignment='text',verticalAlignment='text',imageId='image',imageColor='image',imageType='image',imageSource='image',fillAmount='image',preserveAspect='image',referencedPrefabIndex='reference'}
local readonly={alive=true,id=true,prefabIndex=true,active=true,activeInHierarchy=true,visible=true,imageId=true,imageSource=true,referencedPrefabIndex=true}
for _,key in ipairs({'enableMask','reverseMaskArea','fillType','fillHorizontalType','fillVerticalType'})do fieldKinds[key]='image' end
local function methodAllowed(kind,key)
    if key=='SetImage' then return kind=='image' end
    if key=='PlayAnimation' or key=='StopAnimation' then return kind=='effect' end
    if key:find('CursorEventListener')then return kind=='button' or kind=='cursor' end
    if key:find('KeyEventListener')then return kind=='container' end
    return true
end
local controlMeta={
    __index=function(n,k)
        local d=data[n];local kind=d.kind
        if k=='activeInHierarchy' then return active(n) end
        if fieldKinds[k] and fieldKinds[k]~=kind then return nil end
        if methods[k] then return methodAllowed(kind,k) and methods[k] or nil end
        if known[k] then if d.alive and colorFields[k]then d.colorWatch[k]=true;watchedColors[d.id]=d end;return d[k] end
        return unsupported('Control.'..tostring(k))
    end,
    __newindex=function(n,k,v)
        local d=data[n];local kind=d.kind
        if k=='parent' then return setParent(n,v) end
        if readonly[k] then return unsupported('Read-only Control.'..tostring(k)..' =') end
        if fieldKinds[k] and fieldKinds[k]~=kind then return unsupported(kind..'.'..tostring(k)..' =') end
        if not known[k] then return unsupported('Control.'..tostring(k)..' =') end
        if k=='fillType' and v~='Unused' and v~='Horizontal' and v~='Vertical' then return unsupported('Image fillType '..tostring(v))end
        if k=='imageType' and v~='Basic' then log('approximate','imageType '..tostring(v)..' rendered as Basic (no nine-slice borders)')end
        if d.alive and colorFields[k]then d.colorWatch[k]=true;watchedColors[d.id]=d end
        if d[k]~=v then local changed=not(colorFields[k]and equalColors(d[k],v));d[k]=v;if changed then mark(d)end end
    end,
    __metatable='ClientUIControl',
}
local function makeNode(name,kind,parent,template)
    if parent and (not data[parent].alive or data[parent].destroying) then return nil end
    serial=serial+1
    local source,line=location()
    local n={}
    local d={colorWatch={},id=serial,name=name,kind=kind,parent=nil,children={},alive=true,active=not(template and template.handle),visible=true,prefabIndex=template and template.handle or 0,
        anchoredPositionX=0,anchoredPositionY=0,sizeDeltaX=170,sizeDeltaY=170,anchorMinX=.5,anchorMinY=.5,anchorMaxX=.5,anchorMaxY=.5,pivotX=.5,pivotY=.5,
        localScaleX=1,localScaleY=1,localScaleZ=1,localRotationX=0,localRotationY=0,localRotationZ=0,
        text='',fontSize=24,fontColor={255,255,255,255},bgColor={0,0,0,0},imageColor={255,255,255,255},outlineColor={0,0,0,255},
        horizontalAlignment='Middle',verticalAlignment='Middle',imageId=template and template.imageId or 100001,imageType='Basic',imageSource='StaticReference',
        raycastTarget=kind=='cursor' or kind=='button',interactable=true,disableCursorEventPassthrough=false,disableKeyEventPassthrough=false,
        cursorEvents={},keyEvents={},source=source,line=line,enableMask=false,reverseMaskArea=false,fillType='Unused',fillHorizontalType='Left',fillVerticalType='Bottom',fillAmount=1,showCursor=false,
        enableOutline=false,adaptiveFontSize=false,minimumFontSize=10}
    data[n]=d;nodes[d.id]=n;dirtyNodes[d.id]=true
    if kind=='container' then containers[d.id]=n end
    setmetatable(n,controlMeta)
    if parent then setParent(n,parent) end
    if template then
        d.sizeDeltaX=template.size and template.size[1] or 170;d.sizeDeltaY=template.size and template.size[2] or 170
        for key,value in pairs(template.properties or {})do d[key]=type(value)=='table' and {table.unpack(value)} or value end
        for _,child in ipairs(template.children or {}) do makeNode(child.name,child.kind,n,child) end
    end
    return n
end
function methods:GetChildren() local c={};for i,n in ipairs(data[self].children)do c[i]=n end;return c end
function methods:GetChild(name)for _,n in ipairs(data[self].children)do if n.name==name then return n end end end
function methods:FindChild(path)local n=self;for part in path:gmatch('[^/]+')do n=n and n:GetChild(part)end;return n end
function methods:GetScriptByPath(path)if initializing then return nil end;for _,h in ipairs(hostScripts[self] or {})do if h.path==path or h.file==path then return h end end end
function methods:GetScripts()if initializing then return {} end;return hostScripts[self] or {} end
function methods:SetActive(value)local d=data[self];value=value==true;if d.active~=value then d.active=value;markTree(self)end;lifecycle()end
function methods:SetVisible(value)local d=data[self];value=value==true;if d.visible~=value then d.visible=value;mark(d)end end
function methods:GetSiblingIndex()local p=data[self].parent;if p then for i,n in ipairs(data[p].children)do if n==self then return i-1 end end end;return 0 end
function methods:SetSiblingIndex(index)
    if lifecyclePhase or destroying then log('warning','控件创建/销毁/激活流程中不能调整同级排序');return false end
    local d=data[self];if not d.parent then return false end
    local children=data[d.parent].children
    if type(index)~='number' or index<0 or index>=#children or index%1~=0 then return false end
    detach(self);table.insert(children,index+1,self);return true
end
function methods:SetAsLastSibling()local p=data[self].parent;return p and self:SetSiblingIndex(#data[p].children-1) or false end
function methods:SetAsFirstSibling()return self:SetSiblingIndex(0)end
for name,fields in pairs({AnchoredPosition={'anchoredPositionX','anchoredPositionY'},SizeDelta={'sizeDeltaX','sizeDeltaY'},AnchorMin={'anchorMinX','anchorMinY'},AnchorMax={'anchorMaxX','anchorMaxY'},Pivot={'pivotX','pivotY'},LocalScale={'localScaleX','localScaleY','localScaleZ'},LocalRotation={'localRotationX','localRotationY','localRotationZ'}})do
    methods['Set'..name]=function(self,...)local args={...};for i,k in ipairs(fields)do if type(args[i])~='number' then error(name..' expects numbers',2)end;if data[self][k]~=args[i]then data[self][k]=args[i];mark(data[self])end end end
    methods['Get'..name]=function(self)local values={};for i,k in ipairs(fields)do values[i]=data[self][k]end;return table.unpack(values)end
end
function methods:SetImage(source,id)local d=data[self];if d.imageSource~=source or d.imageId~=id then d.imageSource=source;d.imageId=id;mark(d)end;if not availableImages[id] then log('asset','Missing image '..tostring(id))end end
local function addEvent(self,bucket,event,cb)mark(data[self]);local entries=data[self][bucket];entries[event]=entries[event] or {};table.insert(entries[event],cb)end
local function removeEvent(self,bucket,event,cb)mark(data[self]);local entries=data[self][bucket][event]or{};for i=#entries,1,-1 do if entries[i]==cb then table.remove(entries,i)end end end
function methods:AddCursorEventListener(event,cb)addEvent(self,'cursorEvents',event,cb)end
function methods:RemoveCursorEventListener(event,cb)removeEvent(self,'cursorEvents',event,cb)end
function methods:RemoveCursorEventListeners(event)data[self].cursorEvents[event]=nil;mark(data[self])end
function methods:RemoveAllCursorEventListeners()data[self].cursorEvents={};mark(data[self])end
function methods:AddKeyEventListener(event,cb)addEvent(self,'keyEvents',event,cb)end
function methods:RemoveKeyEventListener(event,cb)removeEvent(self,'keyEvents',event,cb)end
function methods:RemoveAllKeyEventListeners()data[self].keyEvents={}end
function methods:PlayAnimation()if not data[self].alive then return end;data[self].animationStarted=clock;playingEffects[data[self].id]=self;mark(data[self]);log('mock','Animation '..self.name..' (placeholder, simulated duration)')end
function methods:StopAnimation()data[self].animationStarted=nil;playingEffects[data[self].id]=nil;mark(data[self])end
local enum={}
for group,items in pairs({CursorEventType={'CursorClick','CursorDown','CursorUp','CursorDrag','CursorEndDrag','CursorEnter','CursorExit'},TextHorizontalAlignment={'Left','Middle','Right'},TextVerticalAlignment={'Top','Middle','Bottom'},CustomVariableEntityType={'Level'},ImageSource={'StaticReference'},ImageType={'Basic','Stretch'},EaseType={'Linear','InQuad','OutQuad','OutBack'},ImageFillType={'Unused','Horizontal','Vertical','Radial90','Radial180','Radial360'},ImageFillHorizontalType={'Left','Right'},ImageFillVerticalType={'Bottom','Top'}})do
    local values={};for _,k in ipairs(items)do values[k]=k end;enum[group]=setmetatable(values,{__index=function(_,k)return unsupported('Enum.'..group..'.'..k)end})
end
enum.KeyEventType={}
for _,suffix in ipairs({'Down','Up'})do
    for i=1,43 do local key='KeyboardCraftspersonKey'..i..suffix;enum.KeyEventType[key]=key end
    for i=1,14 do local key='ControllerCraftspersonKey'..i..suffix;enum.KeyEventType[key]=key end
    for _,name in ipairs({'MoveForward','MoveBackward','MoveLeft','MoveRight','SwitchToWalkOrRun','Sprint','Jump','Drop','OpenShortcutWheel','Interact','NormalAttack','CharacterSkill1','CharacterSkill2','CharacterSkill3','CharacterSkill4'})do local key='Keyboard'..name..'Key'..suffix;enum.KeyEventType[key]=key end
    for _,name in ipairs({'Sprint','Jump','Interact','NormalAttack','CharacterSkill1','CharacterSkill2','CharacterSkill3','CharacterSkill4','MenuConfirm','MenuBack'})do local key='Controller'..name..'Key'..suffix;enum.KeyEventType[key]=key end
end
setmetatable(enum.KeyEventType,{__index=function(_,k)return unsupported('Enum.KeyEventType.'..tostring(k))end})
setmetatable(enum,{__index=function(_,k)return unsupported('Enum.'..tostring(k))end})
setmetatable(enum,{__index=function(_,k)return unsupported('Enum.'..k)end})
local Color=setmetatable({},{__call=function(_,r,g,b,a)return {r,g,b,a or 255}end})
Color.FromRGBA=function(r,g,b,a)return Color(r,g,b,a)end
Color.ToRGBA=function(c)return table.unpack(c)end
local game={}
function game.GetUICanvasSize()return canvasW,canvasH end
-- Root order determines key dispatch. Materialize sorted IDs only for callers
-- that require creation order, including full exports and incremental packets.
local function orderedNodes(index,rootsOnly)
    local ids={}
    for id in pairs(index) do
        if not rootsOnly or not data[nodes[id]].parent then ids[#ids+1]=id end
    end
    table.sort(ids)
    for i,id in ipairs(ids) do ids[i]=nodes[id] end
    return ids
end
function game.GetClientUIRoots()return orderedNodes(nodes,true)end
function game.FindClientUIRoot(name)for _,n in ipairs(game.GetClientUIRoots())do if n.name==name then return n end end end
function game.GetClientUIControl(id)local n=nodes[id];return n and data[n].alive and n or nil end
function game.InstantiateClientUIControl(id,parent)
    local t=templates[id];if not t then log('unsupported','Missing template '..tostring(id));return nil end
    return makeNode(t.name,t.kind,parent,t)
end
function game.DestroyClientUIControl(n)
    if lifecyclePhase=='OnInit' or lifecyclePhase=='OnStart' or destroying then log('warning','控件创建/销毁流程中不能销毁控件');return end
    if not data[n] or not data[n].alive then return end
    destroying=true
    local function destroy(node)
        local d=data[node]
        d.destroying=true
        for _,child in ipairs(node:GetChildren()) do destroy(child) end
        d.active=false
        lifecycle()
        if hostScripts[node] then
            for _,h in ipairs(hostScripts[node]) do
                lifecycleCall('OnDestroy',envs[h].OnDestroy)
                h.alive,h.enabled,envs[h]=false,false,nil
            end
            hostScripts[node]=nil
            retiredScripts=true
        end
        local id=d.id
        d.alive=false
        removedNodes[#removedNodes+1]=id
        nodes[id],containers[id],dirtyNodes[id],watchedColors[id],playingEffects[id]=nil,nil,nil,nil,nil
        d.cursorEvents,d.keyEvents={},{}
        d.children={}
        if node~=n then d.parent=nil end
    end
    destroy(n)
    detach(n)
    data[n].parent=nil
    destroying=false
end
function game.GetGlobalCustomVariableValue(_,name)return mocks[name]end
function game.ServerSignal(name)
    local args={};local s={}
    for _,kind in ipairs({'Int','Float','Bool','String'})do s['Add'..kind]=function(_,value)args[#args+1]=value end end
    function s:SendSignal()signals[#signals+1]={name=name,args=args,frame=frame};log('signal',name)end
    return s
end
function game.PlayAudio2D(id)
    local key=#audio+1;local duration=mocks['audio.duration.'..tostring(id)] or 1
    audio[key]={id=id,start=clock,alive=true,duration=math.max(0,tonumber(duration)or 1),loop=mocks['audio.loop.'..tostring(id)]==true}
    log('mock','Audio '..tostring(id)..' (duration='..duration..', no sound)');return key
end
function game.IsAudioAlive(key)local a=audio[key];return a and a.alive and (a.loop or clock-a.start<a.duration) or false end
function game.StopAudio(key)if audio[key]then audio[key].alive=false end end
function game.Tween(target,values,duration)
    local t={target=target,values=values,duration=math.max(duration,0.00001),ease='Linear'}
    function t:SetEase(e)self.ease=e;return self end
    function t:SetOnComplete(fn)self.complete=fn;return self end
    function t:Play()if self.playing or self.finished then return self end;self.playing=true;self.start=clock;self.from={};for k in pairs(self.values)do self.from[k]=self.target[k]end;tweens[#tweens+1]=self;return self end
    function t:Kill(complete)
        if self.finished or self.killed then return end;self.killed=true;self.finished=true
        if complete and self.target.alive then for k,v in pairs(self.values)do self.target[k]=v end;call(self.complete)end
    end
    return t
end
setmetatable(game,{__index=function(_,k)return unsupported('game.'..k)end})
local function libraryCopy(t)local r={};for k,v in pairs(t)do r[k]=v end;return r end
local safe={assert=assert,error=error,ipairs=ipairs,next=next,pairs=pairs,pcall=pcall,xpcall=xpcall,select=select,tonumber=tonumber,tostring=tostring,type=type,
    getmetatable=getmetatable,setmetatable=setmetatable,rawequal=rawequal,rawget=rawget,rawset=rawset,rawlen=rawlen,_VERSION=_VERSION}
local function attach(host,file,source)
    local name=file:match('([^/]+)%.lua$')or file
    local h={object=host,path=name,file=file,alive=true,update=false,enabled=false,started=false}
    function h:EnableUpdate(value)self.update=value end
    function h:Invoke(method,...)local env=envs[self];if self.alive and env and type(env[method])=='function' then call(env[method],...)else log('invoke','Missing '..self.path..'.'..tostring(method))end end
    local env=libraryCopy(safe);env.game=game;env.Enum=enum;env.Color=Color;env.script=h;env._G=env
    env.math=libraryCopy(math);env.string=libraryCopy(string);env.table=libraryCopy(table);env.utf8=libraryCopy(utf8)
    env.math.isnan=function(n)return n~=n end;env.math.isinf=function(n)return n==math.huge or n==-math.huge end
    env.typeof=function(value)if data[value]then return ({container='ClientUIContainerControl',image='ClientUIImageControl',text='ClientUITextBoxControl',cursor='ClientUICursorEventAreaControl',button='ClientUIPresetButtonControl',effect='ClientUIAnimationControl',reference='ClientUIReferenceControl'})[data[value].kind]end;return type(value)end
    env.printerr=function(...)local values={};for i=1,select('#',...)do values[i]=tostring(select(i,...))end;log('error',table.concat(values,'\t'))end
    env.print=function(...)local values={};for i=1,select('#',...)do values[i]=tostring(select(i,...))end;log('print',table.concat(values,'\t'))end
    for symbol,id in pairs(names)do if not symbol:find('%.')then env[symbol]=id end end
    envs[h]=env;handles[#handles+1]=h;hostScripts[host]=hostScripts[host]or{};table.insert(hostScripts[host],h)
    local fn,err=nativeLoad(source,'@'..file,'t',env);if not fn then log('error',err)else call(fn)end
end
function EMU_BOOT(spec,sources)
    resetBudget();canvasW=spec.canvas.width;canvasH=spec.canvas.height;mocks=spec.mocks;math.randomseed(spec.seed)
    primitiveBottomAlpha=spec.primitiveCalibration and spec.primitiveCalibration.bottomAlpha or 1
    for _,t in ipairs(spec.templates)do templates[t.handle]=t;for _,id in ipairs(t.realIds)do templates[id]=t end;names[t.name]=t.handle;for _,alias in ipairs(t.aliases)do names[alias]=t.handle end end
    local pending={}
    local function build(def,parent)
        local n=makeNode(def.name,def.kind or 'container',parent);local d=data[n];d.active=def.active;d.sizeDeltaX=canvasW;d.sizeDeltaY=canvasH;d.showCursor=not parent and d.kind=='container'
        for key,value in pairs(def.properties or {})do d[key]=value end
        -- Root anchoredPosition is relative to its canvas anchor, not a canvas-space point.
        if def.script then pending[#pending+1]={n,def.script}end
        for _,child in ipairs(def.children)do build(child,n)end
        if d.kind=='reference' and #d.children==0 then log('unsupported','Reference '..d.name..' has no configured child') end
    end
    for _,root in ipairs(spec.hosts)do build(root)end
    for _,item in ipairs(pending)do
        if data[item[1]].alive then attach(item[1],item[2],assert(sources[item[2]],'Missing script '..item[2]))end
    end
    initializing=true
    for _,h in ipairs(handles)do if h.alive then lifecycleCall('OnInit',envs[h].OnInit)end end
    initializing=false
    initialized=true;lifecycle();sethook()
end
local function ease(x,kind)
    if kind=='InQuad'then return x*x elseif kind=='OutQuad'then return 1-(1-x)^2 elseif kind=='OutBack'then local c=1.70158;return 1+(c+1)*(x-1)^3+c*(x-1)^2 end;return x
end
function EMU_STEP(count,dt)
    resetBudget()
    for _=1,count do
        frame=frame+1;clock=clock+dt
        for i=#tweens,1,-1 do
            local t=tweens[i];local x=math.min(1,(clock-t.start)/t.duration);local a=ease(x,t.ease)
            if not t.killed and t.target.alive then for k,v in pairs(t.values)do local f=t.from[k];if type(v)=='table'then local c={};for j=1,#v do c[j]=f[j]+(v[j]-f[j])*a end;t.target[k]=c else t.target[k]=f+(v-f)*a end end end
            if x==1 or t.killed or not t.target.alive then table.remove(tweens,i);t.finished=true;if not t.killed and t.target.alive then call(t.complete)end end
        end
        for _,h in ipairs(handles)do if h.alive and h.update and active(h.object)then call(envs[h].OnUpdate,dt)end end
    end
    sethook()
end
function EMU_INPUT(input)
    resetBudget()
    local event={dragging=input.dragging or false,touchId=input.touchId or 0}
    function event:GetUIPos()return input.x or 0,input.y or 0 end
    function event:GetPressUIPos()return input.pressX or input.x or 0,input.pressY or input.y or 0 end
    function event:GetUIPosDelta()return input.dx or 0,input.dy or 0 end
    if input.key then
        local ordered={};local function visit(n)ordered[#ordered+1]=n;for _,child in ipairs(data[n].children)do visit(child)end end
        for _,n in ipairs(game.GetClientUIRoots()) do visit(n) end
        for i=#ordered,1,-1 do local n=ordered[i];if active(n) and data[n].kind=='container' then local callbacks={table.unpack(data[n].keyEvents[input.key]or{})};for _,cb in ipairs(callbacks)do call(cb,event)end;if data[n].disableKeyEventPassthrough then break end end end
    else
        local cursorEnabled=false;for _,item in pairs(containers)do if data[item].showCursor and active(item)then cursorEnabled=true;break end end
        local n=nodes[input.target or 0]
        if cursorEnabled and n and active(n)and visible(n) and data[n].interactable then
            local callbacks={table.unpack(data[n].cursorEvents[input.type]or{})}
            for _,cb in ipairs(callbacks)do call(cb,event)end
        end
    end
    sethook()
end
function EMU_INVOKE(path,method,args)
    resetBudget();for _,h in ipairs(handles)do if h.alive and h.path==path then local value=call(envs[h][method],table.unpack(args or {}));sethook();return value end end;sethook()
end
local previousSnapshotNodes={}
local function sameColor(a,b)return a[1]==b[1]and a[2]==b[2]and a[3]==b[3]and a[4]==b[4]end
local function colorsChanged(d,prior)
    -- Defaults belong exclusively to the model. Only arrays handed to or from
    -- game code need in-place mutation checks; ordinary setters mark dirty nodes directly.
    local w=d.colorWatch
    return (w.imageColor and not sameColor(d.imageColor,prior.imageColor))
        or (w.fontColor and not sameColor(d.fontColor,prior.fontColor))
        or (w.bgColor and not sameColor(d.bgColor,prior.bgColor))
        or (w.outlineColor and not sameColor(d.outlineColor,prior.outlineColor))
end
local function snapshotPatch(node,old)
    if not old then
        for key,value in pairs(node)do if type(value)=='table'then node[key]={table.unpack(value)}end end
        previousSnapshotNodes[node.id]=node
        return node
    end
    local patch={}
    for key,value in pairs(node)do
        local equal=value==old[key]
        if type(value)=='table' and type(old[key])=='table'then
            equal=#value==#old[key]
            if equal then for i=1,#value do if value[i]~=old[key][i]then equal=false;break end end end
        end
        if not equal then local copied=type(value)=='table' and {table.unpack(value)} or value;patch[key]=copied;old[key]=copied end
    end
    for key in pairs(old)do if node[key]==nil then patch.unset=patch.unset or {};patch.unset[#patch.unset+1]=key;old[key]=nil end end
    if not next(patch) then return nil end
    patch.id=node.id
    return patch
end
function EMU_SNAPSHOT(incremental)
    local result={frame=frame,time=clock,width=canvasW,height=canvasH,primitiveBottomAlpha=primitiveBottomAlpha,nodes={},logs=logs,signals=signals,errors=errors,keyListeners={}}
    local keys={}
    local activeCache={}
    local function snapshotActive(n)
        if not n then return true end
        if activeCache[n]~=nil then return activeCache[n] end
        local d=data[n];local on=d.alive and d.active and snapshotActive(d.parent);activeCache[n]=on;return on
    end
    -- A callback may destroy its own script during OnUpdate. Compact only
    -- outside the dispatch loops so the next script still receives that frame.
    if retiredScripts then
        local live={}
        for _,h in ipairs(handles) do if h.alive then live[#live+1]=h end end
        handles,retiredScripts=live,false
    end
    if incremental then
        for id,d in pairs(watchedColors)do if not dirtyNodes[id]and previousSnapshotNodes[id]and colorsChanged(d,previousSnapshotNodes[id])then dirtyNodes[id]=true end end
        for id,n in pairs(playingEffects)do local d=data[n];if clock-d.animationStarted>=(tonumber(mocks['animation.duration.'..tostring(d.prefabIndex)])or 1)then dirtyNodes[id]=true;playingEffects[id]=nil end end
    end
    for _,n in pairs(containers) do
        local d=data[n]
        if next(d.keyEvents) and snapshotActive(n) then
            for key,callbacks in pairs(d.keyEvents) do if #callbacks>0 then keys[key]=true end end
        end
    end
    for _,n in ipairs(orderedNodes(incremental and dirtyNodes or nodes)) do
        local d=data[n]
        local on=snapshotActive(n)
        local animation=d.animationStarted~=nil and clock-d.animationStarted<(tonumber(mocks['animation.duration.'..tostring(d.prefabIndex)])or 1)
        local children={};for _,c in ipairs(d.children)do children[#children+1]=data[c].id end
        local events={};for e,list in pairs(d.cursorEvents)do if #list>0 then events[#events+1]=e end end;table.sort(events)
        local node={id=d.id,name=d.name,kind=d.kind,parent=d.parent and data[d.parent].id or false,children=children,alive=d.alive,active=on,visible=d.visible,
            x=d.anchoredPositionX,y=d.anchoredPositionY,width=d.sizeDeltaX,height=d.sizeDeltaY,anchorMinX=d.anchorMinX,anchorMinY=d.anchorMinY,anchorMaxX=d.anchorMaxX,anchorMaxY=d.anchorMaxY,pivotX=d.pivotX,pivotY=d.pivotY,
            scaleX=d.localScaleX,scaleY=d.localScaleY,rotation=d.localRotationZ,imageId=d.imageId,imageColor=d.imageColor,fontColor=d.fontColor,bgColor=d.bgColor,text=d.text,fontSize=d.fontSize,
            horizontalAlignment=d.horizontalAlignment,verticalAlignment=d.verticalAlignment,raycastTarget=d.raycastTarget,interactable=d.interactable,blockCursor=d.disableCursorEventPassthrough,showCursor=d.showCursor,events=events,source=d.source,line=d.line,
            enableMask=d.enableMask,reverseMaskArea=d.reverseMaskArea,fillType=d.fillType,fillHorizontalType=d.fillHorizontalType,fillVerticalType=d.fillVerticalType,fillAmount=d.fillAmount,
            enableOutline=d.enableOutline,outlineColor=d.outlineColor,adaptiveFontSize=d.adaptiveFontSize,minimumFontSize=d.minimumFontSize,
            animationPlaying=animation}
        if incremental then node=snapshotPatch(node,previousSnapshotNodes[d.id]) end
        if node then result.nodes[#result.nodes+1]=node end
    end
    for key in pairs(keys)do result.keyListeners[#result.keyListeners+1]=key end;table.sort(result.keyListeners)
    if incremental then
        local appended={}
        for i=math.max(1,#logs-(logSerial-lastExportedLog)+1),#logs do appended[#appended+1]=logs[i]end
        result.logs=nil;result.logsAppend=appended;lastExportedLog=logSerial
        for _,id in ipairs(removedNodes) do previousSnapshotNodes[id]=nil end
        table.sort(removedNodes)
        result.removed=removedNodes
        removedNodes,dirtyNodes={},{}
    end
    return result
end
