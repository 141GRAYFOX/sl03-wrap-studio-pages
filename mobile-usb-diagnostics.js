// Data-minimized, page-local report; never pass raw device objects or errors into the log.
const ACTIONS=new Set(['connect','disconnect','replace','backup-to-phone','download-stock','restore','reset','undo']);
const STAGES=new Set(['stock','stock-read','backup-read','structure','coverage','atlas','mips','package','backup',
  'cache-read','backup-record-begin','backup-record-end','backup-send','backup-check','write','stage-old','stage-new',
  'stage-check','commit','verify']);
const MODELS=new Set(['s7','l06','g318','s05','sl03-app','l07','s07']);
const SAFE_UNITS=new Set(['bytes','分区','层','步','项']);
function counter(value){return Number.isSafeInteger(value)&&value>=0?value:undefined;}
export function classifyDiagnosticError(error){
  const v=String(error?.message??'');
  if(error?.name==='DeviceBusyError'||/already (?:in )?us(?:e|ed) by another program|接口.*占用/i.test(v))return 'usb-interface-busy';
  if(/closed unexpectedly|disconnect|已断开|device unavailable/i.test(v))return 'usb-disconnected';
  if(error?.name==='TimeoutError'||/timeout|超时/i.test(v))return 'timeout';
  if(error?.name==='QuotaExceededError'||/no space left|空间不足/i.test(v))return 'storage-full';
  if(error?.name==='NotAllowedError'||/permission denied|拒绝访问/i.test(v))return 'permission-denied';
  if(/checksum|sha-?256|校验/i.test(v))return 'verification-error';
  if(error?.name==='NetworkError'||/transfer error|传输失败/i.test(v))return 'transfer-error';
  if(error?.name==='AbortError')return 'aborted';
  return 'unclassified-error';
}
export function createUsbDiagnostics({clock=()=>performance.now(),wall=()=>new Date(),version='',limit=240}={}){
  const start=clock(), launched=wall().toISOString();
  let action, current, lastChange, phaseStart, lastSample, lastSignature, pending=false, dropped=0;
  const events=[];
  const ms=()=>Math.max(0,Math.round(clock()-start));
  function keep(event,details={}){
    if(events.length>=limit){events.shift();dropped++;}
    events.push({ms:ms(),event,...details});
  }
  function begin(name,settings={}){
    if(!ACTIONS.has(name))return;
    action=name;pending=true;current=undefined;lastChange=phaseStart=ms();lastSignature=undefined;lastSample=-Infinity;
    const {model,power,keepPaint}=settings;
    keep('begin',{action,model:MODELS.has(model)?model:undefined,
      power:['sl03','sl03_2025'].includes(power)?power:undefined,keepPaint:typeof keepPaint==='boolean'?keepPaint:undefined});
  }
  function progress(stage,details={}){
    if(!pending||!STAGES.has(stage))return;
    const done=counter(details.done),total=counter(details.total),unit=SAFE_UNITS.has(details.unit)?details.unit:undefined;
    const backupPass=[1,2].includes(details.backupPass)?details.backupPass:undefined;
    const transferIdentity=[stage,backupPass].join(':');
    const stageChanged=transferIdentity!==current?.identity;
    const signature=JSON.stringify([transferIdentity,done,total,unit]);
    if(signature===lastSignature)return;
    const timestamp=ms();
    if(stageChanged)phaseStart=timestamp;
    lastChange=timestamp;lastSignature=signature;
    current={stage,done,total,unit,backupPass,identity:transferIdentity};
    if(stageChanged||timestamp-lastSample>=750||(total!==undefined&&done===total)){
      lastSample=timestamp;keep('progress',{stage,done,total,unit,backupPass});
    }
  }
  function finish(result,error){
    if(!pending)return;
    pending=false;keep(result==='ok'?'end':'failure',{action,stage:current?.stage,
      reason:result==='ok'?undefined:classifyDiagnosticError(error)});
  }
  function usbDisconnected(){
    keep('usb-disconnect',{action,stage:current?.stage});
    finish('error',{message:'USB disconnected'});
  }
  function exportReport(){
    const {identity,...latest}=current??{};
    const elapsed=ms();
    return {schema:'deepal-wrap-usb-diagnostic-v1',version:/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(version)?version:undefined,
      launched,elapsedMs:elapsed,action,state:pending?'in-progress':'idle',
      latest:current?{...latest,stageElapsedMs:Math.max(0,elapsed-phaseStart),
        noProgressMs:pending?Math.max(0,elapsed-lastChange):undefined}:undefined,
      droppedEvents:dropped,events:events.map(item=>({...item}))};
  }
  return {begin,progress,finish,usbDisconnected,exportReport};
}

