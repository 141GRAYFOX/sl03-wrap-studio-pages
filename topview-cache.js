// Remote-video car silhouettes only; original resource ZIP is never modified.
import {digest} from './mobile-usb-core.js';
import {topSupported,topResource,automaticTopKey} from './topview-models.js';
const MAX_ZIP=16*1024*1024,MAX_PNG=2*1024*1024;
const table=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i&1)?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export async function validTopPng(blob){
  if(!(blob instanceof Blob)||blob.size<45||blob.size>MAX_PNG)throw Error('俯视图文件大小异常。');
  const b=new Uint8Array(await blob.arrayBuffer()),d=new DataView(b.buffer);
  if(d.getBigUint64(0)!==0x89504e470d0a1a0an||d.getUint32(8)!==13||d.getUint32(12)!==0x49484452||
     d.getUint32(16)<64||d.getUint32(16)>2048||d.getUint32(20)<128||d.getUint32(20)>4096||d.getUint32(20)/d.getUint32(16)<1.3||d.getUint32(20)/d.getUint32(16)>4.5||b[24]!==8||![2,3,4,6].includes(b[25]))throw Error('未识别的纵向 PNG 俯视图格式。');
  if(d.getUint32(b.length-8)!==0x49454e44)throw Error('俯视图 PNG 不完整。');
  return blob;
}
export async function originalTopPng(zip){
  if(!(zip instanceof Blob)||zip.size<22||zip.size>MAX_ZIP)throw Error('原始俯视资源 ZIP 大小异常。');
  const b=new Uint8Array(await zip.arrayBuffer()),d=new DataView(b.buffer),u16=o=>d.getUint16(o,true),u32=o=>d.getUint32(o,true);
  let e=b.length-22;
  for(;e>=Math.max(0,b.length-65557);e--)if(u32(e)===0x06054b50&&e+22+u16(e+20)===b.length)break;
  if(e<Math.max(0,b.length-65557)||u16(e+4)||u16(e+6)||u16(e+8)!==u16(e+10))throw Error('原始资源 ZIP 格式异常。');
  const start=u32(e+16),end=start+u32(e+12),count=u16(e+10);
  if(end!==e||count>2000)throw Error('原始资源 ZIP 目录异常。');
  let hit=null,p=start;
  const name=(offset,len)=>new TextDecoder().decode(b.subarray(offset,offset+len));
  for(let i=0;i<count;i++){
    if(p+46>end||u32(p)!==0x02014b50)throw Error('原始资源 ZIP 条目异常。');
    const fl=u16(p+8),method=u16(p+10),crc=u32(p+16),packed=u32(p+20),size=u32(p+24),n=u16(p+28),extra=u16(p+30),comment=u16(p+32),local=u32(p+42);
    if(p+46+n+extra+comment>end)throw Error('原始资源 ZIP 越界。');
    if(name(p+46,n)==='car.png'){
      if(hit||fl&1||![0,8].includes(method)||size>MAX_PNG||size<45||packed>MAX_PNG||local+30>start||u32(local)!==0x04034b50)
        throw Error('原始车图 ZIP 条目不受支持。');
      const ln=u16(local+26),lx=u16(local+28),at=local+30+ln+lx;
      if(at+packed>start||name(local+30,ln)!=='car.png'||u16(local+8)!==method)throw Error('原始车图 ZIP 数据越界。');
      hit={method,crc,packed,size,at};
    }
    p+=46+n+extra+comment;
  }
  if(p!==end||!hit)throw Error('未在原始资源 ZIP 找到唯一 car.png。');
  const compressed=zip.slice(hit.at,hit.at+hit.packed);
  let bytes;
  if(hit.method===0)bytes=new Uint8Array(await compressed.arrayBuffer());
  else{
    const reader=compressed.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const chunks=[];let total=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>hit.size){await reader.cancel();throw Error('原图解压大小异常。');}chunks.push(value);}}
    finally{reader.releaseLock();}
    bytes=new Uint8Array(await new Blob(chunks).arrayBuffer());
  }
  if(bytes.length!==hit.size||crc32(bytes)!==hit.crc)throw Error('原始车图 ZIP CRC 校验失败。');
  return validTopPng(new Blob([bytes],{type:'image/png'}));
}
// Match native canvas and alpha silhouette rather than imposing the S7 dimensions.
// For the verified S7 cache this recovers the same ~235x500 body placement.
export async function fitTopView(source,original){
  const inspect=async blob=>{
    const image=await createImageBitmap(blob);
    try{
      const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
      const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      let x0=c.width,y0=c.height,x1=-1,y1=-1,opaque=0,clear=0;
      for(let i=0;i<pixels.length;i+=4){
        const a=pixels[i+3];if(a<5)clear++;if(a<128)continue;
        opaque++;const x=i/4%c.width,y=Math.floor(i/4/c.width);
        x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
      }
      const w=x1-x0+1,h=y1-y0+1;
      if(clear<c.width*c.height*.04||opaque<c.width*c.height*.15||w/h<.25||w/h>.75||h<c.height*.55)
        throw Error('原图或预览没有可识别的完整透明俯视轮廓。');
      return {c,x0,y0,w,h};
    }finally{image.close();}
  };
  const a=await inspect(source),b=await inspect(original);
  if(Math.abs((a.w/a.h)/(b.w/b.h)-1)>.20)throw Error('原图与当前车型俯视比例差异过大，请检查选择的车辆资源。');
  const out=document.createElement('canvas');out.width=b.c.width;out.height=b.c.height;
  const ctx=out.getContext('2d');ctx.imageSmoothingQuality='high';
  // Center fit without stretching the vehicle. Include one pixel of anti-aliased edge.
  const scale=Math.min(b.w/a.w,b.h/a.h);
  const x=b.x0+(b.w-a.w*scale)/2,y=b.y0+(b.h-a.h*scale)/2;
  const l=Math.max(0,a.x0-1),t=Math.max(0,a.y0-1),r=Math.min(a.c.width,a.x0+a.w+1),bottom=Math.min(a.c.height,a.y0+a.h+1);
  ctx.drawImage(a.c,l,t,r-l,bottom-t,x+(l-a.x0)*scale,y+(t-a.y0)*scale,(r-l)*scale,(bottom-t)*scale);
  return validTopPng(await new Promise((resolve,reject)=>out.toBlob(b=>b?resolve(b):reject(Error('匹配俯视图失败。')),'image/png')));
}
export async function prepareTopView(adapter,model,newPng=null,selected='',fit=fitTopView){
  if(!topSupported(model)||!adapter?.listTopViews||!adapter?.readTopView||!adapter?.replaceTopView)
    throw Error('当前车型或连接方式尚未支持远程视频俯视图。');
  const choices=await adapter.listTopViews(model);
  const key=selected||automaticTopKey(model,choices);
  if(!key||!choices.includes(key))throw Error(choices.length?'请选择并核对原始俯视图资源；未修改俯视图。':'未发现对应俯视图缓存，请先在 App 打开远程视频页面。');
  topResource(model,key);
  const {current,archive,currentSha,archiveSha}=await adapter.readTopView(model,key);
  if(await digest(current)!==currentSha||await digest(archive)!==archiveSha)throw Error('读取俯视图期间缓存改变。');
  if(newPng)await validTopPng(current);
  const original=await originalTopPng(archive);
  const next=newPng?await fit(await validTopPng(newPng),original):original;
  return {model,key,current,currentSha,archiveSha,original,next,nextSha:await digest(next)};
}
export async function commitTopView(adapter,plan){
  if(plan.currentSha===plan.nextSha)return {unchanged:true};
  if(!(await adapter.listTopViews(plan.model)).includes(plan.key))throw Error('俯视图资源已改变。');
  await adapter.replaceTopView(plan.model,plan.key,plan.current,plan.currentSha,plan.next,plan.nextSha,plan.archiveSha);
  const check=await adapter.readTopView(plan.model,plan.key);
  if(check.currentSha!==plan.nextSha||check.archiveSha!==plan.archiveSha||await digest(check.current)!==plan.nextSha)
    throw Error('俯视图写入后校验失败，请使用恢复原图。');
  return {unchanged:false};
}
