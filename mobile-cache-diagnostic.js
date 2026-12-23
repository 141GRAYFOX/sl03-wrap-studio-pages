// Read-only snapshot of Unity's Shared model-cache tree (never account/app databases).
import {digest} from './mobile-usb-core.js';

const PATH=/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,199}\/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,199}\/__data$/;
const HASH=/^[0-9a-f]{64}$/;
const encoder=new TextEncoder();
const table=Uint32Array.from({length:256},(_,i)=>{
  for(let j=0;j<8;j++)i=(i&1)?(0xedb88320^(i>>>1)):(i>>>1);
  return i>>>0;
});
async function crc32(blob){
  let crc=0xffffffff;
  const reader=blob.stream().getReader();
  try{for(;;){const {value,done}=await reader.read();if(done)break;for(const b of value)crc=table[(crc^b)&255]^(crc>>>8);}}
  finally{reader.releaseLock();}
  return (crc^0xffffffff)>>>0;
}
const U32=0xffffffff;
const binary=(length,fill)=>{
  const a=new Uint8Array(length);const d=new DataView(a.buffer);
  fill((p,v)=>d.setUint16(p,v,true),(p,v)=>d.setUint32(p,v,true),(p,v)=>d.setBigUint64(p,BigInt(v),true));return a;
};
function extra64(values){
  if(!values.length)return new Uint8Array();
  return binary(4+8*values.length,(u16,u32,u64)=>{u16(0,1);u16(2,8*values.length);values.forEach((v,i)=>u64(4+8*i,v));});
}
// Store exact bundle bytes, not recompressed or re-encoded; ZIP64 when required.
export async function storedZip(entries){
  const chunks=[],central=[];let offset=0,centralSize=0;
  for(const {name,blob} of entries){
    const n=encoder.encode(name),size=blob.size,crc=await crc32(blob);
    if(n.length>65535)throw Error('诊断文件名过长。');
    const large=size>=U32,far=offset>=U32,localExtra=extra64(large?[size,size]:[]);
    const cx=extra64([...(large?[size,size]:[]),...(far?[offset]:[])]);
    const version=large||far?45:20;
    const local=binary(30,(s,i)=>{i(0,0x04034b50);s(4,version);s(6,0x800);s(12,33);i(14,crc);i(18,large?U32:size);i(22,large?U32:size);s(26,n.length);s(28,localExtra.length);});
    const cd=binary(46,(s,i)=>{i(0,0x02014b50);s(4,version);s(6,version);s(8,0x800);s(14,33);i(16,crc);i(20,large?U32:size);i(24,large?U32:size);s(28,n.length);s(30,cx.length);i(42,far?U32:offset);});
    chunks.push(local,n,localExtra,blob);central.push(cd,n,cx);
    offset+=local.length+n.length+localExtra.length+size;centralSize+=cd.length+n.length+cx.length;
  }
  const count=entries.length,wide=offset>=U32||centralSize>=U32||count>=65535;
  chunks.push(...central);
  if(wide){
    const z=binary(56,(s,i,q)=>{i(0,0x06064b50);q(4,44);s(12,45);s(14,45);q(24,count);q(32,count);q(40,centralSize);q(48,offset);});
    const locator=binary(20,(s,i,q)=>{i(0,0x07064b50);q(8,offset+centralSize);i(16,1);});
    chunks.push(z,locator);
  }
  chunks.push(binary(22,(s,i)=>{i(0,0x06054b50);s(8,wide?65535:count);s(10,wide?65535:count);i(12,wide?U32:centralSize);i(16,wide?U32:offset);}));
  return new Blob(chunks,{type:'application/zip'});
}
const jsonBlob=value=>new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json'});
function knownOriginal(sha,profiles){
  const out=[];
  for(const [id,p] of Object.entries(profiles??{}))for(const variant of [p,...(p.variants??[])])
    if(variant.sha256===sha)out.push({model:id,cache:variant.cache??p.cache});
  return out;
}
export async function collectAllCaches({adapter,profiles,selected,lastApplied,diagnostics,onProgress=()=>{}}){
  if(!adapter?.listDiagnosticCaches||!adapter?.readDiagnosticCache)throw Error('当前 USB 适配器不支持全部缓存诊断，请刷新网页后重连。');
  const started=new Date().toISOString(),listing=await adapter.listDiagnosticCaches();
  const paths=[...new Set(listing.paths)].sort(),records=[],entries=[];
  for(let i=0;i<paths.length;i++){
    const path=paths[i];onProgress({index:i+1,total:paths.length,path});
    if(!PATH.test(path)){records.push({path,state:'skipped-unsafe-path'});continue;}
    try{
      const {blob,sha256}=await adapter.readDiagnosticCache(path,({done,total})=>onProgress({index:i+1,total:paths.length,path,bytes:done,fileBytes:total}));
      if(!(blob instanceof Blob)||!HASH.test(sha256)||await digest(blob)!==sha256)throw Error('校验不一致');
      const isUnityFS=(await blob.slice(0,8).text())==='UnityFS\0',file='caches/'+path;
      entries.push({name:file,blob});
      records.push({path,file,bytes:blob.size,sha256,state:blob.size===0?'empty':isUnityFS?'unityfs':'non-unityfs',knownOriginal:knownOriginal(sha256,profiles)});
    }catch{records.push({path,state:'read-or-verification-failed'});}
  }
  const complete=!(listing.issues?.length)&&records.every(r=>r.file);
  const manifest={schema:'deepal-all-model-cache-diagnostic-v1',scope:'UnityCache/Shared/*/*/__data',started,finished:new Date().toISOString(),complete,selected,lastApplied,listingIssues:listing.issues??[],count:records.length,exported:entries.length,caches:records};
  entries.push({name:'manifest.json',blob:jsonBlob(manifest)});
  entries.push({name:'usb-diagnostic.json',blob:jsonBlob(diagnostics??{})});
  return {blob:await storedZip(entries),manifest};
}
