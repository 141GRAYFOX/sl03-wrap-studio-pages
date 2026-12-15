import {patchS7} from './patch-s7.js';
import {packFromStock} from './stock-recipe.js';
import {balanceAtlas,transparentPaintAtlas} from './balance.js';
import {COVERAGE_VERSION,requireRegionCoverage} from './coverage-audit.js';

async function pixels(blob){
  const bitmap=await createImageBitmap(blob,{colorSpaceConversion:'none',premultiplyAlpha:'none'});
  try{
    if(bitmap.width!==4096||bitmap.height!==4096)throw Error('贴图尺寸不匹配');
    const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0);
    return ctx.getImageData(0,0,bitmap.width,bitmap.height).data;
  }finally{bitmap.close();}
}

async function localPng(data){
  if(typeof data!=='string'||!data.startsWith('data:image/png;base64,')||data.length>80*1024*1024)
    throw Error('编辑器贴图无效');
  const b=atob(data.slice(22)), bytes=Uint8Array.from(b,c=>c.charCodeAt(0));
  return pixels(new Blob([bytes],{type:'image/png'}));
}

let busy=false;
self.onmessage=async ({data})=>{
  if(busy)return;
  busy=true;
  try{
    if(data.kind==='stock-recipe'){
      const {stock,recipe,draft,profile,brightness,paintBrightness,target,trialSha256}=data;
      if(draft?.modelId==='sl03-app'&&draft.finishes)throw Error('SL03 的旧质感包可能漏画前杠和机盖，请回工作室重新准备。');
      if(!(stock instanceof Blob)||stock.size>48*1024*1024||recipe?.format!=='deepal-stock-structure-v1')throw Error('原版包或版本适配文件无效。');
      const progress=(part,details)=>self.postMessage({progress:{part,...details}});
      const result=await packFromStock(stock,recipe,draft,profile,async()=>{
        if(draft.coverageVersion!==COVERAGE_VERSION)throw Error('请回工作室重新生成带分区校验的车衣。');
        progress('coverage');
        const mask=await localPng(draft.coverage);
        requireRegionCoverage(draft.expectedCoverage,mask,(done,total,label)=>progress('coverage',{done,total,unit:'分区',label}));
        progress('atlas');
        const source=await localPng(draft.atlas);
        const overlay=recipe.factoryOverlay===true;
        if(overlay&&draft.modelId!=='sl03-app')throw Error('原厂车漆适配规则与车型不匹配。');
        const rgba=overlay?transparentPaintAtlas(source,mask,draft.fallback,brightness):
          balanceAtlas(source,mask,draft.fallback,brightness,paintBrightness,4096,1024,draft.glassFilm===true,draft.modelId);
        return {rgba,mask:!overlay&&data.keepPaint?mask:null};
      },progress,target,trialSha256);
      self.postMessage({bundle:result.bundle.buffer,manifest:result.manifest},[result.bundle.buffer]);
      return;
    }
    const {template,manifest,atlas}=data;
    if(!(template instanceof File)||template.size>96*1024*1024||!(atlas instanceof File)||atlas.size>72*1024*1024)
      throw Error('无效的模板或贴图文件');
    const bitmap=await createImageBitmap(atlas,{colorSpaceConversion:'none',premultiplyAlpha:'none'});
    try{
      if(bitmap.width!==4096||bitmap.height!==4096)throw Error('请选择 S7 烘焙导出的 4096 × 4096 贴图');
      const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(bitmap,0,0);
      const pixels=ctx.getImageData(0,0,bitmap.width,bitmap.height).data;
      const result=await patchS7(new Uint8Array(await template.arrayBuffer()),manifest,pixels);
      self.postMessage({bundle:result.bundle.buffer,manifest:result.manifest},[result.bundle.buffer]);
    }finally{bitmap.close();}
  }catch(error){self.postMessage({error:error instanceof Error?error.message:'本地打包失败'});}
  finally{busy=false;}
};
self.postMessage({ready:true});
