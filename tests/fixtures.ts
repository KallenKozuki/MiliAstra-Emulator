import {projectSchema} from '../src/shared/project.ts';
import {longMapPlugin} from '../src/editor/longmap.ts';

export const full=projectSchema.parse({
  schemaVersion:1,id:'full',name:'控件测试',canvas:{width:1600,height:900},seed:42,
  hosts:[{id:'root',name:'Root',script:'Root.lua'}],
  templates:[
    {name:'Prefab_Image',kind:'image',realIds:[81001],aliases:['PREFAB_SQUARE'],imageId:100001},
    {name:'Prefab_Container',kind:'container',realIds:[81002]},
    {name:'Prefab_TextField',kind:'text',realIds:[81003]},
    {name:'Prefab_CursorArea',kind:'cursor',realIds:[81004]},
    {name:'Prefab_Button',kind:'button',realIds:[81005]}
  ]
});
export const light=projectSchema.parse({...full,id:'light',name:'输入测试',
  templates:full.templates.map((t,i)=>({...t,realIds:t.kind==='container'?[]:[82001+i]}))});

export function controls(amount=40){
  if(!Number.isInteger(amount)||amount<1||amount>10000)throw Error('invalid control count');
  return `local function add(kind,name,parent)
    local c=game.InstantiateClientUIControl(kind,parent or script.object)
    c.name=name
    c:SetActive(true)
    return c
  end
  function OnStart()
    local group=add(Prefab_Container,"Group")
    local pair=add(Prefab_Container,"Pair",group)
    local label=add(Prefab_TextField,"Label",pair)
    label.text="输入测试"
    label.fontSize=32
    label:SetAnchoredPosition(0,160)
    label:SetSizeDelta(320,80)
    local frame=add(Prefab_Image,"Frame",pair)
    frame:SetAnchoredPosition(0,80)
    frame:SetSizeDelta(90,20)
    for i=1,${amount} do
      local dot=add(Prefab_Image,"Dot"..i,group)
      dot:SetAnchoredPosition((i%20-10)*30,20-math.floor(i/20)*16)
      dot:SetSizeDelta(9,9)
    end
    local mark=add(Prefab_Container,"Activated")
    mark:SetActive(false)
    local hit=add(Prefab_CursorArea,"Trigger")
    hit:SetSizeDelta(200,100)
    hit:SetAnchoredPosition(0,-160)
    hit.raycastTarget=true
    hit:AddCursorEventListener(Enum.CursorEventType.CursorClick,function() mark:SetActive(true) end)
  end`;
}
export function mapFixture(){
  const map=longMapPlugin.create();
  map.segments=[0,1800,4200].map((start,i)=>({id:String(i),name:'Segment '+i,start,end:[1800,4200,6000][i],speed:[220,360,280][i]}));
  map.objects=[600,1800,2400,3300].map((x,i)=>({
    id:'node-'+i,name:'Node '+i,x,track:map.tracks[[0,1,0,2][i]].id,
    prefab:'control.prefab.lua',kind:(['collectible','checkpoint','hazard','collectible'] as const)[i],scale:.35
  }));
  map.events=[{id:'notice',x:1800,type:'message',message:'ok',value:0}];
  return map;
}
