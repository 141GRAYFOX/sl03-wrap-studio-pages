// Both SL03 models use stable semantic face keys, but not shared geometry.
export const HANDOFF_KEY='draft:sl03-showroom-to-app';
export const HANDOFF_TTL=12*60*60*1000;
export const isHandoffId=id=>typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
const allowed=new Set(['left-side','right-side','front-bumper','rear','hood','roof','tailgate','glass-roof','left-mirror','right-mirror']);
const hasArtwork=section=>!!(section?.layers?.length||section?.color);

export function createAppDesign(source,customBody=false){
  if(source?.format!=='deepal-wrap-studio'||source.version!==1||source.modelId!=='sl03'||
     !source.regions||typeof source.regions!=='object')throw Error('此接力只接受展厅版 SL03 的整车设计。');
  const notes=new Set(),regions={};
  if(!customBody&&Object.entries(source.regions).some(([key,section])=>allowed.has(key)&&hasArtwork(section))===false)
    throw Error('请先在支持替换的车身或玻璃区域添加图案或底色。');
  for(const [key,section] of Object.entries(source.regions)){
    if(!allowed.has(key)){
      if(hasArtwork(section))notes.add(key);
      continue;
    }
    regions[key]={...section,layers:(section.layers??[]).map(layer=>({...layer}))};
  }
  return {notes:[...notes],design:{...source,modelId:'sl03-app',regions}};
}

export function validHandoff(record,id,now=Date.now()){
  return isHandoffId(id)&&record?.id===id&&Number.isFinite(record.createdAt)&&record.createdAt<=now&&
    now-record.createdAt<HANDOFF_TTL&&record.design?.modelId==='sl03-app';
}
