const ROOT='/sdcard/Android/data/deepal.com.cn.app/files/UnityCache/Shared';
const STOCK_DIR=/^[a-z0-9_]+$/;
const VERSION=/^[0-9a-f]{32}$/;
const SHA=/^[0-9a-f]{64}$/;
const MAX_BYTES=96*1024*1024;
const HEADER='UnityFS\0';

export async function digest(blob){
  const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
}
const validHash=value=>typeof value==='string'&&SHA.test(value);
export async function validateBundle(blob){
  if(!(blob instanceof Blob)||blob.size<1024||blob.size>MAX_BYTES)throw Error('资源包大小不在支持范围内。');
  if(await blob.slice(0,8).text()!==HEADER)throw Error('文件不是 UnityFS 模型包。');
  return digest(blob);
}
export async function prepareBundle(modelId,profile,manifest,blob){
  if(!manifest||manifest.format!=='deepal-wrap-bundle-v1'||manifest.modelId!==modelId
    ||manifest.stockSha256!==profile.sha256||!validHash(manifest.bundleSha256))
    throw Error('资源包清单和所选车型或受支持原版不匹配。');
  const checksum=await validateBundle(blob);
  if(checksum!==manifest.bundleSha256||checksum===profile.sha256)
    throw Error('定制包校验失败，或选中了原版文件。');
  return {blob,checksum};
}

export function createWorkflow({adapter,profiles,backups,deviceKey}){
  const profileFor=(id)=>{
    const p=Object.hasOwn(profiles,id)&&profiles[id];
    if(!p||!STOCK_DIR.test(p.cache)||!validHash(p.sha256))throw Error('该车型未接入手机车衣。');
    return p;
  };
  const locate=async id=>{
    const profile=profileFor(id);
    const versions=(await adapter.versions(ROOT+'/'+profile.cache)).filter(x=>VERSION.test(x));
    if(versions.length!==1)throw Error('找不到唯一的车型缓存。请在手机 App 中打开该车型，再试一次。');
    const version=versions[0];
    const path=ROOT+'/'+profile.cache+'/'+version+'/__data';
    return {profile,path,key:deviceKey+':'+id+':'+version};
  };
  const context=async id=>{
    const {profile,path,key}=await locate(id);
    const current=await adapter.checksum(path);
    if(!validHash(current))throw Error('未能校验手机里的缓存。');
    // The app may redownload a different model revision into the same directory.
    // Keep the legacy backup key, but isolate each additional verified revision.
    const revisions=[{profile,key},...(profile.variants??[]).map(variant=>({
      profile:{...profile,...variant},key:key+':'+variant.sha256
    }))];
    for(const entry of revisions)if(current===entry.profile.sha256)
      return {...entry,path,current,saved:null};
    for(const entry of revisions){
      const sha=entry.profile.sha256;
      const local=await backups.get(entry.key).catch(error=>{
        if(!adapter.readPortableBackup)throw error;
      });
      if(local?.known?.includes(current)&&await validateBundle(local.stock).catch(()=>null)===sha)
        return {...entry,path,current,saved:local};
      const stock=await adapter.readPortableBackup?.(path,sha,current,MAX_BYTES);
      if(stock&&await validateBundle(stock)===sha)
        return {...entry,path,current,saved:{stock,known:[current]}};
    }
    return {...revisions[0],path,current,saved:null};
  };
  async function authenticate(ctx){
    const {current,profile,saved}=ctx;
    if(current!==profile.sha256&&(!saved||!saved.known.includes(current)))
      throw Error('没有找到能校验这份缓存的原版备份，未改动手机。可在下方选择「清缓存重下原版」，然后重开深蓝 App 下载原版。');
    if(saved&&await validateBundle(saved.stock)!==profile.sha256)
      throw Error('原版备份校验失败，未改动手机。');
  }
  async function apply(id,manifest,blob){
    const ctx=await context(id);
    const candidate=await prepareBundle(id,ctx.profile,manifest,blob);
    await authenticate(ctx);
    const previous=await adapter.read(ctx.path,MAX_BYTES);
    if(await validateBundle(previous)!==ctx.current)throw Error('备份期间缓存变动，未改动手机。');
    const saved=ctx.saved??{stock:previous,known:[]};
    if(await validateBundle(saved.stock)!==ctx.profile.sha256)throw Error('原版备份校验失败，未改动手机。');
    const next={stock:saved.stock,known:[...new Set([...saved.known,candidate.checksum])]};
    if(adapter.savePortableBackup){
      // Keep the verified original and register both prior and planned content hashes
      // before writing. Another browser can verify either after disconnect or rollback.
      await adapter.savePortableBackup(ctx.path,ctx.profile.sha256,ctx.current,saved.stock);
      if(ctx.current!==candidate.checksum)
        await adapter.savePortableBackup(ctx.path,ctx.profile.sha256,candidate.checksum,saved.stock);
      await backups.set(ctx.key,next).catch(()=>{}); // Secondary copy, not browser-bound.
    }else{
      await backups.set(ctx.key,next);
      if((await backups.get(ctx.key))?.known?.includes(candidate.checksum)!==true)
        throw Error('浏览器未保存原版备份，未改动手机。');
    }
    if(ctx.current!==candidate.checksum)await adapter.replace(ctx.path,previous,ctx.current,candidate.blob,candidate.checksum);
    if(await adapter.checksum(ctx.path)!==candidate.checksum)throw Error('写入后校验失败。请保留连接和网页，以便恢复。');
    return {checksum:candidate.checksum};
  }
  async function restore(id){
    const ctx=await context(id);
    await authenticate(ctx);
    if(ctx.current===ctx.profile.sha256)return {unchanged:true};
    const previous=await adapter.read(ctx.path,MAX_BYTES);
    if(await validateBundle(previous)!==ctx.current)throw Error('恢复前缓存变动，未改动手机。');
    await adapter.replace(ctx.path,previous,ctx.current,ctx.saved.stock,ctx.profile.sha256);
    if(await adapter.checksum(ctx.path)!==ctx.profile.sha256)throw Error('恢复后校验失败。');
    return {unchanged:false};
  }
  async function exportStock(id){
    const ctx=await context(id);
    await authenticate(ctx);
    const stock=ctx.saved?.stock??await adapter.read(ctx.path,MAX_BYTES);
    if(await validateBundle(stock)!==ctx.profile.sha256)throw Error('原版备份校验失败。');
    return stock;
  }
  async function inspect(id){
    const ctx=await context(id);
    if(ctx.current!==ctx.profile.sha256&&!ctx.saved?.known?.includes(ctx.current))return 'unrecognized';
    await authenticate(ctx);
    return ctx.current===ctx.profile.sha256?'stock':'previous';
  }
  async function saveToPhone(id){
    const ctx=await context(id);
    await authenticate(ctx);
    const stock=ctx.saved?.stock??await adapter.read(ctx.path,MAX_BYTES);
    if(await validateBundle(stock)!==ctx.profile.sha256||await adapter.checksum(ctx.path)!==ctx.current)
      throw Error('备份时缓存发生变化，未改动车衣。');
    if(!adapter.savePortableBackup)throw Error('当前连接不支持将备份存到手机。');
    await adapter.savePortableBackup(ctx.path,ctx.profile.sha256,ctx.current,stock);
  }
  async function resetCache(id){
    if(!adapter.resetCache)throw Error('此 USB 连接不支持清除车型缓存。');
    // A reset is explicit recovery, not an overwrite. It never trusts an
    // unknown bundle as stock and does not read, delete or rewrite backups.
    const {path}=await locate(id);
    let current;
    try{current=await adapter.checksum(path);}
    catch(error){
      const presence=await adapter.cachePresence?.(path).catch(()=>null);
      if(presence==='missing')return {unchanged:true};
      throw Error('无法读取所选车型的模型缓存，未清除。请在「爱车」确认车型模型已经加载。',{cause:error});
    }
    if(!validHash(current)||await validateBundle(await adapter.read(path,MAX_BYTES))!==current)
      throw Error('缓存已变化或不是有效的模型资源，未清除。');
    return await adapter.resetCache(path,current)??{unchanged:false};
  }
  return {apply,restore,exportStock,inspect,saveToPhone,resetCache};
}
