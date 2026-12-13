export const models = [
  {id:'sl03', name:'深蓝 SL03', label:'SL03', legacyFormat:'sl03-wrap-studio', load:()=>import('./sl03/model.js')},
  {id:'s7', name:'深蓝 S7', label:'S7', load:()=>import('./s7/model.js')},
  {id:'l06', name:'深蓝 L06', label:'L06', load:()=>import('./l06/model.js')},
  {id:'g318', name:'深蓝 G318', label:'G318', load:()=>import('./g318/model.js')},
  {id:'sl03-app', internal:true, name:'深蓝 SL03（App 模型）', label:'SL03 App', load:()=>import('./sl03-app/model.js')},
  {id:'s05', name:'深蓝 S05', label:'S05', load:()=>import('./s05/model.js')}
];

export function modelFor(id) {
  return models.find(model=>model.id===id);
}
