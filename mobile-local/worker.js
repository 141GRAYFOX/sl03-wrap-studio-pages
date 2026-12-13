import {patchS7} from './patch-s7.js';
import {packFromStock} from './stock-recipe.js';
import {balanceAtlas,transparentPaintAtlas} from './balance.js';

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
      const {stock,recipe,draft,profile,brightness,paintBrightness}=data;
      if(!(stock instanceof Blob)||stock.size>48*1024*1024||recipe?.format!=='deepal-stock-structure-v1')throw Error('原版包或版本适配文件无效。');
      const result=await packFromStock(stock,recipe,draft,profile,async()=>{
        const mask=await localPng(draft.coverage);
        const source=await localPng(draft.atlas);
        const overlay=recipe.factoryOverlay===true;
        if(overlay&&(draft.modelId!=='sl03-app'||draft.glassFilm))throw Error('原车漆实验方案不支持当前设计。');
        const rgba=overlay?transparentPaintAtlas(source,mask,draft.fallback,brightness):
          balanceAtlas(source,mask,draft.fallback,brightness,paintBrightness,4096,1024,draft.glassFilm===true);
        return {rgba,mask:!overlay&&data.keepPaint?mask:null};
      });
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
