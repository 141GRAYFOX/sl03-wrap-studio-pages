export const models = [
  {id:'sl03', family:'sl03', year:2022, name:'深蓝 SL03', label:'SL03', legacyFormat:'sl03-wrap-studio', load:()=>import('./sl03/model.js')},
  {id:'s7', series:'s7', seriesName:'深蓝 S7（S07）', name:'深蓝 S7', label:'S7', load:()=>import('./s7/model.js')},
  {id:'s07', series:'s7', name:'深蓝 S07', label:'S07', load:()=>import('./s07/model.js')},
  {id:'l06', name:'深蓝 L06', label:'L06', load:()=>import('./l06/model.js')},
  {id:'g318', name:'深蓝 G318', label:'G318', load:()=>import('./g318/model.js')},
  {id:'sl03-app', internal:true, family:'sl03', year:2023, name:'深蓝 SL03 2023 款', label:'SL03 App', load:()=>import('./sl03-app/model.js')},
  {id:'s05', name:'深蓝 S05', label:'S05', load:()=>import('./s05/model.js')},
  {id:'l07', name:'深蓝 L07', label:'L07', load:()=>import('./l07/model.js')}
];

export function modelFor(id) {
  return models.find(model=>model.id===id);
}

export const selectorFor=entry=>entry.series??entry.family??entry.id;
export const variantsFor=entry=>entry.series?models.filter(item=>item.series===entry.series):[];

export const familyFor=entry=>entry.family??entry.id;
export const yearsFor=entry=>entry.family?models.filter(item=>item.family===entry.family):[];
export function modelFromQuery(params){
  const entry=modelFor(params.get('model'))??models[0];
  return yearsFor(entry).find(item=>String(item.year)===params.get('year'))??entry;
}
export function setModelQuery(params,entry){
  params.set('model',familyFor(entry));
  if(entry.year)params.set('year',entry.year);
  else params.delete('year');
}
export function compatibleYearDesign(source,target){
  const entry=modelFor(source?.modelId);
  if(source?.format!=='deepal-wrap-studio'||source.version!==1||!entry?.family||
    entry.id===target.id||entry.family!==target.family)return null;
  return {...source,modelId:target.id};
}
