import {readBundle,writeBundle} from './unityfs.js';
import {rgbaMipChain} from './atlas.js';

const S7_STOCK_SHA256='1ee3c35f96b3154d48792d99f68e31771dbdcaad195252239cb5664a40b6ffd8';

async function hash(bytes){
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
}
export async function patchS7(template,manifest,pixels){
  if(manifest?.format!=='deepal-local-template-v1'||manifest.modelId!=='s7'||manifest.stockSha256!==S7_STOCK_SHA256||
     !manifest.templateSha256?.match(/^[a-f0-9]{64}$/)||manifest.width!==4096||manifest.height!==4096||manifest.mips!==7||
     !Number.isSafeInteger(manifest.imageOffset)||!Number.isSafeInteger(manifest.imageBytes))
    throw Error('S7 浏览器模板清单无效');
  if(await hash(template)!==manifest.templateSha256)throw Error('S7 模板和校验清单不匹配');
  const source=readBundle(template);
  const file=source.nodes.find(n=>n.name===manifest.serializedName);
  if(!file||manifest.imageOffset<0||manifest.imageOffset+manifest.imageBytes>file.length)
    throw Error('S7 贴图范围超出模型资源');
  const image=rgbaMipChain(pixels,manifest.width,manifest.height,manifest.mips);
  if(image.length!==manifest.imageBytes)throw Error('S7 模板的贴图分配不一致');
  source.data.set(image,file.offset+manifest.imageOffset);
  const bundle=writeBundle(source);
  return {bundle,manifest:{format:'deepal-wrap-bundle-v1',modelId:'s7',stockSha256:manifest.stockSha256,bundleSha256:await hash(bundle)}};
}
