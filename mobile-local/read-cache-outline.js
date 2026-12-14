import {readBundle} from './unityfs.js';
import meshSchema from './outline-mesh-schema.js';

const upper=48*1024*1024;
const tags=new Map([
  [1,'86e34eb8ee7642b089fb98c9d81dd9b0'],[4,'55ef5908c66860587f939791f59650e6'],
  [23,'e07b8fbbe1e7b8f953df1f094e626daa'],[33,'9d1630b1d7e3bc24abe46e5860a2a179'],
  [43,'c18fd529f71dbfc0f9b3cdbfb98ea7cd'],[142,'97da5f4688e45a57c8b42d4f42497297'],
]);
const check=(test,message='缓存格式暂不支持轮廓预览')=>{if(!test)throw Error(message);};
const utf8=new TextDecoder();
const hex=data=>Array.from(data,n=>n.toString(16).padStart(2,'0')).join('');
class Cursor{
  constructor(a,p=0,end=a.length){this.a=a;this.v=new DataView(a.buffer,a.byteOffset,a.length);this.p=p;this.end=end;}
  take(n){const p=this.p;check(Number.isSafeInteger(n)&&n>=0&&p+n<=this.end);this.p+=n;return p;}
  bytes(n){const p=this.take(n);return this.a.subarray(p,p+n);}
  u8(){return this.v.getUint8(this.take(1));}
  u16(){return this.v.getUint16(this.take(2),true);}
  u32(){return this.v.getUint32(this.take(4),true);}
  i32(){return this.v.getInt32(this.take(4),true);}
  i64(){return this.v.getBigInt64(this.take(8),true);}
  f32(){return this.v.getFloat32(this.take(4),true);}
  align(n){this.take((n-this.p%n)%n);}
  count(limit){const n=this.i32();check(n>=0&&n<=limit);return n;}
  str(){const b=this.bytes(this.count(16*1024));this.align(4);return utf8.decode(b);}
  ptr(){const file=this.i32(),id=this.i64();return file===0?id:0n;}
}
function assets(a){
  const r=new Cursor(a),v=r.v;
  check(a.length>=48&&v.getUint32(8)===22&&v.getUint8(16)===0);
  const dataOffset=Number(v.getBigUint64(32)),size=Number(v.getBigUint64(24));
  const metaEnd=48+v.getUint32(20);
  check(size===a.length&&metaEnd<=dataOffset&&dataOffset<a.length);
  r.p=48;r.end=metaEnd;
  const start=r.p;
  while(r.u8()!==0)check(r.p-start<90);
  const version=utf8.decode(a.subarray(start,r.p-1)).split(/\r?\n/)[0];
  check(version==='2023.1.17f1'&&r.i32()===13);
  const hasTree=r.u8();
  check(hasTree===0||hasTree===1);
  const types=[];
  for(let n=r.count(400);n--;){
    const id=r.i32();
    r.take(3);if(id===114)r.take(16);
    const hash=hex(r.bytes(16));
    if(hasTree){
      const nodes=r.count(10000),strings=r.count(4*1024*1024);
      r.take(nodes*32+strings);
      r.take(r.count(400)*4);
    }
    types.push(tags.get(id)===hash?id:0);
  }
  const objects=new Map();
  for(let n=r.count(10000);n--;){
    r.align(4);
    const id=r.i64(),offset=dataOffset+Number(r.i64()),length=r.u32(),type=r.i32();
    check(Number.isSafeInteger(offset)&&offset>=dataOffset&&offset+length<=a.length&&type>=0&&type<types.length);
    if(!types[type])continue;
    check(!objects.has(id));
    objects.set(id,{type:types[type],cursor:()=>new Cursor(a,offset,offset+length)});
  }
  return objects;
}

// Walk only fields required for vertex coordinates; offsets are never kept or returned to the UI.
const children=n=>n[4];
const getArray=n=>children(n)[0]?.[1]==='Array'?children(n)[0]:n[1]==='Array'?n:null;
const noNestedAlign=new WeakMap();
function fixed(n){
  if(!noNestedAlign.has(n))noNestedAlign.set(n,n[2]>=0&&!n[3]&&children(n).every(fixed));
  return noNestedAlign.get(n);
}
function field(n,r,mode){
  const [,type,size,align,sub]=n;
  let value;
  if(type==='string'){const bytes=r.bytes(r.count(16*1024));r.align(4);if(mode)value=utf8.decode(bytes);}
  else if(type==='TypelessData'){const bytes=r.bytes(r.count(upper));if(mode)value=bytes;}
  else if(!mode&&fixed(n))r.take(size);
  else if(getArray(n)){
    const a=getArray(n),item=children(a)[1];
    check(item);
    const len=r.count(fixed(item)?12*1024*1024:30000);
    if(!mode&&fixed(item))r.take(len*item[2]);
    else{
      if(mode)check(len<=80);
      const values=mode?[]:null;
      for(let i=0;i<len;i++){
        const itemValue=field(item,r,mode);
        if(mode)values.push(itemValue);
      }
      value=values;
    }
    if(a[3])r.align(4);
  }else if(sub.length){
    if(mode)value=Object.create(null);
    for(const child of sub){
      const childMode=mode===true?true:child[0]===mode?true:undefined;
      const result=field(child,r,childMode);
      if(childMode)value[child[0]]=result;
    }
  }else if(!mode){check(size>=0);r.take(size);}
  else if(['unsigned int','UInt32'].includes(type))value=r.u32();
  else if(type==='UInt8')value=r.u8();
  else if(type==='UInt64')value=Number(r.i64());
  else{check(size>=0);r.take(size);}
  if(align)r.align(4);
  return value;
}
function vertexBytes(object,blob){
  const r=object.cursor(),out=Object.create(null);
  for(const n of children(meshSchema)){
    const key=n[0];
    const read=key==='m_VertexData'||key==='m_StreamData';
    const value=field(n,r,read);
    if(read)out[key]=value;
    if(key==='m_VertexData'&&value?.m_DataSize?.length)break;
  }
  const {m_VertexCount:count,m_Channels:channels,m_DataSize:embedded}=out.m_VertexData??{};
  if(!count||!channels?.length)return null;
  check(count<300000);
  const pos=channels[0];
  if(pos.stream!==0||(pos.dimension&15)<3||![0,1].includes(pos.format))return null;
  const sizes=[4,2,1,1,2,2,1,1,2,2,4,4];
  let stride=0;
  for(const c of channels.filter(c=>c.stream===0&&(c.dimension&15)>0)){
    check(sizes[c.format]!==undefined);
    stride=Math.max(stride,c.offset+(c.dimension&15)*sizes[c.format]);
  }
  const width=sizes[pos.format];
  check(stride>=pos.offset+3*width&&stride<=128);
  let bytes=embedded;
  if(!bytes?.length){
    const stream=out.m_StreamData;
    if(!stream?.size||typeof stream.path!=='string')return null;
    const name=stream.path.split('/').at(-1),node=blob.nodes.find(n=>n.name===name);
    if(!node)return null;
    check(Number.isSafeInteger(stream.offset)&&stream.offset>=0&&stream.offset+stream.size<=node.length);
    bytes=blob.data.subarray(node.offset+stream.offset,node.offset+stream.offset+stream.size);
  }
  check((count-1)*stride+pos.offset+3*width<=bytes.length);
  return {pos,width,stride,count,v:new DataView(bytes.buffer,bytes.byteOffset,bytes.length)};
}
const identity=[1,0,0,0,0,1,0,0,0,0,1,0];
function transform(q,p,s){
  check([...q,...p,...s].every(v=>Number.isFinite(v)&&Math.abs(v)<40));
  const [x,y,z,w]=q,n=x*x+y*y+z*z+w*w;
  check(n>.9&&n<1.1);const d=2/n;
  return [
    (1-d*(y*y+z*z))*s[0],d*(x*y-z*w)*s[1],d*(x*z+y*w)*s[2],p[0],
    d*(x*y+z*w)*s[0],(1-d*(x*x+z*z))*s[1],d*(y*z-x*w)*s[2],p[1],
    d*(x*z-y*w)*s[0],d*(y*z+x*w)*s[1],(1-d*(x*x+y*y))*s[2],p[2],
  ];
}
function mul(a,b){
  const c=new Float64Array(12);
  for(let i=0;i<3;i++)for(let j=0;j<4;j++)
    c[4*i+j]=a[4*i]*b[j]+a[4*i+1]*b[4+j]+a[4*i+2]*b[8+j]+(j===3?a[4*i+3]:0);
  return c;
}
const half=n=>{
  const exp=(n>>>10)&31,m=n&1023;
  return (n&0x8000?-1:1)*(exp===31?NaN:exp===0?m*2**-24:(1+m/1024)*2**(exp-15));
};
function carPoints(objects,blob){
  const roots=[...objects.values()].filter(o=>o.type===142);
  check(roots.length===1);
  const r=roots[0].cursor();r.str();r.take(12*r.count(10000));r.align(4);
  const entries=[];
  for(let n=r.count(64);n--;){
    const path=r.str();r.take(8);const id=r.ptr();
    if(/\/assetbundles\/cars\/[a-z0-9_]+\.prefab$/i.test(path))entries.push(id);
  }
  check(entries.length===1);
  const points=[],seen=new Set(),meshes=new Map();
  const goAt=id=>{
    const obj=objects.get(id);check(obj?.type===1);
    const r=obj.cursor(),components=[];
    for(let n=r.count(100);n--;)components.push(r.ptr());
    r.align(4);r.take(4);const name=r.str();r.take(2);const active=r.u8();
    return {name,components,active};
  };
  const objectByType=(go,type)=>go.components.map(id=>objects.get(id)).find(o=>o?.type===type);
  function walk(id,parent,depth){
    check(depth<45&&seen.size<1200&&!seen.has(id));
    seen.add(id);
    const obj=objects.get(id);check(obj?.type===4);
    const r=obj.cursor(),go=goAt(r.ptr());
    const tuple=n=>Array.from({length:n},()=>r.f32());
    const world=mul(parent,transform(tuple(4),tuple(3),tuple(3)));
    r.align(4);const ids=[];for(let n=r.count(450);n--;)ids.push(r.ptr());
    if(!go.active||/shadow|floor|ground/i.test(go.name))return;
    const filter=objectByType(go,33),renderer=objectByType(go,23);
    if(filter&&renderer){
      const render=renderer.cursor();render.take(12);
      if(render.u8()){
        const f=filter.cursor();f.take(12);const meshId=f.ptr(),mesh=objects.get(meshId);
        if(mesh?.type===43){
          if(!meshes.has(meshId)){
            const shape=vertexBytes(mesh,blob);
            meshes.set(meshId,shape);
          }
          const shape=meshes.get(meshId);
          if(shape){
            const {v,pos,width,stride,count}=shape;
            const step=Math.max(1,Math.ceil(count/2800));
            check(points.length<1_200_000,'车体轮廓过于复杂');
            const read=width===4?p=>v.getFloat32(p,true):p=>half(v.getUint16(p,true));
            for(let i=0;i<count;i+=step){
              const base=i*stride+pos.offset,x=read(base),y=read(base+width),z=read(base+2*width);
              const p=[world[0]*x+world[1]*y+world[2]*z+world[3],
                world[4]*x+world[5]*y+world[6]*z+world[7],world[8]*x+world[9]*y+world[10]*z+world[11]];
              if(p.every(v=>Number.isFinite(v)&&Math.abs(v)<20))points.push(...p);
            }
          }
        }
      }
    }
    for(const child of ids)if(child)walk(child,world,depth+1);
  }
  const start=goAt(entries[0]),id=start.components.find(id=>objects.get(id)?.type===4);
  walk(id,identity,0);
  return points;
}
function svgPath(points){
  check(points.length>=1500,'轮廓顶点不足');
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<points.length;i++) {
    const k=i%3,p=points[i];min[k]=Math.min(min[k],p);max[k]=Math.max(max[k],p);
  }
  const axis=max[0]-min[0]>=max[2]-min[2]?0:2;
  const width=max[axis]-min[axis],height=max[1]-min[1];
  check(width>=1&&width/height>=1.6&&width/height<5.5,'无法可靠辨认车体边界');
  const scale=Math.min(212/width,84/height);
  const left=(224-width*scale)/2,top=(96-height*scale)/2;
  const hi=new Float64Array(224).fill(Infinity),lo=new Float64Array(224).fill(-Infinity);
  for(let i=0;i<points.length;i+=3){
    const x=Math.round(left+scale*(points[i+axis]-min[axis])),y=Math.round(top+scale*(max[1]-points[i+1]));
    if(x>=0&&x<224&&y>=0&&y<=96){hi[x]=Math.min(hi[x],y);lo[x]=Math.max(lo[x],y);}
  }
  // Sparse columns are joined to their nearest sampled neighbours by the SVG straight segments.
  const topLine=[],bottom=[];
  for(let x=0;x<224;x++)if(Number.isFinite(hi[x])){
    topLine.push(x+','+hi[x]);bottom.push(x+','+lo[x]);
  }
  check(topLine.length>=100,'有效轮廓不足');
  return 'M'+topLine.join(' L')+' L'+bottom.reverse().join(' L')+' Z';
}
export function outlineFromPhoneCache(bytes){
  check(bytes instanceof Uint8Array&&bytes.length<=upper);
  const blob=readBundle(bytes);
  const files=blob.nodes.filter(n=>/^CAB-[a-f0-9]+$/i.test(n.name));
  check(files.length===1);
  const a=files[0],objects=assets(blob.data.subarray(a.offset,a.offset+a.length));
  return svgPath(carPoints(objects,blob));
}
