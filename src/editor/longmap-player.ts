// One exported Lua consumer is used both by project preview and export.
export const LONG_MAP_PLAYER=`
local controls, player, statusText, messageText
local state = {x=0,lane=1,score=0,hits=0,visited={},events={},finished=false}
local checkpoint
local timeline={}
local function copy(value)
  if type(value)~="table" then return value end
  local result={} for k,v in pairs(value) do result[k]=copy(v) end return result
end
local function image(name,parent,x,y,w,h,color,id)
  local c=game.InstantiateClientUIControl(TargetTemplates.Prefab_Image,parent)
  c.name=name;c:SetActive(true);c:SetAnchoredPosition(x,y);c:SetSizeDelta(w,h);c:SetImage(Enum.ImageSource.StaticReference,id or 100001);c.imageColor=color
  return c
end
local function text(name,x,y,w,value)
  local c=game.InstantiateClientUIControl(TargetTemplates.Prefab_TextField,script.object)
  c.name=name;c:SetActive(true);c:SetAnchoredPosition(x,y);c:SetSizeDelta(w,60);c.fontSize=25;c.text=value;c.fontColor=Color(225,235,225,255);c.bgColor=Color(0,0,0,0)
  return c
end
local function refresh()
  controls.world:SetAnchoredPosition(-600-state.x,0)
  player:SetAnchoredPosition(-600,Level.tracks[state.lane].y)
  statusText.text=string.format("距离 %.1f / %.0f   分数 %d   碰撞 %d",state.x,Level.length,state.score,state.hits)
  for _,o in ipairs(Level.objects) do
    local visible=(not state.visited[o.id] or o.kind=="checkpoint") and math.abs(o.x-state.x)<1800
    controls["object/"..o.id]:SetVisible(visible);controls["caption/"..o.id]:SetVisible(visible)
  end
end
function MapRestoreCheckpoint()
  local hits=state.hits
  state=copy(checkpoint);state.hits=hits;messageText.text="已恢复检查点（位置、轨道、分数、事件状态）";refresh()
end
function MapRestart()
  state={x=0,lane=1,score=0,hits=0,visited={},events={},finished=false};checkpoint=copy(state);messageText.text="重新开始";refresh()
end
function MapSetLane(lane)
  if lane>=1 and lane<=#Level.tracks then state.lane=lane;refresh() end
end
function MapSnapshot() return copy(state) end
local function button(name,x,label,callback)
  image(name.."_背景",script.object,x,-360,260,70,Color(49,69,57,255))
  text(name.."_文字",x,-360,260,label)
  local c=game.InstantiateClientUIControl(TargetTemplates.Prefab_CursorArea,script.object)
  c.name=name;c:SetActive(true);c:SetAnchoredPosition(x,-360);c:SetSizeDelta(260,70);c:AddCursorEventListener(Enum.CursorEventType.CursorClick,callback)
end
function OnStart()
  controls=BuildPrefab(script.object,TargetTemplates)
  player=image("地图玩家",script.object,-600,Level.tracks[1].y,50,50,Color(139,224,178,255),100003)
  statusText=text("地图状态",0,365,1400,"")
  messageText=text("地图消息",0,295,1400,"点击下方按钮切换轨道")
  button("地图_下轨",-440,"向下换轨",function()MapSetLane(state.lane-1)end)
  button("地图_上轨",-140,"向上换轨",function()MapSetLane(state.lane+1)end)
  button("地图_检查点",160,"恢复检查点",MapRestoreCheckpoint)
  button("地图_重开",460,"重新开始",MapRestart)
  checkpoint=copy(state);refresh();script:EnableUpdate(true)
  for _,e in ipairs(Level.events)do timeline[#timeline+1]={x=e.x,event=e}end
  for _,o in ipairs(Level.objects)do timeline[#timeline+1]={x=o.x,object=o}end
  table.sort(timeline,function(a,b)if a.x==b.x then return a.event~=nil and b.event==nil end return a.x<b.x end)
end
function OnUpdate(dt)
  if state.finished then return end
  local old=state.x
  -- Integrate across speed boundaries, not using one segment for an entire frame.
  local remaining=dt
  for _,segment in ipairs(Level.segments) do
    if state.x>=segment.start and state.x<segment["end"] and remaining>0 then
      local used=math.min(remaining,(segment["end"]-state.x)/segment.speed)
      state.x=math.min(segment["end"],state.x+used*segment.speed);remaining=remaining-used
    end
  end
  local target=state.x
  for _,entry in ipairs(timeline) do
    if entry.x>=old and entry.x<=target then
      state.x=entry.x
      if entry.event then
        local event=entry.event
    if not state.events[event.id] and event.x>=old and event.x<=state.x then
      state.events[event.id]=true
      if event.type=="score" then state.score=state.score+event.value else messageText.text=event.message end
    end
      else
        local o=entry.object
    if not state.visited[o.id] and o.x>=old and o.x<=state.x then
      if o.kind=="checkpoint" then state.visited[o.id]=true;checkpoint=copy(state);messageText.text="检查点已记录"
      elseif o.track==Level.tracks[state.lane].id then
        if o.kind=="collectible" then state.visited[o.id]=true;state.score=state.score+1
        elseif o.kind=="hazard" then state.hits=state.hits+1;MapRestoreCheckpoint();return end
      end
    end
      end
    end
  end
  state.x=target
  if state.x>=Level.length then state.finished=true;messageText.text="地图完成" end
  refresh()
end
`;
