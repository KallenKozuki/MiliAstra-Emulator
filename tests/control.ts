import { artNodeSchema, prefabSchema } from '../src/editor/prefab';
export const sampleButton=prefabSchema.parse({schemaVersion:1,id:'control',name:'按钮',nodes:[
  artNodeSchema.parse({id:'root',name:'按钮根节点',kind:'container',parent:null,size:[360,96]}),
  artNodeSchema.parse({id:'border',name:'外框',kind:'image',parent:'root',size:[360,96],color:[225,190,120,255]}),
  artNodeSchema.parse({id:'face',name:'底图',kind:'image',parent:'root',size:[352,88],color:[75,50,34,255]}),
  artNodeSchema.parse({id:'icon',name:'四角星图标',kind:'image',parent:'root',position:[-125,0],size:[40,40],imageId:100004,color:[225,190,120,255]}),
  artNodeSchema.parse({id:'label',name:'按钮文字',kind:'text',parent:'root',position:[25,0],size:[240,70],text:'开始挑战',fontSize:30,color:[225,190,120,255]}),
],exposed:[{name:'label',node:'label',property:'text'},{name:'icon',node:'icon',property:'imageId'}]});
