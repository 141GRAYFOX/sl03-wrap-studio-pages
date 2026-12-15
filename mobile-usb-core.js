const ROOT='/sdcard/Android/data/deepal.com.cn.app/files/UnityCache/Shared';
const STOCK_DIR=/^[a-z0-9_]+$/;
const VERSION=/^[0-9a-f]{32}$/;
const SHA=/^[0-9a-f]{64}$/;
const MAX_BYTES=96*1024*1024;
const EMPTY_SHA='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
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

export function createWorkflow({adapter,profiles,backups,deviceKey,chooseCache=()=>null,chooseEntry=()=>null}){
  const profileFor=(id)=>{
    const p=Object.prototype.hasOwnProperty.call(profiles,id)&&profiles[id];
    if(!p||!STOCK_DIR.test(p.cache)||!validHash(p.sha256))throw Error('该车型未接入手机车衣。');
    return p;
  };
  const savedFor=async(path,key,sha,current,onProgress)=>{
    const local=await backups.get(key).catch(error=>{
      if(!adapter.readPortableBackup)throw error;
    });
    if(local?.known?.includes(current)&&await validateBundle(local.stock).catch(()=>null)===sha)return local;
    const original=await adapter.readPortableBackup?.(path,sha,current,MAX_BYTES,onProgress);
    if(original&&await validateBundle(original)===sha)return {stock:original,known:[current]};
    return null;
  };
  const locateAlias=async(id,profiles,caches)=>{
    if(!adapter.modelFolders)return null;
    // Naming is only a discovery hint. An unpinned original can never qualify
    // as an alias, including for reset. Known written bytes require a stock backup.
    const stems=[...new Set(caches.flatMap(name=>[name,name.replace(/_?20[0-9]{2}$/,'')])
      .filter(name=>STOCK_DIR.test(name)))];
    const folderNames=await adapter.modelFolders(stems);
    const isFamily=name=>STOCK_DIR.test(name)&&stems.some(s=>name===s||
      (name.startsWith(s)&&/^_?20[0-9]{2}$/.test(name.slice(s.length))));
    const aliases=[...new Set(folderNames)].filter(n=>isFamily(n)&&!caches.includes(n));
    if(aliases.length>24)throw Error('车型年款缓存过多，未改动手机。');
    const matches=[];
    let unknown=false;
    for(const cache of aliases){
      const versions=(await adapter.versions(ROOT+'/'+cache)).filter(x=>VERSION.test(x));
      if(versions.length>8)throw Error('车型年款缓存版本过多，未改动手机。');
      for(const version of versions){
        const path=ROOT+'/'+cache+'/'+version+'/__data';
        if(adapter.cachePresence&&await adapter.cachePresence(path)==='missing')continue;
        const current=await adapter.checksum(path);
        if(!validHash(current))throw Error('未能校验车型年款缓存，未改动手机。');
        const key=deviceKey+':'+id+':'+cache+':'+version;
        for(const profile of profiles){
          const entryKey=key+':'+profile.sha256;
          let valid=current===profile.sha256;
          if(!valid&&current===EMPTY_SHA){
            const reset=await backups.get('reset:'+entryKey);
            valid=Boolean(reset?.previous&&await validateBundle(reset.previous).catch(()=>null)===reset.checksum);
          }else if(!valid)valid=Boolean(await savedFor(path,entryKey,profile.sha256,current));
          if(valid){matches.push({profile:{...profile,cache,variants:[]},path,key:entryKey,observed:current});break;}
        }
        if(!matches.some(m=>m.path===path))unknown=true;
      }
    }
    if(matches.length>1)throw Error('找到多个校验通过的车型年款缓存，未改动手机。');
    if(!matches.length&&unknown)throw Error('找到了同车系的年款缓存，但模型版本没有适配，未改动手机。');
    return matches[0]??null;
  };
  function candidateFamily(id){
    const parent=profileFor(id);
    const profiles=[parent,...(parent.variants??[]).map(v=>({...parent,...v}))];
    const roots=[...new Set(profiles.map(p=>p.cache))];
    if(roots.some(name=>!STOCK_DIR.test(name)))throw Error('缓存配置无效。');
    const power=roots.length>1?chooseCache(id):null;
    if(power&&!roots.includes(power))throw Error('所选缓存型号无效。');
    const baseFor=cache=>{
      if(typeof cache!=='string'||!STOCK_DIR.test(cache))return null;
      if(roots.includes(cache))return cache;
      const matches=roots.filter(root=>cache.startsWith(root)&&/^_?20[0-9]{2}$/.test(cache.slice(root.length)));
      return matches.length===1?matches[0]:null;
    };
    return {parent,profiles,roots,power,baseFor};
  }
  function candidateEntry(id,cache,version,family=candidateFamily(id)){
    const {parent,profiles,power,baseFor}=family;
    const base=baseFor(cache);
    if(!base||power&&power!==base||typeof version!=='string'||!VERSION.test(version))
      throw Error('所选车型缓存无效，未改动手机。');
    const pool=profiles.filter(p=>p.cache===base).map(p=>({...p,cache}));
    return {profile:{...pool[0],variants:pool.slice(1)},path:ROOT+'/'+cache+'/'+version+'/__data',
      key:deviceKey+':'+id+(cache===parent.cache?'':':'+cache)+':'+version,alias:cache!==base,base};
  }
  async function listCandidates(id){
    const family=candidateFamily(id);
    const {roots,power,baseFor}=family;
    const visible=cache=>{const base=baseFor(cache);return base&&(!power||base===power);};
    const caches=[...new Set([...roots,...(await adapter.modelFolders?.(roots)??[])])].filter(visible).sort();
    if(caches.length>8)throw Error('候选缓存文件夹过多，未改动手机。');
    const entries=[];
    for(const cache of caches){
      const versions=[...new Set((await adapter.versions(ROOT+'/'+cache)).filter(v=>VERSION.test(v)))].sort();
      if(entries.length+versions.length>16)throw Error('候选缓存版本过多，未改动手机。');
      for(const version of versions)entries.push({cache,version});
    }
    const results=[];
    for(const {cache,version} of entries){
      const entry=candidateEntry(id,cache,version,family);
      try{
        if(await adapter.cachePresence?.(entry.path)==='missing')continue;
        const ctx=await contextAt(entry);
        const state=ctx.current===EMPTY_SHA?'empty':ctx.current===ctx.profile.sha256?'stock':ctx.saved?'previous':
          await trialRecord(ctx)?'trial':'unrecognized';
        results.push({cache,version,base:entry.base,state,observed:ctx.current,stockSha:state==='stock'||state==='previous'?ctx.profile.sha256:null});
      }catch{results.push({cache,version,base:entry.base,state:'unavailable',stockSha:null});}
    }
    return results;
  }
  // Read-only independent of write qualification. Only registered model folders and
  // exact listed cache names are admitted; an outline never qualifies a cache for writing.
  async function readCandidateOutline(id,picked){
    const entry=candidateEntry(id,picked.cache,picked.version);
    if(!validHash(picked.observed)||picked.observed===EMPTY_SHA||
       !(await adapter.versions(ROOT+'/'+picked.cache)).includes(picked.version)||
       await adapter.checksum(entry.path)!==picked.observed)throw Error('候选缓存已变化，请重新查找。');
    const cap=48*1024*1024;
    const bytes=await adapter.read(entry.path,cap);
    if(!(bytes instanceof Blob)||bytes.size>cap||await validateBundle(bytes)!==picked.observed)
      throw Error('无法从当前候选缓存读取轮廓。');
    return bytes;
  }
  const locate=async id=>{
    const picked=chooseEntry(id);
    if(picked!==null){
      if(!picked)throw Error('请从网页列出的缓存中选择一份，未改动手机。');
      const entry=candidateEntry(id,picked.cache,picked.version);
      if(!(await adapter.versions(ROOT+'/'+picked.cache)).includes(picked.version))throw Error('所选缓存已变化，请重新查找。');
      return entry;
    }
    const parent=profileFor(id), alternatives=parent.variants??[];
    const caches=[...new Set([parent.cache,...alternatives.map(v=>v.cache??parent.cache)])];
    const choice=caches.length>1?chooseCache(id):null;
    if(choice&&!caches.includes(choice))throw Error('所选缓存型号无效，未改动手机。');
    const found=[];
    for(const cache of choice?[choice]:caches){
      if(!STOCK_DIR.test(cache))throw Error('缓存配置无效。');
      const versions=(await adapter.versions(ROOT+'/'+cache)).filter(x=>VERSION.test(x));
      for(const version of versions)found.push({cache,version});
    }
    if(!found.length&&!choice){
      const match=await locateAlias(id,[parent,...alternatives.map(v=>({...parent,...v}))],caches);
      if(match)return match;
    }
    if(found.length!==1){
      if(new Set(found.map(f=>f.cache)).size>1)
        throw Error('同时找到 SL03 纯电和增程缓存。请选与 App 当前显示一致的动力版本，未改动手机。');
      throw Error(found.length?'找不到唯一的车型缓存：同一车型有多个缓存版本，未改动手机。':
        '找不到车型缓存。请在手机 App 中打开该车型，等模型加载完成再试一次。');
    }
    const {cache,version}=found[0];
    const all=[parent,...alternatives.map(v=>({...parent,...v}))].filter(p=>p.cache===cache);
    const profile={...all[0],variants:all.slice(1)};
    const path=ROOT+'/'+cache+'/'+version+'/__data';
    const key=deviceKey+':'+id+(cache===parent.cache?'':':'+cache)+':'+version;
    return {profile,path,key};
  };
  const context=(id,onProgress)=>locate(id).then(entry=>contextAt(entry,onProgress));
  async function contextAt({profile,path,key,alias=false},onProgress){
    const current=await adapter.checksum(path);
    if(!validHash(current))throw Error('未能校验手机里的缓存。');
    if(current===EMPTY_SHA)return {profile,path,key,current,saved:null};
    // The app may redownload a different model revision into the same directory.
    // Keep the legacy backup key, but isolate each additional verified revision.
    const revisions=[{profile,key:alias?key+':'+profile.sha256:key},...(profile.variants??[]).map(variant=>({
      profile:{...profile,...variant},key:key+':'+variant.sha256
    }))];
    for(const entry of revisions)if(current===entry.profile.sha256)
      return {...entry,path,current,saved:null};
    for(const entry of revisions){
      const sha=entry.profile.sha256;
      const saved=await savedFor(path,entry.key,sha,current,onProgress);
      if(saved)return {...entry,path,current,saved};
    }
    return {...revisions[0],path,current,saved:null};
  }
  async function authenticate(ctx){
    const {current,profile,saved}=ctx;
    if(current===EMPTY_SHA)throw Error("模型已清空。请先在深蓝 App 的「爱车」下载原版，或撤销上次清空。");
    if(current!==profile.sha256&&(!saved||!saved.known.includes(current)))
      throw Error('没有找到能校验这份缓存的原版备份，未改动手机。可在下方选择「清缓存重下原版」，然后重开深蓝 App 下载原版。');
    if(saved&&await validateBundle(saved.stock)!==profile.sha256)
      throw Error('原版备份校验失败，未改动手机。');
  }
  async function apply(id,manifest,blob,onProgress=()=>{}){
    const ctx=await context(id);
    const candidate=await prepareBundle(id,ctx.profile,manifest,blob);
    await authenticate(ctx);
    onProgress('backup');
    const previous=await adapter.read(ctx.path,MAX_BYTES,onProgress,'cache-read');
    if(await validateBundle(previous)!==ctx.current)throw Error('备份期间缓存变动，未改动手机。');
    const saved=ctx.saved??{stock:previous,known:[]};
    if(await validateBundle(saved.stock)!==ctx.profile.sha256)throw Error('原版备份校验失败，未改动手机。');
    const next={stock:saved.stock,known:[...new Set([...saved.known,candidate.checksum])]};
    if(adapter.savePortableBackup){
      // Keep the verified original and register both prior and planned content hashes
      // before writing. Another browser can verify either after disconnect or rollback.
      const savePortable=async(current,backupPass)=>{
        onProgress('backup-record-begin',{backupPass,total:saved.stock.size,unit:'bytes'});
        await adapter.savePortableBackup(ctx.path,ctx.profile.sha256,current,saved.stock,
          (part,details)=>onProgress(part,{...details,backupPass}));
        onProgress('backup-record-end',{backupPass});
      };
      await savePortable(ctx.current,1);
      if(ctx.current!==candidate.checksum)await savePortable(candidate.checksum,2);
      await backups.set(ctx.key,next).catch(()=>{}); // Secondary copy, not browser-bound.
    }else{
      await backups.set(ctx.key,next);
      if((await backups.get(ctx.key))?.known?.includes(candidate.checksum)!==true)
        throw Error('浏览器未保存原版备份，未改动手机。');
    }
    if(ctx.current!==candidate.checksum){
      onProgress('write');
      await adapter.replace(ctx.path,previous,ctx.current,candidate.blob,candidate.checksum,onProgress);
    }
    onProgress('verify');
    if(await adapter.checksum(ctx.path)!==candidate.checksum)throw Error('写入后校验失败。请保留连接和网页，以便恢复。');
    return {checksum:candidate.checksum};
  }
  async function trialRecord(ctx){
    // Trial backups use a separate namespace and never register a new stock revision.
    const saved=await backups.get('trial:'+ctx.key+':'+ctx.current).catch(()=>null);
    return validHash(saved?.originalSha)&&saved.originalSha!==ctx.current&&
      await validateBundle(saved.stock).catch(()=>null)===saved.originalSha?saved:null;
  }
  async function trialInput(id,expected,onProgress){
    if(!chooseEntry(id))throw Error('请手动选择要试换的缓存。');
    const ctx=await context(id,onProgress);
    if(!validHash(expected)||ctx.current!==expected||ctx.current===EMPTY_SHA||ctx.current===ctx.profile.sha256||ctx.saved||await trialRecord(ctx))
      throw Error('试换目标已改变，或已有试换车衣。请重新查找或先恢复试换前缓存。');
    const stock=await adapter.read(ctx.path,48*1024*1024,onProgress,'stock-read');
    if(stock.size>48*1024*1024||await validateBundle(stock)!==expected)throw Error('读取期间缓存已变化，未写入。');
    return {ctx,stock};
  }
  // Raw export proves transfer integrity, not model identity or write compatibility.
  async function exportCurrent(id,expected,onProgress){
    if(!chooseEntry(id)||!validHash(expected)||expected===EMPTY_SHA)
      throw Error('请从网页中选择一份有内容的车型缓存。');
    const {path}=await locate(id);
    if(await adapter.checksum(path)!==expected)throw Error('缓存已变化，请重新查找后下载。');
    const blob=await adapter.read(path,MAX_BYTES,onProgress,'cache-read');
    if(!(blob instanceof Blob)||blob.size===0||blob.size>MAX_BYTES||
      await digest(blob)!==expected||await adapter.checksum(path)!==expected)
      throw Error('未能验证下载副本与手机文件一致，请重新查找后再试。');
    return {blob,extension:await blob.slice(0,8).text()===HEADER?'bundle':'bin'};
  }
  async function readTrial(id,expected,onProgress){return (await trialInput(id,expected,onProgress)).stock;}
  async function applyTrial(id,expected,manifest,blob,onProgress=()=>{}){
    if(manifest?.visualModelId||manifest?.experimental)throw Error('跨车型不能试换。');
    if(!adapter.savePortableBackup||!adapter.readPortableBackup)
      throw Error('当前连接无法保存并回读手机备份，未写入。');
    onProgress('backup');
    const {ctx,stock}=await trialInput(id,expected,(part,details)=>onProgress(part==='stock-read'?'cache-read':part,details));
    if(![ctx.profile,...(ctx.profile.variants??[])].some(p=>p.sha256===manifest?.trialBaseSha256))
      throw Error('试换结果没有匹配所选车型的结构规则，未写入。');
    const candidate=await prepareBundle(id,{sha256:expected},manifest,blob);
    const key='trial:'+ctx.key+':'+candidate.checksum;
    await backups.set(key,{originalSha:expected,stock});
    if(await validateBundle((await backups.get(key))?.stock).catch(()=>null)!==expected)
      throw Error('浏览器中的试换前备份校验失败，未写入。');
    onProgress('backup-record-begin',{backupPass:1,total:stock.size,unit:'bytes'});
    await adapter.savePortableBackup(ctx.path,expected,candidate.checksum,stock,(part,details)=>onProgress(part,{...details,backupPass:1}));
    const recovered=await adapter.readPortableBackup(ctx.path,expected,candidate.checksum,MAX_BYTES);
    if(await validateBundle(recovered).catch(()=>null)!==expected)throw Error('手机上的试换前备份校验失败，未写入。');
    onProgress('backup-record-end',{backupPass:1});
    if(await adapter.checksum(ctx.path)!==expected)throw Error('缓存已被 App 改动，未写入。');
    onProgress('write');
    await adapter.replace(ctx.path,stock,expected,candidate.blob,candidate.checksum,onProgress);
    onProgress('verify');
    if(await adapter.checksum(ctx.path)!==candidate.checksum)throw Error('试换结果校验失败。请保留浏览器里的试换前备份。');
    return {checksum:candidate.checksum};
  }
  async function restoreTrial(id){
    const ctx=await context(id);
    const saved=await trialRecord(ctx);
    if(!saved)throw Error('未找到本浏览器保存的试换备份，或当前缓存已变化。未写入。');
    const previous=await adapter.read(ctx.path,MAX_BYTES);
    if(await validateBundle(previous)!==ctx.current)throw Error('恢复前缓存已变化，未写入。');
    await adapter.replace(ctx.path,previous,ctx.current,saved.stock,saved.originalSha);
    if(await adapter.checksum(ctx.path)!==saved.originalSha)throw Error('恢复后校验失败。');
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
  async function exportStock(id,onProgress){
    const ctx=await context(id,onProgress);
    await authenticate(ctx);
    const stock=ctx.saved?.stock??await adapter.read(ctx.path,MAX_BYTES,onProgress,'stock-read');
    if(await validateBundle(stock)!==ctx.profile.sha256)throw Error('原版备份校验失败。');
    return stock;
  }
  async function inspect(id){
    const ctx=await context(id);
    if(ctx.current===EMPTY_SHA)return 'empty';
    if(!ctx.saved&&ctx.current!==ctx.profile.sha256&&await trialRecord(ctx))return 'trial';
    if(ctx.current!==ctx.profile.sha256&&!ctx.saved?.known?.includes(ctx.current))return 'unrecognized';
    await authenticate(ctx);
    return ctx.current===ctx.profile.sha256?'stock':'previous';
  }
  async function saveToPhone(id,onProgress=()=>{}){
    onProgress('stock');
    const ctx=await context(id,onProgress);
    await authenticate(ctx);
    const stock=ctx.saved?.stock??await adapter.read(ctx.path,MAX_BYTES,onProgress,'stock-read');
    if(await validateBundle(stock)!==ctx.profile.sha256||await adapter.checksum(ctx.path)!==ctx.current)
      throw Error('备份时缓存发生变化，未改动车衣。');
    if(!adapter.savePortableBackup)throw Error('当前连接不支持将备份存到手机。');
    onProgress('backup-record-begin',{backupPass:1,total:stock.size,unit:'bytes'});
    await adapter.savePortableBackup(ctx.path,ctx.profile.sha256,ctx.current,stock,
      (part,details)=>onProgress(part,{...details,backupPass:1}));
    onProgress('backup-record-end',{backupPass:1});
  }
  async function resetCache(id){
    if(!adapter.resetCache)throw Error('此 USB 连接不支持清空车型缓存。');
    const {path,key,observed}=await locate(id);
    let current;
    try{current=await adapter.checksum(path);}
    catch(error){
      const presence=await adapter.cachePresence?.(path).catch(()=>null);
      if(presence==='missing')return {unchanged:true};
      throw Error('无法读取所选车型的模型缓存，未清空。请在「爱车」确认车型模型已经加载。',{cause:error});
    }
    if(observed!==undefined&&current!==observed)throw Error('缓存已变化，未清空。');
    if(current===EMPTY_SHA)return {unchanged:true};
    const previous=await adapter.read(path,MAX_BYTES);
    if(!validHash(current)||await validateBundle(previous)!==current)
      throw Error('缓存已变化或不是有效的模型资源，未清空。');
    const rollbackKey='reset:'+key;
    try{
      await backups.set(rollbackKey,{previous,checksum:current});
      const saved=await backups.get(rollbackKey);
      if(saved?.checksum!==current||await validateBundle(saved.previous)!==current)throw Error('verification failed');
    }catch(error){throw Error('当前模型备份没有保存成功，手机未清空。',{cause:error});}
    const result=await adapter.resetCache(path,current)??{unchanged:false};
    if(!result.unchanged&&await adapter.checksum(path)!==EMPTY_SHA)
      throw Error('模型已变化，无法确认清空；旧模型备份已保留。');
    return result;
  }
  async function undoReset(id){
    const {path,key}=await locate(id);
    if(await adapter.checksum(path)!==EMPTY_SHA)
      throw Error('当前模型不是空文件。为避免覆盖已下载的原版，没有撤销。');
    const saved=await backups.get('reset:'+key);
    if(!saved||!validHash(saved.checksum)||await validateBundle(saved.previous)!==saved.checksum)
      throw Error('未找到这台手机和车型清空前的备份。请用执行清空时的同一浏览器、同一站点。');
    const empty=await adapter.read(path,MAX_BYTES);
    if(!(empty instanceof Blob)||empty.size!==0)throw Error('缓存已变化，未撤销清空。');
    await adapter.replace(path,empty,EMPTY_SHA,saved.previous,saved.checksum);
    if(await adapter.checksum(path)!==saved.checksum)
      throw Error('无法校验撤销结果；原备份仍保存在浏览器。');
  }
  return {apply,applyTrial,readTrial,restoreTrial,restore,exportCurrent,exportStock,inspect,saveToPhone,resetCache,undoReset,listCandidates,readCandidateOutline};
}
