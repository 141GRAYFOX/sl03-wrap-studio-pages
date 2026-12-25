// Family identifiers corroborated by App's bundled assets and vehicle program identifiers.
export const TOP_FAMILIES=Object.freeze({'s7':'C673','s07':'C673','sl03':'C385','sl03-app':'C385','l07':'C385','l06':'C518','s05':'C857','g318':'C318'});
export const topSupported=id=>Object.hasOwn(TOP_FAMILIES,id);
export const TOP_ROOT='/sdcard/Android/data/deepal.com.cn.app/files/carModelSide';
const CODE=/^[A-Z][0-9]{3}(?:-?[0-9]{1,2})?$/;
const COLOR=/^[A-Z0-9]{2,8}$/;
const NAME=/^[\p{L}\p{N}_ -]{1,100}$/u;
export function topResource(model,key){
  if(!topSupported(model)||typeof key!=='string')throw Error('未知俯视图车型或路径。');
  const parts=key.split('/');let code,color,name;
  if(parts.length===3)[code,color,name]=parts;
  else if(parts.length===2)[color,name]=parts;
  else throw Error('俯视图路径不受支持。');
  if(code&&(!CODE.test(code)||!code.startsWith(TOP_FAMILIES[model])))throw Error('俯视图车型编号不匹配。');
  if(!COLOR.test(color)||CODE.test(color)||!NAME.test(name)||!name.endsWith('-'+color+'--'+name.split('--').at(-1))||!/^\d{10,16}$/.test(name.split('--').at(-1)))throw Error('俯视图资源名称不受支持。');
  const family=code?TOP_ROOT+'/'+code:TOP_ROOT;
  const base=family+'/'+color,lxb=base+'/lxb',folder=lxb+'/'+name;
  return {key,code,color,name,legacy:!code,target:folder+'/car.png',archive:base+'/'+name+'.zip',dirs:[TOP_ROOT,...(code?[family]:[]),base,lxb,folder]};
}
// Only the exact S7 family root is proven on a live handset; same-family aliases
// and color-only caches require an explicit choice, even if only one is found.
export function automaticTopKey(model,choices){
  if(choices.length!==1)return '';
  const r=topResource(model,choices[0]);
  return model==='s7'&&r.code==='C673'||model==='sl03-app'&&r.code==='C385'||['l06','s05','g318'].includes(model)&&!r.legacy?choices[0]:'';
}
