import {projectionHash} from './mobile-local/projection-hash.js';
import cacheOutlines from './mobile-local/cache-outlines.js';
import {S07_DONOR_SHA,isS7CrossTargetSha} from './mobile-local/s07-on-s7.js';
import {models} from './models/catalog.js';
import {createWorkflow,digest} from './mobile-usb-core.js';
import {readMobile} from './mobile-storage.js';
import {isHandoffId} from './sl03-app-handoff.js';
import {COVERAGE_VERSION} from './mobile-local/coverage-audit.js';

import {createUsbDiagnostics} from './mobile-usb-diagnostics.js';
import {collectAllCaches} from './mobile-cache-diagnostic.js';
import {prepareTopView,commitTopView} from './topview-cache.js';
import {topSupported,topResource,automaticTopKey} from './topview-models.js';
let lastApplied=null,lastAppliedDevice=null;
const e=id=>document.getElementById(id);
const diagnostics=createUsbDiagnostics({version:document.querySelector('[data-release-stamp]')?.dateTime});
e('download-usb-diagnostics').onclick=()=>{
  const data=JSON.stringify(diagnostics.exportReport(),null,2)+'\n';
  const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download='deepal-usb-diagnostic-'+new Date().toISOString().slice(0,19).replace(/:/g,'-')+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
};
const status=message=>{e('status').textContent=message;};
const enabled=window.top===window&&isSecureContext&&Boolean(navigator.usb)&&Boolean(crypto.subtle);
const profiles=await fetch('./models/mobile-profiles.json').then(r=>{
  if(!r.ok)throw Error('车型配置加载失败。');
  return r.json();
}).catch(error=>{status(error.message);return {};});
for(const {id,name} of models)if(Object.prototype.hasOwnProperty.call(profiles,id))e('model').add(new Option(id==='sl03-app'?'深蓝 SL03':name,id));
const params=new URL(location.href).searchParams;
const model=params.get('model');
if(Object.prototype.hasOwnProperty.call(profiles,model))e('model').value=model;
const profile=profiles[model];
const bridgeId=model==='sl03-app'&&isHandoffId(params.get('fromSl03'))?params.get('fromSl03'):null;
let bridgeError='';
async function prepareFromStudio(id){
  const key='local-usb:sl03-app:'+id;
  const cached=await readMobile(key);
  if(cached?.coverageVersion===COVERAGE_VERSION&&!cached.finishes)return cached;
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
  &&draft.projection instanceof Float32Array&&draft.coverageVersion===COVERAGE_VERSION&&!draft.finishes?draft:null;
const targetControl=e('s07-target');
const crossAvailable=Boolean(targetControl&&model==='s07'&&activeDraft);
if(targetControl)targetControl.value='s07';
window.addEventListener('pageshow',event=>{if(event.persisted&&crossAvailable&&!busy){
  e('s07-target').value='s07';refresh();if(workflow)run(inspectCache);
}});
const crossTarget=()=>crossAvailable&&targetControl.value==='s7';
const candidateControl=e('cache-candidate');
let cacheChoices=[];
const liveOutlines=new WeakMap();
let previewTimer,previewJob,previewUsb;
const canReadOutline=c=>typeof c.observed==='string'&&c.state!=='empty'&&c.state!=='unavailable';
const outlineWorkerURL=new URL('./mobile-local/outline-worker.js',import.meta.url);
function extractOutline(blob){
  return new Promise(resolve=>{
    let worker,timer;
    const done=path=>{clearTimeout(timer);worker?.terminate();resolve(typeof path==='string'?path:null);};
    try{
      worker=new Worker(outlineWorkerURL,{type:'module'});
      worker.onmessage=event=>done(event.data?.path);
      worker.onerror=()=>done(null);
      timer=setTimeout(()=>done(null),10000);
      worker.postMessage({blob});
    }catch{done(null);}
  });
}
function scheduleOutline(){
  if(!candidateControl||!workflow||busy||previewJob||previewTimer||!navigator.onLine)return;
  const pending=c=>canReadOutline(c)&&!liveOutlines.has(c);
  const highlighted=cacheChoices.find(c=>candidateKey(c)===candidateControl.value);
  const entry=highlighted&&pending(highlighted)?highlighted:cacheChoices.find(pending);
  if(!entry)return;
  previewTimer=setTimeout(()=>{
    previewTimer=undefined;
    if(!workflow||busy||!cacheChoices.includes(entry)||!navigator.onLine){scheduleOutline();return;}
    // Reconsider priority after the delay so a click travels before background reads.
    const active=cacheChoices.find(c=>candidateKey(c)===candidateControl.value&&pending(c))??entry;
    const flow=workflow,id=selectedTarget();
    liveOutlines.set(active,{pending:true});
    previewJob=(async()=>{
      let path=null;
      try{
        const reading=flow.readCandidateOutline(id,active);
        previewUsb=reading;
        let blob;
        try{blob=await reading;}finally{if(previewUsb===reading)previewUsb=undefined;}
        if(flow===workflow&&navigator.onLine)path=await extractOutline(blob);
      }catch{}
      liveOutlines.set(active,{path});
      if(flow===workflow&&cacheChoices.includes(active)){
        const button=[...e('cache-outlines').querySelectorAll('button')].find(b=>b.dataset.cacheKey===candidateKey(active));
        if(button)paintOutline(button.lastElementChild,active,cacheOutlines);
      }
    })().finally(()=>{previewJob=undefined;scheduleOutline();});
  },180);
}
window.addEventListener('online',scheduleOutline);
const candidateKey=c=>c.cache+':'+c.version;
const usable=c=>Boolean(c?.stockSha)&&['stock','previous'].includes(c.state)&&(!crossTarget()||isS7CrossTargetSha(c.stockSha));
const canExportCurrent=c=>Boolean(c?.observed)&&
  (c.state==='unrecognized'||(crossTarget()&&!usable(c)&&['stock','previous','trial'].includes(c.state)));
const selectable=c=>Boolean(c)&&(usable(c)||canExportCurrent(c)||(!crossTarget()&&['empty','trial'].includes(c.state)));
const chosenCache=()=>candidateControl?cacheChoices.find(c=>candidateKey(c)===candidateControl.value&&selectable(c)):undefined;
const selectedTarget=()=>crossTarget()?'s7':e('model').value;
let topChoices=[],topChoiceModel='',topChoiceChecked='',topChoiceArchiveSha='',topChoiceManual=false,topOriginalURL;
const chosenTopKey=()=>topChoiceModel===selectedTarget()&&topChoices.includes(e('topview-candidate').value)&&topChoiceChecked===e('topview-candidate').value?e('topview-candidate').value:'';
function clearTopPreview(){
  topChoiceChecked='';topChoiceArchiveSha='';
  if(topOriginalURL)URL.revokeObjectURL(topOriginalURL);
  topOriginalURL=undefined;e('topview-original-img').removeAttribute('src');e('topview-original-preview').hidden=true;
}
async function showTopPreview(){
  clearTopPreview();
  const adapter=session,model=selectedTarget(),key=e('topview-candidate').value,note=e('topview-candidate-note');
  if(!adapter||!topChoices.includes(key)||topChoiceModel!==model){note.textContent='请选择对应车辆的原图资源。';return;}
  try{
    const p=await prepareTopView(adapter,model,null,key);
    if(session!==adapter||model!==selectedTarget()||key!==e('topview-candidate').value)return;
    topOriginalURL=URL.createObjectURL(p.original);e('topview-original-img').src=topOriginalURL;
    await e('topview-original-img').decode();
    if(session!==adapter||model!==selectedTarget()||key!==e('topview-candidate').value)return;
    e('topview-original-preview').hidden=false;topChoiceChecked=key;topChoiceArchiveSha=p.archiveSha;
    note.textContent='已校验原始资源 ZIP。请确认下方原车图对应所选车型和颜色，再进行替换。';
  }catch(error){note.textContent='俯视图资源未通过校验：'+error.message;}
}
async function scanTopViews(){
  const adapter=session,model=selectedTarget(),select=e('topview-candidate'),note=e('topview-candidate-note');
  const previous=topChoiceModel===model&&topChoiceManual?select.value:'';
  topChoices=[];topChoiceModel=model;topChoiceManual=false;clearTopPreview();
  select.replaceChildren(new Option('请选择俯视原图',''));
  if(!adapter?.listTopViews||!topSupported(model))return;
  note.textContent='正在查找二维车图资源…';
  try{
    const keys=await adapter.listTopViews(model);
    if(session!==adapter||selectedTarget()!==model)return;
    topChoices=keys;
    for(const key of keys){const r=topResource(model,key);select.add(new Option((r.code??'旧版颜色缓存')+' · '+r.name.replace(/--[0-9]+$/,''),key));}
    topChoiceManual=keys.includes(previous);select.value=topChoiceManual?previous:automaticTopKey(model,keys);
    if(select.value)await showTopPreview();
    else note.textContent=keys.length?'请选择与当前车辆一致的车型/颜色资源；选中后显示原图，避免误换。':'未找到此车型的俯视图。请先打开 App 远程视频页下载资源，再重新查找。';
  }catch(error){note.textContent='查找俯视图失败：'+error.message;}
}

async function confirmedTopPlan(adapter,model,newPng=null){
  const key=chosenTopKey(),archiveSha=topChoiceArchiveSha;
  if(!key||!archiveSha)throw Error('请选择并预览俯视资源。');
  const plan=await prepareTopView(adapter,model,newPng,key);
  if(plan.archiveSha!==archiveSha||session!==adapter||chosenTopKey()!==key)throw Error('原始俯视资源已变化，请重新查找并核对。');
  return plan;
}
const crossLabel=()=>crossTarget()?'手机里的 S7':e('model').selectedOptions[0]?.textContent??'所选车型';
if(draft&&!activeDraft&&!bridgeError)bridgeError=draft.finishes?
  '这份草稿使用 SL03 的旧分区质感打包，请回工作室重新准备，以免机盖或前杠丢图。':
  '这份车衣来自旧版，请回工作室重新准备，再连接手机替换。';
if(activeDraft?.customPaint||activeDraft?.finishes)e('keep-paint').checked=false;
let structure,overlayStructure,session,workflow,adapterModule,busy=false,worker,ready=false,delivery;
const progressGroups=['读取原版','生成车衣','备份原版','写入车衣','校验结果'];
const parts={
  stock:[0,'定位并核验原版缓存或备份'], 'stock-read':[0,'从手机读取原版'],
  'backup-read':[0,'从手机读取原版备份'],
  structure:[1,'重建车型结构'], coverage:[1,'检查分区图案和底色'],
  atlas:[1,'调节亮度、合成车衣和玻璃贴图'], mips:[1,'生成贴图清晰度层级'],
  package:[1,'封装并计算车衣包校验值'],
  backup:[2,'读取现有缓存并保存可恢复的原版'], 'cache-read':[2,'读取写入前的缓存'],
  'backup-send':[2,'将原版备份传到手机'], 'backup-check':[2,'校验手机上的原版备份'],
  write:[3,'准备写入新车衣'], 'stage-old':[3,'传输回退副本到手机暂存区'],
  'stage-new':[3,'传输新车衣到手机暂存区'], 'stage-check':[3,'校验手机暂存文件'],
  commit:[3,'将已验证的新文件写入 App 缓存'], verify:[4,'回读并核验手机缓存校验值']
};
let showingReplace=false;
const formatBytes=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.round(n/1024)+' KB';
function replaceProgress(part,{done,total,unit,label,backupPass}={}){
  diagnostics.progress(part,{done,total,unit,backupPass});
  if(!showingReplace||!Object.prototype.hasOwnProperty.call(parts,part))return;
  const [stage,caption]=parts[part];
  const box=e('replace-progress'), bar=e('replace-current');
  const newPart=box.dataset.part!==part||box.dataset.state!=='running';
  box.hidden=false;box.dataset.state='running';box.dataset.part=part;
  e('replace-stage').textContent=progressGroups[stage];
  e('replace-steps').textContent=(stage+1)+' / '+progressGroups.length;
  e('replace-overall').value=stage;
  e('replace-detail').textContent=caption+(label?'：'+label:'');
  if(newPart)status(caption+'。请保持手机连接。');
  if(Number.isFinite(total)&&total>0&&Number.isFinite(done)){
    bar.max=total;bar.value=done;
    const pct=done>=total?100:Math.floor(100*done/total);
    e('replace-count').textContent=unit==='bytes'
      ?formatBytes(done)+' / '+formatBytes(total)+' · '+pct+'%'
      :done+' / '+total+(unit?' '+unit:'');
  }else{
    bar.removeAttribute('value');
    e('replace-count').textContent=unit==='bytes'&&Number.isFinite(done)?'已传输 '+formatBytes(done):'';
  }
}
function endReplace(ok){
  if(!showingReplace)return;
  showingReplace=false;
  const box=e('replace-progress');box.dataset.state=ok?'done':'failed';
  const bar=e('replace-current');
  if(ok){
    e('replace-overall').value=progressGroups.length;
    e('replace-stage').textContent='替换完成';e('replace-steps').textContent='100%';
    e('replace-detail').textContent='已通过写入后校验';e('replace-count').textContent='';bar.value=bar.max;
  }else{
    e('replace-steps').textContent='未完成';
    if(!bar.hasAttribute('value'))bar.value=0;
  }
}
const revisions=profile?[profile,...(profile.variants??[]).map(v=>({...profile,...v}))]:[];
async function loadStructure(profile,overlay=false){
  const layouts=activeDraft.finishes?profile.finishLayouts:profile;
  if(!layouts)return null;
  const sha=overlay
    ?(activeDraft.glassFilm?layouts.factoryGlassOverlayStructureSha256:layouts.factoryOverlayStructureSha256)
    :(activeDraft.glassFilm?layouts.glassStructureSha256:layouts.structureSha256);
  if(!/^[a-f0-9]{64}$/.test(sha))return null;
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
if(activeDraft?.glassFilm)e('design-scope').textContent='保留原玻璃，在选中的侧窗、后挡或天幕上叠加图案。设计与备份只保存在本机。';
const finishNotice='你设置的 SL03 质感只在工作室预览，本次不写入 App。图案、支持的玻璃和底色照常写入。';
if(activeDraft?.finishPreviewOnly)e('design-scope').textContent+=' '+finishNotice;
e('paint-row').hidden=model!=='s7';
if(profile?.keepMaterialSlots){
  e('keep-paint').checked=false;
  e('device-note').textContent='SL03 普通模式未贴图处使用工作室底色。保留原厂车漆与贴图分区已通过真机测试。仅适配支持的模型版本。';
  e('keep-paint-note').textContent='勾选后保留原厂车漆，图案和分区底色作为独立贴膜叠加。';
}
e('device-note').hidden=!activeDraft||model==='s7';
if(activeDraft?.glassFilm){
  e('device-note').hidden=false;
  e('device-note').textContent=model==='sl03-app'?'玻璃图案与车身图案可同时替换。取消保留原厂车漆时，未贴图的车身会使用工作室底色。':'玻璃贴膜仅适配已匹配的缓存版本，请在替换后检查 App 显示效果。';
  if(model==='s7')e('device-note').textContent='S7 玻璃贴膜支持新版分体车身缓存。旧版仅支持车漆，检测到不匹配时会停止写入。';
}
e('recovery').open=!activeDraft;
if(bridgeError)status(bridgeError);
else if(!activeDraft&&Object.keys(profiles).length)status('这里只提供原版恢复和备份。要替换车衣，请回工作室打开设计，再点「替换 App 车衣」。');
if(activeDraft){
  e('structure-hint').textContent='正在准备车型结构规则。';
  Promise.all(revisions.map(p=>loadStructure(p).catch(()=>null))).then(plan=>{
    if(!plan.some(Boolean))throw Error("车型结构方案未通过校验。");
    structure=plan;
    e('structure-hint').textContent='已准备自动适配，无需选择或上传文件。';
    refresh();
  }).catch(error=>{
    e('structure-hint').textContent=error.message+' 未改动手机，可以刷新网页后重试。';
    refresh();
  });
  if(profile?.factoryOverlayStructureSha256){
    Promise.all(revisions.map(p=>loadStructure(p,true).catch(()=>null))).then(plans=>{
      if(!plans.some(Boolean))throw Error("保留原漆方案未通过校验。");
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
    if(data.progress){if(delivery)replaceProgress(data.progress.part,data.progress);return;}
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
  e('sl03-power-row').hidden=e('model').value!=='sl03-app';
  e('sl03-power').disabled=busy;
  if(candidateControl){
    e('cache-candidate-row').hidden=!workflow;
    candidateControl.disabled=busy||!workflow||!cacheChoices.some(selectable);
    e('cache-candidate-refresh').disabled=busy||!workflow;
  }
  if(targetControl){
    e('s07-target-row').hidden=!crossAvailable;
    targetControl.disabled=busy;
    e('s07-donor-row').hidden=!crossTarget();
    e('s07-donor').disabled=busy||!crossTarget();
  }
  const selected=e('model').value;
  e('back').href=selected==='sl03-app'?(bridgeId?'./?model=sl03&year=2022':'./?model=sl03&year=2023'):selected?'./?model='+encodeURIComponent(selected):'./';
  e('model').disabled=busy||Boolean(session)||Boolean(activeDraft)||!selected;
  e('connect').disabled=busy||Boolean(session)||!adapterModule||!selected;
  e('retry-usb').disabled=e('connect').disabled;
  e('disconnect').disabled=busy||!session;
  e('download-all-caches').disabled=busy||!session?.listDiagnosticCaches||!session?.readDiagnosticCache;
  const topEligible=topSupported(selectedTarget()),topReady=topEligible&&activeDraft?.topView instanceof Blob&&chosenCache()?.state!=='unrecognized';
  e('topview-option').hidden=!topEligible||!activeDraft;
  e('sync-topview').disabled=busy||!topReady||Boolean(session&&!session.listTopViews);
  e('topview-note').textContent=chosenCache()?.state==='unrecognized'?'未验证模型试换仅修改 3D 缓存，俯视图不联动。':!topReady?'未生成俯视预览，请返回工作室重新准备；不影响 3D 模型替换。':'使用当前工作室的透明俯视效果图。只写入已识别并选定的本车型二维资源；原始 ZIP 保留，随时可恢复。俯视图跟随工作室预览颜色，不受手机亮度设置影响。';
  e('topview-selection').hidden=!topEligible||!session?.listTopViews;
  e('topview-candidate').disabled=busy||!session?.listTopViews||!topChoices.length;
  e('refresh-topview').disabled=busy||!session?.listTopViews;
  e('topview-recovery').hidden=!topEligible;
  e('restore-topview').disabled=busy||!session?.listTopViews||!chosenTopKey();
  const chosen=chosenCache(), missingChoice=Boolean(candidateControl)&&!usable(chosen);
  for(const action of ['restore','export','save-phone-backup'])e(action).disabled=busy||!workflow||missingChoice;
  const rawExport=canExportCurrent(chosen);
  e('raw-cache-export').hidden=!rawExport;
  e('export-current').disabled=busy||!workflow||!rawExport;
  const trial=Boolean(!crossTarget()&&chosen?.state==='unrecognized'&&rawExport&&activeDraft);
  const trialPaint=Boolean(e('keep-paint').checked&&!profile?.keepMaterialSlots);
  const canRecoverTrial=Boolean(chosen?.state==='trial'&&!crossTarget());
  e('trial-controls').hidden=!trial;
  e('trial-hint').textContent=trialPaint?'试换暂不支持该车型的保留原漆模式。请取消勾选后检查结构；未贴图区域会使用工作室底色。':
    '原版指纹未登记。仅在同车型结构重建及备份校验通过后写入；如需回退，请用同一浏览器、同一站点恢复试换前的缓存。';
  e('try-replace').disabled=busy||!workflow||!ready||!structure||!trial||trialPaint||
    Boolean(profile?.factoryOverlayStructureSha256&&e('keep-paint').checked&&!overlayStructure);
  e('trial-recovery').hidden=!canRecoverTrial;
  e('restore-trial').disabled=busy||!workflow||!canRecoverTrial;
  e('reset-cache').disabled=busy||!workflow||!session?.resetCache||crossTarget()||canRecoverTrial||
    Boolean(candidateControl)&&(!chosen||chosen.state==='empty');
  e('undo-reset').disabled=busy||!workflow||!session?.replace||crossTarget()||
    Boolean(candidateControl)&&chosen?.state!=='empty';
  if(candidateControl)for(const button of e('cache-outlines').querySelectorAll('button')){
    const entry=cacheChoices.find(c=>candidateKey(c)===button.dataset.cacheKey);
    button.disabled=busy||!workflow||!selectable(entry);
    button.setAttribute('aria-pressed',String(candidateControl.value===button.dataset.cacheKey));
  }
  for(const input of ['offline-film','offline-paint'])e(input).disabled=busy;
  e('keep-paint').disabled=busy||Boolean(profile?.factoryOverlayStructureSha256&&!overlayStructure);
  e('apply').disabled=busy||!workflow||!ready||!activeDraft||!structure||missingChoice||
    Boolean(profile?.factoryOverlayStructureSha256&&e('keep-paint').checked&&!overlayStructure);
  scheduleOutline();
}
e('model').onchange=refresh;
if(targetControl)targetControl.onchange=()=>{refresh();if(workflow)run(inspectSelectedTarget);};
if(candidateControl){
  candidateControl.onchange=()=>{refresh();if(workflow&&chosenCache())run(inspectCache);};
  e('cache-candidate-refresh').onclick=()=>run(inspectSelectedTarget);
}
e('sl03-power').onchange=()=>{if(workflow)run(inspectSelectedTarget);};
e('keep-paint').onchange=refresh;
e('topview-candidate').onchange=()=>{topChoiceManual=true;run(showTopPreview);};
e('refresh-topview').onclick=()=>run(scanTopViews);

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
async function run(action,operation){
  if(busy)return;
  if(operation)diagnostics.begin(operation,{model:selectedTarget(),power:e('sl03-power').value,keepPaint:e('keep-paint').checked});
  busy=true;refresh();
  try{if(previewUsb)await previewUsb.catch(()=>{});await action();if(operation)diagnostics.finish('ok');}catch(error){if(operation)diagnostics.finish('error',error);endReplace(false);status(error.message??'操作失败，请重试。');}
  finally{busy=false;refresh();}
}
if(enabled){
  try{adapterModule=await import('./mobile-usb-tango.js');}
  catch{status('网页 USB 模块加载失败，请刷新网页。');}
}
refresh();
const candidateStateText={stock:'已校验原版',previous:'已校验备份，可换新',empty:'缓存为空',unrecognized:'未通过校验',trial:'已试换，可恢复试换前缓存',unavailable:'无法读取'};
const candidateTitle=c=>(c.base==='sl03_2025'?'SL03 纯电':c.base==='sl03'?'SL03 增程':c.base.toUpperCase())+
  (c.cache!==c.base?' · '+c.cache.toUpperCase():'')+' · '+c.version.slice(0,4)+'…'+c.version.slice(-6);
const candidateInfo=c=>usable(c)?candidateStateText[c.state]+' '+c.stockSha.slice(0,8):
    crossTarget()&&canExportCurrent(c)?'未通过跨车型校验，仅可下载当前缓存':
    candidateStateText[c.state]+(canExportCurrent(c)?(activeDraft?'，可下载或检查结构并试换':'，可下载当前缓存'):c.state==='empty'&&selectable(c)?'，仅恢复操作':'');
function updateCandidateState(state,stockSha){
  const choice=chosenCache();
  if(!choice)return;
  choice.state=state;
  if(stockSha!==undefined)choice.stockSha=stockSha;
  const option=candidateControl.selectedOptions[0];
  if(option)option.textContent=candidateTitle(choice)+'（'+candidateInfo(choice)+'）';
  renderOutlineCards(cacheChoices,cacheOutlines);
}
function paintOutline(slot,c,outlines){
  slot.replaceChildren();
  const live=liveOutlines.get(c);
  const pathData=live?.path??(c.stockSha&&outlines?.[c.stockSha]);
  if(typeof pathData==='string'&&pathData.length<4800&&/^M[0-9 ,LZ]+$/.test(pathData)){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 224 96');svg.setAttribute('role','img');
    svg.setAttribute('aria-label',live?.path?'刚从手机缓存提取的侧面轮廓':'对应原版缓存的侧面轮廓');
    path.setAttribute('d',pathData);svg.append(path);slot.append(svg);
  }else{
    const hint=document.createElement('small');
    hint.textContent=live&&!live.pending||!canReadOutline(c)?'暂无缓存轮廓':'等待提取轮廓…';
    slot.append(hint);
  }
}
function renderOutlineCards(found,outlines){
  const box=e('cache-outlines');
  box.replaceChildren();
  if(!found.length)return;
  for(const c of found){
    const button=document.createElement('button');
    button.type='button';
    button.dataset.cacheKey=candidateKey(c);
    const description=document.createElement('span');
    description.textContent=candidateTitle(c)+'（'+candidateInfo(c)+'）';
    button.append(description);
    const slot=document.createElement('span');
    button.append(slot);paintOutline(slot,c,outlines);
    button.onclick=()=>{
      if(!selectable(c)||busy)return;
      candidateControl.value=candidateKey(c);
      candidateControl.onchange();
    };
    box.append(button);
  }
  refresh();
}
async function inspectSelectedTarget(){
  await scanTopViews();
  if(!candidateControl)return inspectCache();
  const currentWorkflow=workflow,previous=candidateControl.value,id=selectedTarget();
  const note=e('cache-candidate-note');
  cacheChoices=[];e('cache-outlines').replaceChildren();
  candidateControl.replaceChildren(new Option('正在查找车型缓存…',''));
  note.textContent='正在读取并校验候选缓存，不会改动手机。';
  try{
    const found=await currentWorkflow.listCandidates(id);
    if(currentWorkflow!==workflow||id!==selectedTarget())return;
    cacheChoices=found;
    const choices=found.filter(selectable);
    candidateControl.replaceChildren(new Option('请选择车型缓存',''));
    for(const c of found){
      const option=new Option(candidateTitle(c)+'（'+candidateInfo(c)+'）',candidateKey(c));
      option.disabled=!selectable(c);
      candidateControl.add(option);
    }
    candidateControl.value=choices.some(c=>candidateKey(c)===previous)?previous:
      choices.length===1&&found.length===1?candidateKey(choices[0]):'';
    note.textContent=found.length?'找到 '+found.length+' 份，'+found.filter(usable).length+' 份已通过原版校验。'+(!crossTarget()&&activeDraft&&found.some(c=>c.state==='unrecognized')?'未登记缓存可手动检查结构并试换。':'')+'轮廓会逐份读取，优先选中项。':
      '未找到该车型缓存。请先在手机 App 打开对应车辆的「爱车」页，再点重新查找。';
    if(chosenCache())await inspectCache();
    else status(choices.length?'请选择对应的车型缓存。':'没有可替换的缓存，未改动手机。');
    if(currentWorkflow===workflow&&cacheChoices===found)renderOutlineCards(found,cacheOutlines);
  }catch(error){
    note.textContent=error.message??'未能查找缓存。';
    candidateControl.replaceChildren(new Option('无法列出缓存',''));
    throw error;
  }
}
async function inspectCache(){
  try{
    if(crossTarget()&&canExportCurrent(chosenCache())){
      e('recovery').open=true;
      status('这份 S7 缓存未通过跨车型校验，不能替换或恢复。可以只读下载当前文件供适配，未改动手机。');
      return;
    }
    const state=await workflow.inspect(selectedTarget());
    if(state==='previous'){
      status(activeDraft?'已识别已验证的旧车衣。可以直接换新，无需先恢复原版。':'已识别已验证的旧车衣。可恢复，也可回编辑器直接换新。');
    }else if(state==='empty'){
      e('recovery').open=true;
      status('模型已清空。请重开深蓝 App 到「爱车」下载原版，或撤销上次清空。');
    }else if(state==='trial'){
      e('recovery').open=true;
      status('已写入试换车衣。请打开 App 查看；需要回退时，点「恢复试换前的缓存」。');
    }else if(state==='unrecognized'){
      e('recovery').open=true;
      status(crossTarget()?'未识别 S7 缓存，不能用 S07 外观替换。未改动手机。':
        activeDraft?'原版指纹未登记。可以先下载当前缓存，或用「检查结构并试换」验证兼容性。未改动手机。':
        '未识别当前缓存。可先下载当前缓存备份；如果要让 App 重下原版，再选择「备份并清空缓存，重下原版」。未改动手机。');
    }else status(activeDraft?'已连接。已识别原版缓存，可以替换。':'已连接。可以恢复原版或下载备份。');
  }catch(error){status(error.message??'未识别车型缓存。');}
}
function isUsbBusy(error){
  return error?.name==='DeviceBusyError'||
    /already (?:in )?us(?:e|ed) by another program|无法占用手机的 USB 接口/i.test(String(error?.message??''));
}
const connectUsb=()=>run(async()=>{
  status('请选择手机，并在安卓屏幕上确认 USB 调试。');
  let connected;
  try{connected=await adapterModule.requestUsb();}
  catch(error){
    const held=isUsbBusy(error);
    e('usb-busy').hidden=!held;
    if(!held)throw error;
    diagnostics.finish('error',error);
    status('USB 调试接口可能被占用。请释放后重新连接，未改动手机。');
    return;
  }
  if(!connected){status('没有选择设备。');return;}
  e('usb-busy').hidden=true;
  try{
    const deviceKey=await digest(new Blob([connected.serial]));
    workflow=createWorkflow({adapter:connected,profiles,backups,deviceKey,
      chooseCache:id=>id==='sl03-app'?e('sl03-power').value:null,
      chooseEntry:id=>candidateControl&&id===selectedTarget()?chosenCache()??false:null});
    session=connected;if(lastAppliedDevice!==deviceKey)lastApplied=null;lastAppliedDevice=deviceKey;cacheChoices=[];if(candidateControl)candidateControl.value='';
    connected.disconnected.then(()=>{
      if(session!==connected)return;
      diagnostics.usbDisconnected();session=workflow=undefined;cacheChoices=[];topChoices=[];topChoiceModel='';topChoiceManual=false;clearTopPreview();endReplace(false);refresh();status('手机已断开。');
    },()=>{});
    await inspectSelectedTarget().catch(error=>status(error.message??'未能查找缓存。'));
  }catch(error){await connected.close();throw error;}
},'connect');
e('connect').onclick=e('retry-usb').onclick=connectUsb;
e('disconnect').onclick=()=>run(async()=>{
  const connected=session;
  session=workflow=undefined;cacheChoices=[];topChoices=[];topChoiceModel='';topChoiceManual=false;clearTopPreview();
  await connected.close();
  status('已断开。');
},'disconnect');
e('apply').onclick=()=>run(async()=>{
  if(!workflow||!activeDraft||!ready||!structure)return;
  const brightness=Number(e('offline-film').value),paintBrightness=model==='s7'?Number(e('offline-paint').value):100;
  if(![brightness,paintBrightness].every(x=>Number.isInteger(x)&&x>=5&&x<=250))throw Error('亮度请输入 5%–250% 的整数。');
  const targetId=selectedTarget(),cross=crossTarget();
  if(candidateControl&&!usable(chosenCache()))throw Error('请先选择校验通过的车型缓存。');
  if(!confirm((cross?'确认把手机里的 S7 外观换成 S07？S07 缓存不写入。':'确认替换所选车型的车衣？')+'\n\n同一台手机上共用此模型缓存的车辆会一起变，不能只换其中一辆。\n\n原版会先备份。若已识别旧车衣，会用原版备份生成新包并直接换新，不必先恢复。写入时会关闭深蓝 App。'+(activeDraft.finishPreviewOnly?'\n\n'+finishNotice:'')))return;
  const activeWorkflow=workflow;
  // run() disables controls while busy; use draft and adapter eligibility.
  const wantTop=topSupported(targetId)&&e('sync-topview').checked&&activeDraft.topView instanceof Blob&&session?.listTopViews;
  let topPlan,topMessage='';
  if(wantTop&&chosenTopKey())try{topPlan=await confirmedTopPlan(session,targetId,activeDraft.topView);}catch(error){topMessage=' 俯视图未替换：'+error.message;}
  else if(wantTop)topMessage=' 未选择已校验的俯视图资源，3D 替换不受影响。';
  else if(topSupported(targetId)&&e('sync-topview').checked)topMessage=' 未生成俯视图或当前连接方式不支持同步。';
  const overlay=Boolean(profile.factoryOverlayStructureSha256&&e('keep-paint').checked);
  if(overlay&&!overlayStructure)throw Error('保留原漆规则还未准备好，未写入手机。');
  showingReplace=true;replaceProgress('stock');
  let target,stock;
  if(cross){
    const targetStock=await activeWorkflow.exportStock(targetId,replaceProgress);
    const targetHash=await digest(targetStock);
    if(!isS7CrossTargetSha(targetHash))throw Error('这份 S7 原版尚不支持换成 S07，未写入手机。请保留当前缓存，可下载原版备份供核对。');
    target={modelId:targetId,stockSha256:targetHash};
    stock=e('s07-donor').files[0]??await activeWorkflow.exportStock('s07',replaceProgress).catch(()=>{
      throw Error('未能读取手机上的 S07 原版。可选择本地 S07 原版备份后再试，未写入手机。');
    });
    if(stock.size>48*1024*1024||await digest(stock)!==S07_DONOR_SHA)
      throw Error('所选 S07 原版版本尚未适配，未写入手机。');
  }else stock=await activeWorkflow.exportStock(model,replaceProgress);
  const hash=await digest(stock);
  const revision=revisions.findIndex(p=>p.sha256===hash);
  if(revision<0)throw Error('原版版本不匹配，未写入手机。');
  const selectedPlan=(overlay?overlayStructure:structure)?.[revision];
  if(!selectedPlan)throw Error('当前缓存版本不支持这组车衣设置，未写入手机。');
  replaceProgress('structure');
  const data=await new Promise((resolve,reject)=>{
    delivery={resolve,reject};
    worker.postMessage({kind:'stock-recipe',stock,keepPaint:!profile.keepMaterialSlots&&e('keep-paint').checked,recipe:selectedPlan,draft:activeDraft,profile:revisions[revision],brightness,paintBrightness,target});
  });
  if(workflow!==activeWorkflow)throw Error('生成期间手机已断开，未写入。请重新连接后重试。');
  replaceProgress('backup');
  const receipt=await activeWorkflow.apply(targetId,data.manifest,new Blob([data.bundle]),replaceProgress);
  lastApplied={model:targetId,cache:chosenCache()?.cache,version:chosenCache()?.version,stockSha256:data.manifest.stockSha256,bundleSha256:receipt.checksum,verifiedAt:new Date().toISOString()};
  if(topPlan){
    status('3D 模型已校验，正在同步远程视频俯视图…');
    try{await commitTopView(session,topPlan);topMessage=' 远程视频俯视图已同步并校验。';}
    catch(error){topMessage=' 3D 已成功，俯视图同步失败：'+error.message;}
  }
  endReplace(true);
  updateCandidateState('previous',data.manifest.stockSha256);
  status((cross?'S7 缓存已写入 S07 外观并通过字节校验。请重开深蓝 App 查看。':'缓存已写入并通过校验。请重新打开深蓝 App 查看。')+topMessage);
},'replace');
e('try-replace').onclick=()=>run(async()=>{
  const flow=workflow,chosen=chosenCache();
  if(!flow||!ready||!activeDraft||crossTarget()||chosen?.state!=='unrecognized')return;
  const keep=e('keep-paint').checked;
  if(keep&&!profile.keepMaterialSlots)throw Error('请先关闭保留未贴图区域的原厂车漆。');
  const plans=profile.factoryOverlayStructureSha256&&keep?overlayStructure:structure;
  const brightness=Number(e('offline-film').value),paintBrightness=model==='s7'?Number(e('offline-paint').value):100;
  if(![brightness,paintBrightness].every(x=>Number.isInteger(x)&&x>=5&&x<=250))throw Error('亮度请输入 5%–250% 的整数。');
  showingReplace=true;replaceProgress('stock');
  const stock=await flow.readTrial(model,chosen.observed,replaceProgress);
  const options=revisions.map((p,i)=>({profile:p,recipe:plans?.[i]})).filter(p=>p.recipe&&p.profile.cache===chosen.base);
  replaceProgress('structure');
  let data,lastError;
  for(const option of options){
    try{
      data=await new Promise((resolve,reject)=>{
        delivery={resolve,reject};
        worker.postMessage({kind:'stock-recipe',stock,keepPaint:false,...option,draft:activeDraft,brightness,paintBrightness,trialSha256:chosen.observed});
      });
      break;
    }catch(error){lastError=error;}
  }
  if(!data)throw Error('这份缓存未通过同车型试换检查，未写入手机。'+(lastError?.message?' '+lastError.message:''));
  if(workflow!==flow||chosenCache()!==chosen||crossTarget())throw Error('试换目标已变化，未写入手机。');
  if(!confirm('已通过同车型结构检查。确认试换「'+candidateTitle(chosen)+'」？\n\n会先保存并校验试换前的缓存，再关闭 App、写入车衣。App 内的实际显示仍需确认。共用此缓存的车辆会一起变。\n\n如果显示异常，请用同一浏览器、同一站点恢复试换前的缓存。')){
    endReplace(false);status('已通过结构检查，已取消试换，未写入手机。');return;
  }
  await flow.applyTrial(model,chosen.observed,data.manifest,new Blob([data.bundle]),replaceProgress);
  lastApplied={model,cache:chosen.cache,version:chosen.version,stockSha256:data.manifest.stockSha256,bundleSha256:data.manifest.bundleSha256,verifiedAt:new Date().toISOString(),trial:true};
  endReplace(true);
  updateCandidateState('trial',null);
  e('recovery').open=true;
  status('试换已写入并通过文件校验。请重开深蓝 App 查看效果；不正常可恢复试换前的缓存。');
},'replace');
e('restore-trial').onclick=()=>run(async()=>{
  if(!workflow||crossTarget()||chosenCache()?.state!=='trial'||
    !confirm('恢复试换前保存的缓存？写入时会关闭深蓝 App。'))return;
  await workflow.restoreTrial(selectedTarget());
  await inspectSelectedTarget();
  status('已恢复试换前的缓存，并通过文件校验。请重新打开深蓝 App。');
});
e('reset-cache').onclick=()=>run(async()=>{
  if(!workflow||!session?.resetCache||crossTarget())return;
  const id=selectedTarget();
  const label=crossLabel();
  if(!confirm('先备份「'+label+'」的当前模型，再清空该文件的内容？不删文件，不影响其它车型。App 会关闭，请重新打开「爱车」下载原版；下载失败可从本浏览器撤销。'))return;
  status('正在保存并校验当前模型的备份，然后清空模型内容。');
  const result=await workflow.resetCache(id);
  status((result.unchanged?'当前车型缓存已经为空或不存在。':'当前模型已备份，文件内容已清空。')+
    '请重开深蓝 App 到「爱车」下载原版。下载失败且文件仍为空时，可点「撤销上次清空」。');
  updateCandidateState('empty');
});
e('undo-reset').onclick=()=>run(async()=>{
  if(!workflow||crossTarget()||!confirm('把本浏览器保存的旧模型恢复到当前空缓存？若 App 已重新下载，网页不会覆盖。'))return;
  await workflow.undoReset(selectedTarget());
  status('已恢复清空前的模型并校验通过。请重开深蓝 App。');
  const message='已恢复清空前的模型并校验通过。请重开深蓝 App。';
  if(candidateControl)await inspectSelectedTarget().catch(()=>{});
  status(message);
});
e('restore').onclick=()=>run(async()=>{
  if(!workflow||candidateControl&&!usable(chosenCache())||!confirm('恢复「'+crossLabel()+'」的原版缓存？写入时会关闭深蓝 App。'))return;
  status('正在校验并恢复原版。');
  const result=await workflow.restore(selectedTarget());
  updateCandidateState('stock');
  let topMessage='';
  if(topSupported(selectedTarget())&&session?.listTopViews&&chosenTopKey()){
    try{await commitTopView(session,await confirmedTopPlan(session,selectedTarget()));topMessage=' 俯视原图已恢复。';}
    catch(error){topMessage=' 未恢复俯视图：'+error.message;}
  }else if(topSupported(selectedTarget())&&session?.listTopViews)topMessage=' 未恢复俯视图：请先选择对应原图资源。';
  status((result.unchanged?'手机已是原版，无需写入。':'原版已恢复并通过校验。')+topMessage);
});
e('restore-topview').onclick=()=>run(async()=>{
  if(!topSupported(selectedTarget())||!session?.listTopViews||!chosenTopKey()||!confirm('仅恢复所选车辆远程视频的原始俯视图？不修改 3D 模型。写入时会关闭深蓝 App。'))return;
  const adapter=session;
  const plan=await confirmedTopPlan(adapter,selectedTarget());
  const result=await commitTopView(adapter,plan);
  status(result.unchanged?'俯视图已经是原版。':'俯视原图已恢复并通过校验，请重开 App。');
},'restore-topview');
e('save-phone-backup').onclick=()=>run(async()=>{
  if(!workflow||candidateControl&&!usable(chosenCache()))return;
  status('正在校验并保存原版备份，不改动车衣。');
  await workflow.saveToPhone(selectedTarget(),replaceProgress);
  status('原版备份已保存到手机。可以断开，并在正式站或其他浏览器继续。');
},'backup-to-phone');
e('download-all-caches').onclick=()=>run(async()=>{
  const adapter=session,chosen=chosenCache();
  if(!adapter?.listDiagnosticCaches||!adapter?.readDiagnosticCache)return;
  if(!confirm('只读下载全部车型的当前模型缓存？\n\n其中可能含有其他车衣设计。全部内容只在本地打包，不会自动上传。请先核对 ZIP 内容，再决定是否发给维护者。操作期间不要重新加载 App 或拔线。'))return;
  status('正在查找手机中的全部车型模型缓存…');
  const selected={model:selectedTarget(),cache:chosen?.cache,version:chosen?.version,observed:chosen?.observed,stockSha256:chosen?.stockSha};
  let result;
  try{result=await collectAllCaches({adapter,profiles,selected,lastApplied,diagnostics:diagnostics.exportReport(),
    onProgress:({index,total,path,bytes,fileBytes})=>status('正在只读下载 '+index+'/'+total+'：'+path+(Number.isFinite(bytes)?' · '+formatBytes(bytes)+(Number.isFinite(fileBytes)?' / '+formatBytes(fileBytes):''):''))
  });}catch(error){status('诊断下载失败，无缓存被改动：'+(error.message??'请重试'));return;}
  const {blob,manifest}=result;
  const href=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=href;link.download='deepal-all-model-caches-'+new Date().toISOString().slice(0,19).replace(/:/g,'-')+'.zip';
  link.click();setTimeout(()=>URL.revokeObjectURL(href),120000);
  status('全部缓存诊断包已开始下载：'+manifest.exported+'/'+manifest.count+' 份。'+(manifest.complete?'全部读回且校验通过。':'存在未能读取的缓存，清单已标记失败项。')+' 手机未改动。');
});
e('export-current').onclick=()=>run(async()=>{
  const flow=workflow,chosen=chosenCache(),id=selectedTarget();
  if(!flow||!canExportCurrent(chosen))return;
  status('正在只读下载当前缓存并核对传输完整性。');
  const {blob,extension}=await flow.exportCurrent(id,chosen.observed,replaceProgress);
  if(workflow!==flow||chosenCache()!==chosen)throw Error('所选缓存已变化，请重新查找后再下载。');
  const href=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=href;
  link.download=chosen.cache+'-'+chosen.version.slice(0,8)+'-'+chosen.observed.slice(0,8)+'-unverified.'+extension;
  link.click();setTimeout(()=>URL.revokeObjectURL(href),30000);
  status('下载已开始。文件与手机缓存一致，但未通过当前替换校验；手机未改动。');
},'download-stock');
e('export').onclick=()=>run(async()=>{
  if(!workflow||candidateControl&&!usable(chosenCache()))return;
  const id=selectedTarget();
  const blob=await workflow.exportStock(id,replaceProgress);
  const href=URL.createObjectURL(blob);
  const link=document.createElement('a');link.href=href;link.download=id+'-original.bundle';link.click();
  setTimeout(()=>URL.revokeObjectURL(href),30000);
  status('原版备份已校验并开始下载。');
},'download-stock');
