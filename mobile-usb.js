import {projectionHash} from './mobile-local/projection-hash.js';
import {models} from './models/catalog.js';
import {createWorkflow,digest} from './mobile-usb-core.js';
import {readMobile} from './mobile-storage.js';
import {isHandoffId} from './sl03-app-handoff.js';

const e=id=>document.getElementById(id);
const status=message=>{e('status').textContent=message;};
const enabled=window.top===window&&isSecureContext&&Boolean(navigator.usb)&&Boolean(crypto.subtle);
const profiles=await fetch('./models/mobile-profiles.json').then(r=>{
  if(!r.ok)throw Error('车型配置加载失败。');
  return r.json();
}).catch(error=>{status(error.message);return {};});
for(const {id,name} of models)if(Object.hasOwn(profiles,id))e('model').add(new Option(id==='sl03-app'?'深蓝 SL03':name,id));
const params=new URL(location.href).searchParams;
const model=params.get('model');
const sl03EarlyQueue=model==='sl03-app'&&params.get('sl03FilmTest')==='queue';
if(Object.hasOwn(profiles,model))e('model').value=model;
const profile=profiles[model];
const bridgeId=model==='sl03-app'&&isHandoffId(params.get('fromSl03'))?params.get('fromSl03'):null;
let bridgeError='';
async function prepareFromStudio(id){
  const key='local-usb:sl03-app:'+id;
  const cached=await readMobile(key);
  if(cached)return cached;
  e('back').href='./?model=sl03';
  status('正在按手机模型准备 SL03 车衣，请保持网页打开。');
  const frame=document.createElement('iframe');
  frame.className='sl03-package-frame';
  frame.title='SL03 后台打包';
  frame.tabIndex=-1;
  frame.setAttribute('aria-hidden','true');
  await new Promise((resolve,reject)=>{
    function finish(error){
      clearTimeout(timer);
      window.removeEventListener('message',receive);
      frame.remove();
      if(error)reject(Error(error));else resolve();
    }
    function receive(event){
      if(event.origin!==location.origin||event.source!==frame.contentWindow||
         event.data?.kind!=='sl03-wrap-prepared'||event.data.id!==id)return;
      finish(typeof event.data.error==='string'?event.data.error:null);
    }
    const timer=setTimeout(()=>finish('准备车衣超时。请返回工作室重试。'),150000);
    window.addEventListener('message',receive);
    frame.src='./?'+new URLSearchParams({model:'sl03-app',fromSl03:id,prepareSl03:'1'});
    document.body.append(frame);
  });
  return readMobile(key);
}
const draft=bridgeId
  ?await prepareFromStudio(bridgeId).catch(error=>{bridgeError=error.message;return null;})
  :profile?.localLayout&&params.get('offline')===model
    ?await readMobile('local-usb:'+model).catch(()=>null):null;
if(bridgeId&&!draft&&!bridgeError)bridgeError='未能准备车衣。请返回工作室重试。';
const activeDraft=draft?.modelId===model&&draft.layout?.startsWith(profile.localLayout+':')
  &&draft.projection instanceof Float32Array?draft:null;
let structure,overlayStructure,session,workflow,adapterModule,busy=false,worker,ready=false,delivery;
const revisions=profile?[profile,...(profile.variants??[]).map(v=>({...profile,...v}))]:[];
async function loadStructure(profile,overlay=false){
  const sha=overlay?(sl03EarlyQueue?profile.factoryEarlyQueueStructureSha256:profile.factoryOverlayStructureSha256):activeDraft.glassFilm?profile.glassStructureSha256:profile.structureSha256;
  if(!/^[a-f0-9]{64}$/.test(sha))throw Error('该车型暂不支持自动适配。');
  const response=await fetch('./mobile-local/structures/'+model+'-'+sha.slice(0,12)+'.bin');
  if(!response.ok)throw Error('无法加载车型结构规则。');
  const bytes=await response.blob();
  if(bytes.size>8*1024*1024||await digest(bytes)!==sha)throw Error('车型结构规则校验失败。');
  const stream=bytes.stream().pipeThrough(new DecompressionStream('gzip'));
  const plan=await new Response(stream).json();
  if(plan?.format!=='deepal-stock-structure-v1'||Boolean(plan.factoryOverlay)!==overlay||plan.manifest?.modelId!==model
    ||plan.manifest?.stockSha256!==profile.sha256||!projectionHash(plan,activeDraft.layout)
    ||activeDraft.projection.length!==2*plan.cornerCount)throw Error('当前设计与已支持的原版结构不匹配。');
  return plan;
}
e('compatibility').textContent=enabled?'USB 调试授权只在手机上确认。':'请在电脑 Chrome 或 Edge 的 HTTPS 页面中打开此工具。';
e('offline-build-area').hidden=!activeDraft;
if(activeDraft?.glassFilm)e('design-scope').textContent='L06 将保留原玻璃，在后侧窗、后挡和天幕上叠加所选图案。设计与备份只保存在本机。';
e('paint-row').hidden=model!=='s7';
if(profile?.keepMaterialSlots){
  e('keep-paint').checked=false;
  e('keep-paint').closest('label').hidden=!profile.factoryOverlayStructureSha256;
  e('device-note').textContent='SL03 普通模式未贴图处使用工作室底色。保留原厂车漆与贴图分区已通过真机测试。仅适配支持的模型版本。';
  if(sl03EarlyQueue)e('device-note').textContent='当前为 SL03 保留原漆画质测试：勾选保留原厂车漆才使用测试渲染。未勾选仍走普通模式。';
  e('keep-paint-note').textContent='保留原厂车漆：原厂材质不变，只有有图案的地方叠加透明贴膜。';
}
e('device-note').hidden=!activeDraft||model==='s7';
if(model==='l06')e('device-note').textContent='L06 已在小米 15 验证玻璃贴图。仅适配支持的模型版本。';
e('recovery').open=!activeDraft;
if(bridgeError)status(bridgeError);
else if(!activeDraft&&Object.keys(profiles).length)status('这里只提供原版恢复和备份。要替换车衣，请回工作室打开设计，再点「替换 App 车衣」。');
if(activeDraft){
  e('structure-hint').textContent='正在准备车型结构规则。';
  Promise.all(revisions.map(p=>loadStructure(p))).then(plan=>{
    structure=plan;
    e('structure-hint').textContent='已准备自动适配，无需选择或上传文件。';
    refresh();
  }).catch(error=>{
    e('structure-hint').textContent=error.message+' 未改动手机，可以刷新网页后重试。';
    refresh();
  });
  if(profile?.factoryOverlayStructureSha256){
    Promise.all(revisions.map(p=>loadStructure(p,true))).then(plans=>{
      overlayStructure=plans;refresh();
    }).catch(()=>{
      e('keep-paint-note').textContent='未能加载保留原漆的适配规则，普通替换仍可使用。';
      refresh();
    });
  }
  if(params.get('film')&&/^\d{1,3}$/.test(params.get('film')))e('offline-film').value=params.get('film');
  if(params.get('paint')&&/^\d{1,3}$/.test(params.get('paint')))e('offline-paint').value=params.get('paint');
  worker=new Worker('./mobile-local/worker.js',{type:'module'});
  worker.onmessage=({data})=>{
    if(data.ready){ready=true;refresh();return;}
    const receive=delivery;delivery=undefined;
    if(data.error)receive?.reject(Error(data.error));else receive?.resolve(data);
  };
  worker.onerror=()=>{
    ready=false;const receive=delivery;delivery=undefined;
    if(receive)receive.reject(Error('本地打包失败，请刷新网页后重试。'));
    else status('本地打包模块加载失败，请刷新网页后重试。');
    refresh();
  };
}

function refresh(){
  const selected=e('model').value;
  e('back').href=selected?'./?model='+encodeURIComponent(selected==='sl03-app'?'sl03':selected):'./';
  e('model').disabled=busy||Boolean(session)||Boolean(activeDraft)||!selected;
  e('connect').disabled=busy||Boolean(session)||!adapterModule||!selected;
  e('disconnect').disabled=busy||!session;
  for(const action of ['restore','export','save-phone-backup'])e(action).disabled=busy||!workflow;
  e('reset-cache').disabled=busy||!workflow||!session?.resetCache;
  e('undo-reset').disabled=busy||!workflow||!session?.replace;
  for(const input of ['offline-film','offline-paint'])e(input).disabled=busy;
  e('keep-paint').disabled=busy||Boolean(profile?.factoryOverlayStructureSha256&&!overlayStructure);
  e('apply').disabled=busy||!workflow||!ready||!activeDraft||!structure||
    Boolean(profile?.factoryOverlayStructureSha256&&e('keep-paint').checked&&!overlayStructure);
}
e('model').onchange=refresh;
e('keep-paint').onchange=refresh;

let db;
function openBackupDB(){
  if(db)return db;
  db=new Promise((resolve,reject)=>{
    const req=indexedDB.open('deepal-usb-local-backups',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('models');
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(Error('本地备份数据库被另一标签页占用。'));
  }).catch(error=>{db=undefined;throw error;});
  return db;
}
async function backupTransaction(mode,operation){
  const database=await openBackupDB();
  return new Promise((resolve,reject)=>{
    const txn=database.transaction('models',mode,{durability:'strict'});
    const request=operation(txn.objectStore('models'));
    txn.oncomplete=()=>resolve(request.result);
    txn.onabort=()=>reject(txn.error??Error('无法保存本地备份。'));
  });
}
const backups={get:key=>backupTransaction('readonly',s=>s.get(key)),
  set:(key,value)=>backupTransaction('readwrite',s=>s.put(value,key))};
async function run(action){
  if(busy)return;
  busy=true;refresh();
  try{await action();}catch(error){status(error.message??'操作失败，请重试。');}
  finally{busy=false;refresh();}
}
if(enabled){
  try{adapterModule=await import('./mobile-usb-tango.js');}
  catch{status('网页 USB 模块加载失败，请刷新网页。');}
}
refresh();
e('connect').onclick=()=>run(async()=>{
  status('请选择手机，并在安卓屏幕上确认 USB 调试。');
  const connected=await adapterModule.requestUsb();
  if(!connected){status('没有选择设备。');return;}
  try{
    const deviceKey=await digest(new Blob([connected.serial]));
    workflow=createWorkflow({adapter:connected,profiles,backups,deviceKey});
    session=connected;
    connected.disconnected.then(()=>{
      if(session!==connected)return;
      session=workflow=undefined;refresh();status('手机已断开。');
    },()=>{});
    try{
      const state=await workflow.inspect(e('model').value);
      if(state==='previous'){
        status(activeDraft?'已识别已验证的旧车衣。可以直接换新，无需先恢复原版。':'已识别已验证的旧车衣。可恢复，也可回编辑器直接换新。');
      }else if(state==='empty'){
        e('recovery').open=true;
        status('模型已清空。请重开深蓝 App 到「爱车」下载原版，或撤销上次清空。');
      }else if(state==='unrecognized'){
        e('recovery').open=true;
        status('未识别当前缓存。可点下方「备份并清空缓存，重下原版」，再重开深蓝 App 下载原版。未改动手机。');
      }else status(activeDraft?'已连接。已识别原版缓存，可以替换。':'已连接。可以恢复原版或下载备份。');
    }catch(error){status(error.message??'未识别车型缓存。');}
  }catch(error){await connected.close();throw error;}
});
e('disconnect').onclick=()=>run(async()=>{
  const connected=session;
  session=workflow=undefined;
  await connected.close();
  status('已断开。');
});
e('apply').onclick=()=>run(async()=>{
  if(!workflow||!activeDraft||!ready||!structure)return;
  const brightness=Number(e('offline-film').value),paintBrightness=model==='s7'?Number(e('offline-paint').value):100;
  if(![brightness,paintBrightness].every(x=>Number.isInteger(x)&&x>=5&&x<=250))throw Error('亮度请输入 5%–250% 的整数。');
  if(!confirm('确认替换所选车型的车衣？原版会先备份。若已识别旧车衣，会用原版备份生成新包并直接换新，不必先恢复。写入时会关闭深蓝 App。'))return;
  const activeWorkflow=workflow;
  const overlay=Boolean(profile.factoryOverlayStructureSha256&&e('keep-paint').checked);
  if(overlay&&!overlayStructure)throw Error('保留原漆规则还未准备好，未写入手机。');
  status('正在校验原版缓存或手机或浏览器中的原版备份。');
  const stock=await activeWorkflow.exportStock(model);
  const hash=await digest(stock);
  const revision=revisions.findIndex(p=>p.sha256===hash);
  if(revision<0)throw Error('原版版本不匹配，未写入手机。');
  status('正在此电脑上生成车衣，请保持手机连接。');
  const data=await new Promise((resolve,reject)=>{
    delivery={resolve,reject};
    worker.postMessage({kind:'stock-recipe',stock,keepPaint:!profile.keepMaterialSlots&&e('keep-paint').checked,recipe:(overlay?overlayStructure:structure)[revision],draft:activeDraft,profile:revisions[revision],brightness,paintBrightness});
  });
  if(workflow!==activeWorkflow)throw Error('生成期间手机已断开，未写入。请重新连接后重试。');
  status('正在备份原版、写入车衣并校验。');
  await activeWorkflow.apply(model,data.manifest,new Blob([data.bundle]));
  status('缓存已写入并通过校验。请重新打开深蓝 App 查看。');
});
e('reset-cache').onclick=()=>run(async()=>{
  if(!workflow||!session?.resetCache)return;
  const id=e('model').value;
  const label=e('model').selectedOptions[0]?.textContent??'当前车型';
  if(!confirm('先备份「'+label+'」的当前模型，再清空该文件的内容？不删文件，不影响其它车型。App 会关闭，请重新打开「爱车」下载原版；下载失败可从本浏览器撤销。'))return;
  status('正在保存并校验当前模型的备份，然后清空模型内容。');
  const result=await workflow.resetCache(id);
  status((result.unchanged?'当前车型缓存已经为空或不存在。':'当前模型已备份，文件内容已清空。')+
    '请重开深蓝 App 到「爱车」下载原版。下载失败且文件仍为空时，可点「撤销上次清空」。');
});
e('undo-reset').onclick=()=>run(async()=>{
  if(!workflow||!confirm('把本浏览器保存的旧模型恢复到当前空缓存？若 App 已重新下载，网页不会覆盖。'))return;
  await workflow.undoReset(e('model').value);
  status('已恢复清空前的模型并校验通过。请重开深蓝 App。');
});
e('restore').onclick=()=>run(async()=>{
  if(!workflow||!confirm('恢复所选车型的原版缓存？写入时会关闭深蓝 App。'))return;
  status('正在校验并恢复原版。');
  const result=await workflow.restore(e('model').value);
  status(result.unchanged?'手机已是原版，无需写入。':'原版已恢复并通过校验。');
});
e('save-phone-backup').onclick=()=>run(async()=>{
  if(!workflow)return;
  status('正在校验并保存原版备份，不改动车衣。');
  await workflow.saveToPhone(e('model').value);
  status('原版备份已保存到手机。可以断开，并在正式站或其他浏览器继续。');
});
e('export').onclick=()=>run(async()=>{
  const id=e('model').value;
  const blob=await workflow.exportStock(id);
  const href=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=href;link.download=id+'-original.bundle';link.click();
  setTimeout(()=>URL.revokeObjectURL(href),30000);
  status('原版备份已校验并开始下载。');
});
