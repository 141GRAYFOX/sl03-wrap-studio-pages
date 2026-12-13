// Narrow UnityFS v8 reader/writer for verified model profiles. It never interprets code or scripts.
const MAX_RAW=192*1024*1024;
const MAX_PACKED=96*1024*1024;
const BLOCK=128*1024;
const utf8=new TextDecoder('utf-8',{fatal:true});
const encoder=new TextEncoder();
export const align16=n=>Math.ceil(n/16)*16;
const ensure=(ok,msg)=>{if(!ok)throw new Error(msg);};

class Reader {
  constructor(bytes){this.bytes=bytes;this.view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);this.pos=0;}
  take(n){ensure(Number.isSafeInteger(n)&&n>=0&&this.pos+n<=this.bytes.length,'UnityFS 数据不完整');const offset=this.pos;this.pos+=n;return this.bytes.subarray(offset,this.pos);}
  u32(){const p=this.pos;this.take(4);return this.view.getUint32(p);}
  u16(){const p=this.pos;this.take(2);return this.view.getUint16(p);}
  u64(){const p=this.pos;this.take(8);const n=this.view.getBigUint64(p);ensure(n<=BigInt(Number.MAX_SAFE_INTEGER),'UnityFS 偏移越界');return Number(n);}
  text(max=200){const start=this.pos;while(this.pos<this.bytes.length&&this.pos-start<max){if(this.bytes[this.pos++]===0)return utf8.decode(this.bytes.subarray(start,this.pos-1));}throw new Error('UnityFS 字符串无效');}
}
const rawView=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);

export function decodeLz4(src,size){
  ensure(Number.isSafeInteger(size)&&size>=0&&size<=MAX_RAW,'LZ4 大小越界');
  const dst=new Uint8Array(size);
  let i=0,o=0;
  const length=n=>{if(n===15){let b;do{ensure(i<src.length,'LZ4 长度溢出');b=src[i++];n+=b;}while(b===255);}return n;};
  while(i<src.length){
    const token=src[i++];
    const literals=length(token>>4);
    ensure(i+literals<=src.length&&o+literals<=size,'LZ4 字面量越界');
    dst.set(src.subarray(i,i+literals),o);i+=literals;o+=literals;
    if(i===src.length)break;
    ensure(i+2<=src.length,'LZ4 偏移缺失');
    const offset=src[i]|src[i+1]<<8;i+=2;
    const matched=length(token&15)+4;
    ensure(offset&&offset<=o&&o+matched<=size,'LZ4 引用越界');
    for(let j=0;j<matched;j++){dst[o]=dst[o-offset];o++;}
  }
  ensure(o===size,'LZ4 展开长度不符');
  return dst;
}

export function encodeLz4(src){
  const n=src.length, dst=new Uint8Array(n+Math.ceil(n/255)+32), slots=new Int32Array(1<<16);
  slots.fill(-1);
  const view=rawView(src);
  const hash=x=>(Math.imul(x,0x9e3779b1)>>>16);
  let anchor=0,p=0,o=0;
  const extra=len=>{while(len>=255){dst[o++]=255;len-=255;}dst[o++]=len;};
  const emit=(start,end,dist,len)=>{
    const lit=end-start,match=dist?len-4:0;
    dst[o++]=(Math.min(lit,15)<<4)|Math.min(match,15);
    if(lit>=15)extra(lit-15);
    dst.set(src.subarray(start,end),o);o+=lit;
    if(dist){dst[o++]=dist&255;dst[o++]=dist>>>8;if(match>=15)extra(match-15);}
  };
  // LZ4 blocks end with at least five literal bytes; last match starts at least twelve bytes from the end.
  while(p+12<=n){
    const word=view.getUint32(p,true),key=hash(word),prev=slots[key];
    slots[key]=p;
    if(prev<0||p-prev>65535||view.getUint32(prev,true)!==word){p++;continue;}
    let len=4;
    while(p+len<n-5&&src[prev+len]===src[p+len])len++;
    emit(anchor,p,p-prev,len);
    p+=len;anchor=p;
    if(p+4<=n)slots[hash(view.getUint32(p-2,true))]=p-2;
  }
  emit(anchor,n,0,0);
  return dst.slice(0,o);
}

function unpack(bytes,kind,size){
  if(kind===0){ensure(bytes.length===size,'UnityFS 原始块长度不符');return bytes;}
  if(kind===2||kind===3)return decodeLz4(bytes,size);
  throw new Error('此 UnityFS 压缩类型未受支持');
}

export function readBundle(bytes){
  ensure(bytes instanceof Uint8Array&&bytes.length<=MAX_PACKED,'模型包超过浏览器试验上限');
  const r=new Reader(bytes);
  ensure(r.text()==='UnityFS'&&r.u32()===8,'当前仅支持 UnityFS v8');
  const player=r.text(), engine=r.text();
  ensure(r.u64()===bytes.length,'UnityFS 文件长度不符');
  const packed=r.u32(),size=r.u32(),flags=r.u32();
  ensure((flags&~0x2c3)===0&&(flags&0x40)&&packed<=1024*1024&&size<=1024*1024,'不支持此 UnityFS 文件布局');
  r.pos=align16(r.pos);
  const atEnd=Boolean(flags&128),dataEnd=atEnd?bytes.length-packed:bytes.length;
  ensure(dataEnd>=r.pos,'UnityFS 目录位置不正确');
  const directory=atEnd?bytes.subarray(dataEnd):r.take(packed);
  const table=new Reader(unpack(directory,flags&63,size));table.take(16);
  const count=table.u32();ensure(count>0&&count<=4096,'UnityFS 块数超限');
  const blocks=[];let total=0;
  for(let i=0;i<count;i++){const len=table.u32(),stored=table.u32(),kind=table.u16();total+=len;ensure(len>0&&len<=16*BLOCK&&stored>0&&total<=MAX_RAW,'UnityFS 展开大小超限');blocks.push([len,stored,kind&63]);}
  const nodes=[],files=table.u32();ensure(files>0&&files<=32,'UnityFS 资源目录不受支持');
  for(let i=0;i<files;i++){
    const offset=table.u64(),length=table.u64(),flags=table.u32(),name=table.text();
    ensure(offset+length<=total,'UnityFS 目录越界');nodes.push({offset,length,flags,name});
  }
  ensure(table.pos===table.bytes.length&&new Set(nodes.map(f=>f.name)).size===nodes.length,'UnityFS 资源目录格式不匹配');
  if(flags&512)r.pos=align16(r.pos);
  const data=new Uint8Array(total);let at=0;
  for(const [len,stored,kind] of blocks){data.set(unpack(r.take(stored),kind,len),at);at+=len;}
  ensure(r.pos===dataEnd,'UnityFS 数据块长度不符');
  return {player,engine,nodes,data};
}

export function writeBundle({player,engine,nodes,data}){
  ensure(data instanceof Uint8Array&&data.length>0&&data.length<=MAX_RAW,'模型数据过大');
  const names=nodes.map(node=>encoder.encode(node.name+'\0'));
  const blocks=[];let body=0;
  for(let pos=0;pos<data.length;pos+=BLOCK){
    const chunk=data.subarray(pos,pos+BLOCK),compressed=encodeLz4(chunk);
    const use=compressed.length<chunk.length;
    const bytes=use?compressed:chunk;
    blocks.push({len:chunk.length,bytes,kind:use?2:0});body+=bytes.length;
  }
  const table=new Uint8Array(24+10*blocks.length+nodes.length*20+names.reduce((sum,x)=>sum+x.length,0));
  const tv=rawView(table);let p=16;
  const u32=v=>{tv.setUint32(p,v);p+=4;};
  const u64=v=>{tv.setBigUint64(p,BigInt(v));p+=8;};
  u32(blocks.length);
  for(const b of blocks){u32(b.len);u32(b.bytes.length);tv.setUint16(p,b.kind);p+=2;}
  u32(nodes.length);
  for(const [i,f] of nodes.entries()){u64(f.offset);u64(f.length);u32(f.flags);table.set(names[i],p);p+=names[i].length;}
  const prefix=encoder.encode('UnityFS\0'), v1=encoder.encode(player+'\0'), v2=encoder.encode(engine+'\0');
  const fields=prefix.length+4+v1.length+v2.length;
  const dataStart=align16(fields+20),tableStart=dataStart+body,size=tableStart+table.length;
  ensure(size<=MAX_PACKED,'此设计打包后过大，未写入手机');
  const out=new Uint8Array(size),head=rawView(out);
  out.set(prefix);head.setUint32(prefix.length,8);
  out.set(v1,prefix.length+4);out.set(v2,prefix.length+4+v1.length);
  head.setBigUint64(fields,BigInt(size));head.setUint32(fields+8,table.length);
  head.setUint32(fields+12,table.length);head.setUint32(fields+16,0xc0);
  out.set(table,tableStart);
  let at=dataStart;for(const b of blocks){out.set(b.bytes,at);at+=b.bytes.length;}
  return out;
}
