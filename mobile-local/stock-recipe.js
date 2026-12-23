import {projectionHash} from './projection-hash.js';
import {preservePaint,isolateS7Film} from './preserve-paint.js';
import {readBundle,writeBundle} from './unityfs.js';
import {retargetS07ToS7} from './s07-on-s7.js';
import {rgbaMipChain} from './atlas.js';
import {createStructuralWriter,extendProjection} from './structure.js';

const LIMIT=160*1024*1024;
export async function sha256(data){
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
const int=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
export async function packFromStock(stock,recipe,draft,profile,getPixels,progress,target,trialSha256){
  const {manifest,layout,nodes,steps,bytes,engine,player,cornerCount}=recipe??{};
  if(recipe?.format!=='deepal-stock-structure-v1')throw Error('未识别的适配规则。');
  const modelId=draft?.modelId??'s7';
  const stockHash=profile?.sha256;
  const skeletonSha256=projectionHash(recipe,draft?.layout);
  if(!/^[a-f0-9]{64}$/.test(stockHash)||profile.localLayout!==modelId+'-opaque-v1'||
     manifest?.format!=='deepal-local-template-v1'||manifest.modelId!==modelId||manifest.stockSha256!==stockHash||
     manifest.width!==4096||manifest.height!==4096||manifest.mips!==7||!Array.isArray(steps)||steps.length>220000||
     !int(bytes,LIMIT)||bytes<manifest.imageBytes||!Array.isArray(nodes)||nodes.length>8||
     typeof layout!=='string'||!layout.startsWith(profile.localLayout+':')||
     !/^[a-f0-9]{64}$/.test(skeletonSha256))throw Error('原版适配配置或编辑器投影不匹配，未生成模型包。');
  const stockBytes=new Uint8Array(await stock.arrayBuffer());
  if(trialSha256&&(!/^[a-f0-9]{64}$/.test(trialSha256)||target||draft.finishes))throw Error('该方案不能用于试换。');
  if(await sha256(stockBytes)!==(trialSha256??stockHash))throw Error('手机原版缓存与所选车型或版本不匹配。');
  const original=readBundle(stockBytes);
  if(original.engine!==engine||original.player!==player)throw Error('手机模型引擎版本不匹配。');
  const file=nodes.find(n=>n.name===manifest.serializedName);
  if(!file||!int(manifest.imageOffset,file.length)||!int(manifest.imageBytes,file.length-manifest.imageOffset)||
     nodes.some(n=>typeof n.name!=='string'||n.name.length>128||!int(n.offset,bytes)||!int(n.length,bytes-n.offset)||!int(n.flags,0xffffffff)))
    throw Error('适配配置的文件范围无效。');
  const atlasStart=file.offset+manifest.imageOffset;
  const result=new Uint8Array(bytes);let p=0, seen=false;
  const projection=extendProjection(draft.projection,cornerCount,recipe.projected);
  const structuralWrite=createStructuralWriter(original.data,result,projection,projection.length/2);
  let step=0;
  const period=Math.max(1,Math.ceil(steps.length/24));
  progress?.('structure',{done:0,total:steps.length,unit:'条'});
  for(const op of steps){
    if(!Array.isArray(op))throw Error('适配数据异常。');
    if(op[0]==='copy'){
      const [,start,length]=op;
      if(!int(start,original.data.length)||!int(length,original.data.length-start)||length===0||!int(length,bytes-p))
        throw Error('适配配置试图读取原版数据之外。');
      result.set(original.data.subarray(start,start+length),p);p+=length;
    }else if(op[0]==='atlas'){
      if(seen||p!==atlasStart||op[1]!==manifest.imageBytes||!int(op[1],bytes-p))throw Error('适配配置的贴图占位异常。');
      seen=true;p+=op[1];
    }else p+=structuralWrite(op,p);
    if((++step%period===0||step===steps.length))progress?.('structure',{done:step,total:steps.length,unit:'条'});
  }
  if(p!==bytes||!seen||await sha256(result)!==skeletonSha256)throw Error('重建的模板校验失败，未改动手机。');
  // Only authenticated plans supply byte offsets. Designs select named values.
  if(recipe.finishOffsets||draft.finishes){
    if(modelId!=='sl03-app'||!recipe.finishOffsets||!Array.isArray(draft.finishes)||draft.finishes.length!==10)
      throw Error('分区质感与手机材质不匹配。');
    const smoothness={gloss:.68,satin:.55,matte:.20,polished:.90};
    const view=new DataView(result.buffer);
    for(const [region,offset] of Object.entries(recipe.finishOffsets)){
      const name=draft.finishes[({10:0,11:1,12:6})[region]??region],at=file.offset+offset;
      if(!/^(?:[0-9]|1[012])$/.test(region)||!Object.prototype.hasOwnProperty.call(smoothness,name)||!int(offset,file.length-4)||
         (at<atlasStart+manifest.imageBytes&&at+4>atlasStart)||
         view.getFloat32(at,true)!==Math.fround(recipe.factoryOverlay||region==7||region>=10 ? .20 : .68))
        throw Error('分区材质位置校验失败。');
      view.setFloat32(at,smoothness[name],true);
    }
  }
  const pixels=await getPixels();
  if(trialSha256&&pixels.mask)throw Error('试换不能使用尚未验证的原漆材质。');
  const rgba=pixels.rgba??pixels;
  progress?.('mips',{done:0,total:7,unit:'级'});
  const bitmap=rgbaMipChain(rgba,4096,4096,7,{
    transparentTile:recipe.factoryOverlay===true||draft.glassFilm?1024:undefined,
    onLevel:(done,total)=>progress?.('mips',{done,total,unit:'级'})
  });
  if(bitmap.length!==manifest.imageBytes)throw Error('贴图大小与原版适配不符。');
  result.set(bitmap,atlasStart);
  progress?.('package');
  const paintLayout=draft.glassFilm?(profile.glassPaintLayout??modelId+'Glass'):(profile.paintLayout??modelId);
  const output=pixels.mask?preservePaint(result,nodes,original.data,paintLayout,pixels.mask):
    modelId==='s7'&&!trialSha256?isolateS7Film(result,nodes,original.data,paintLayout):{nodes,data:result};
  if(target){
    if(modelId!=='s07'||target.modelId!=='s7')throw Error('不支持所选的跨车型替换。');
    await retargetS07ToS7(output,stockHash,target.stockSha256);
  }
  const bundle=writeBundle({player,engine,...output});
  const resultManifest={format:'deepal-wrap-bundle-v1',modelId:target?.modelId??modelId,
    stockSha256:target?.stockSha256??trialSha256??stockHash,bundleSha256:await sha256(bundle)};
  if(trialSha256)resultManifest.trialBaseSha256=stockHash;
  if(target)Object.assign(resultManifest,{visualModelId:modelId,experimental:true});
  return {bundle,manifest:resultManifest};
}
