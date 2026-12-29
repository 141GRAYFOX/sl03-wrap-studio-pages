import {layouts} from './paint-layout.js';

const view=b=>new DataView(b.buffer,b.byteOffset,b.length);
function check(ok){if(!ok)throw Error('原漆分区与模型结构不匹配，未写入手机。');}
function insert(bytes,at,extra){
  const out=new Uint8Array(bytes.length+extra.length);
  out.set(bytes.subarray(0,at));out.set(extra,at);out.set(bytes.subarray(at),at+extra.length);
  return out;
}

// Coverage is top-down, Unity UVs bottom-up. Test actual rasterized texel centers,
// not RGB differences, triangle centers or the whole bounding box.
export function coverageTest(mask,size=4096){
  check(mask?.length===size*size*4);
  return (a,b,c)=>{
    const x0=a[0]*size,y0=(1-a[1])*size,x1=b[0]*size,y1=(1-b[1])*size,x2=c[0]*size,y2=(1-c[1])*size;
    const area=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0);
    if(!area)return false;
    const left=Math.max(0,Math.ceil(Math.min(x0,x1,x2)-.5)),right=Math.min(size-1,Math.floor(Math.max(x0,x1,x2)-.5));
    const top=Math.max(0,Math.ceil(Math.min(y0,y1,y2)-.5)),bottom=Math.min(size-1,Math.floor(Math.max(y0,y1,y2)-.5));
    let blank=false,ink=false;
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      const p=4*(y*size+x);
      if(mask[p+1]||mask[p+3]!==255)continue;
      const u=(x+.5-x0)*(y2-y0)-(y+.5-y0)*(x2-x0);
      const v=(y+.5-y0)*(x1-x0)-(x+.5-x0)*(y1-y0);
      if(area>0?u>=0&&v>=0&&u+v<=area:u<=0&&v<=0&&u+v>=area){
        if(mask[p])ink=true;else blank=true;
        if(ink&&blank)return 2;
      }
    }
    return ink?1:0;
  };
}

// Split only triangles straddling a decal. Interpolate native attributes on
// existing edges, never displace the surface or add a second coplanar layer.
function partition(mesh,sections,indices,uv,slot,test){
  const m=view(mesh.bytes),num=m.getUint32(sections,true),section=sections+4+48*slot;
  const start=m.getUint32(section,true),length=m.getUint32(section+4,true);
  const indexBytes=m.getUint32(indices-4,true);
  const vertex=indices+Math.ceil(indexBytes/4)*4;
  const count=m.getUint32(vertex,true),records=vertex+68;
  const size=m.getUint32(records-4,true),stride=Math.floor((uv-records)/count);
  check(m.getUint32(vertex+4,true)===14&&records+size===uv+8*count&&[24,32].includes(stride));
  check(length%3===0&&start+length*2<=indexBytes);
  const plain=[],printed=[],midpoints=new Map(),coords=[],added=[];
  const coord=i=>coords[i]??=[m.getFloat32(uv+8*i,true),m.getFloat32(uv+8*i+4,true)];
  const row=i=>i<count?mesh.bytes.subarray(records+i*stride,records+(i+1)*stride):added[i-count];
  function midpoint(a,b){
    const key=Math.min(a,b)*65536+Math.max(a,b);
    if(midpoints.has(key))return midpoints.get(key);
    const id=count+added.length,bytes=new Uint8Array(stride),dst=view(bytes);
    const x=view(row(a)),y=view(row(b));
    for(let i=0;i<12;i+=4)dst.setFloat32(i,(x.getFloat32(i,true)+y.getFloat32(i,true))/2,true);
    for(let i=12;i<stride-4;i+=2){
      // Half-float normals and optional tangents; retain handedness at seams.
      const l=x.getFloat16(i,true),r=y.getFloat16(i,true);
      dst.setFloat16(i,i===26&&l*r<0?l:(l+r)/2,true);
    }
    for(let i=stride-4;i<stride;i++)bytes[i]=Math.round((x.getUint8(i)+y.getUint8(i))/2);
    coords[id]=coord(a).map((v,j)=>(v+coord(b)[j])/2);
    added.push(bytes);midpoints.set(key,id);
    return id;
  }
  function split(a,b,c,depth){
    const p=coord(a),q=coord(b),r=coord(c),hit=test(p,q,r);
    if(hit===2&&depth<14&&count+added.length<65535&&added.length<16000&&m.getFloat16){
      const distance=(x,y)=>(x[0]-y[0])**2+(x[1]-y[1])**2;
      const ab=distance(p,q),bc=distance(q,r),ca=distance(r,p);
      const longest=Math.max(ab,bc,ca);
      if(longest>(1.5/4096)**2){
        if(longest===bc)[a,b,c]=[b,c,a];
        else if(longest===ca)[a,b,c]=[c,a,b];
        const mid=midpoint(a,b);
        split(a,mid,c,depth+1);split(mid,b,c,depth+1);
        return;
      }
    }
    (hit?printed:plain).push(a,b,c);
  }
  for(let j=0;j<length;j+=3){
    const p=indices+start+j*2;
    split(m.getUint16(p,true),m.getUint16(p+2,true),m.getUint16(p+4,true),0);
  }
  if(!plain.length||!printed.length)return {mixed:false,paint:!!plain.length};
  const sub=mesh.bytes.slice(section,section+48);
  view(sub).setUint32(0,start+2*plain.length,true);
  view(sub).setUint32(4,printed.length,true);
  m.setUint32(section+4,plain.length,true);
  const total=count+added.length,delta=(plain.length+printed.length-length)*2;
  for(const v of [m,view(sub)]){
    const offset=v===m?section:0;
    v.setUint32(offset+16,0,true);v.setUint32(offset+20,total,true);
  }
  for(let j=0;j<num;j++){
    const at=sections+4+48*j,first=m.getUint32(at,true);
    if(first>start)m.setUint32(at,first+delta,true);
  }
  const newIndexBytes=indexBytes+delta,newVertex=indices+Math.ceil(newIndexBytes/4)*4;
  const newRecords=newVertex+68,newUV=newRecords+16*Math.ceil(total*stride/16),end=newUV+total*8;
  const bytes=new Uint8Array(end+mesh.bytes.length-records-size),dst=view(bytes);
  bytes.set(mesh.bytes.subarray(0,indices+start));
  dst.setUint32(indices-4,newIndexBytes,true);
  let cursor=indices+start;
  for(const group of [plain,printed])for(const index of group){dst.setUint16(cursor,index,true);cursor+=2;}
  bytes.set(mesh.bytes.subarray(indices+start+length*2,indices+indexBytes),cursor);
  bytes.set(mesh.bytes.subarray(vertex,records+count*stride),newVertex);
  dst.setUint32(newVertex,total,true);dst.setUint32(newRecords-4,end-newRecords,true);
  bytes.set(mesh.bytes.subarray(uv,records+size),newUV);
  for(let j=0;j<added.length;j++){
    const id=count+j;
    bytes.set(added[j],newRecords+id*stride);
    dst.setFloat32(newUV+id*8,coords[id][0],true);dst.setFloat32(newUV+id*8+4,coords[id][1],true);
  }
  bytes.set(mesh.bytes.subarray(records+size),end);
  dst.setUint32(sections,num+1,true);
  mesh.bytes=insert(bytes,sections+4+48*num,sub);
  return {mixed:true,paint:true,indices:indices+48,uv:newUV+48};
}

// Only called after both the stock hash and the fixed skeleton hash have passed.
// S7's old template overwrote both native materials. Recover their exact records.
function stockMaterial(stock,id){
  const v=view(stock),base=Number(v.getBigUint64(32));
  check(v.getUint32(8)===22&&base<stock.length);
  for(let i=48;i+24<=base;i+=4)if(v.getBigInt64(i,true)===id){
    const start=base+Number(v.getBigUint64(i+8,true)),len=v.getUint32(i+16,true);
    check(len>0&&start+len<=stock.length);
    return stock.subarray(start,start+len);
  }
  throw Error('未找到原厂车漆。');
}

// The opaque S7 template uses the original paint material names. Isolate the
// film even for full-body color replacement so the app cannot rebind its atlas
// via the factory paint preset. Full mode does not repartition any geometry.
export function isolateS7Film(data,nodes,stock,model){
  return preservePaint(data,nodes,stock,model,null,{fullFilm:true});
}
export function preservePaint(data,nodes,stock,model,mask,{fullFilm=false}={}){
  const {table,count,paint,films,rows}=layouts[model];
  check(!fullFilm||(paint===null&&/^(?:s7|s7Split|s7Glass)$/.test(model)));
  const src=view(data),base=Number(src.getBigUint64(32)),n=src.getUint32(count,true);
  check(nodes[0].offset===0&&nodes[0].length===Number(src.getBigUint64(24))&&src.getUint32(8)===22&&table+n*24<base);
  const entries=Array.from({length:n},(_,i)=>{
    const at=table+i*24,start=base+Number(src.getBigUint64(at+8,true)),len=src.getUint32(at+16,true);
    check(start+len<=nodes[0].length);
    return {id:src.getBigInt64(at,true),type:src.getUint32(at+20,true),bytes:data.subarray(start,start+len)};
  });
  const test=fullFilm?null:coverageTest(mask);
  const filmByNative=new Map();
  let film=entries[films[0]].id;
  let extra=0;
  if(paint===null){
    const sourceBody=source=>{
      const nameBytes=4+Math.ceil(view(source.bytes).getUint32(0,true)/4)*4;
      check(nameBytes<=source.bytes.length);
      return source.bytes.subarray(nameBytes);
    };
    const clones=[];
    function cloneFilm(source){
      const body=sourceBody(source);
      const equivalent=clones.find(x=>x.type===source.type&&x.body.length===body.length&&x.body.every((b,i)=>b===body[i]));
      if(equivalent)return equivalent.id;
      const id=entries[entries.length-1].id+1n;
      check(id<=0x7fffffffffffffffn&&entries.every(e=>e.id<id));
      // Preserve each distinct film's existing shader and atlas properties; only
      // change the name and object ID. Identical properties share one new film.
      const name=new TextEncoder().encode(clones.length?'Studio Film '+(clones.length+1):'Studio Film');
      const bytes=insert(body,0,new Uint8Array(4+Math.ceil(name.length/4)*4));
      view(bytes).setUint32(0,name.length,true);bytes.set(name,4);
      entries.push({...source,id,bytes});
      clones.push({id,body,type:source.type});
      return id;
    }
    if(fullFilm){
      for(const i of films){
        const source=entries[i];
        filmByNative.set(source.id,cloneFilm(source));
      }
    }else{
      const source=entries[films.find(i=>entries[i].id===-3528358297652423561n)];
      check(source);
      film=cloneFilm(source);
    }
    for(const i of films)entries[i].bytes=stockMaterial(stock,entries[i].id);
    extra=24*(entries.length-n);
  }
  const relocated=new Map();
  for(const [mi,ri,materials,sections,initialIndices,initialUV,slot,nativeIndex] of rows){
    const {indices,uv}=relocated.get(mi)??{indices:initialIndices,uv:initialUV};
    const mesh=entries[mi],renderer=entries[ri],m=view(mesh.bytes),r=view(renderer.bytes);
    const num=m.getUint32(sections,true),ptr=materials+4+12*slot;
    const native=nativeIndex===undefined?(paint===null?r.getBigInt64(ptr+4,true):entries[paint].id):entries[nativeIndex].id;
    const previous=r.getBigInt64(ptr+4,true);
    check(r.getUint32(materials,true)===num&&slot<num&&films.some(i=>entries[i].id===previous));
    if(fullFilm){
      check(filmByNative.has(previous));
      r.setBigInt64(ptr+4,filmByNative.get(previous),true);
      continue;
    }
    const result=partition(mesh,sections,indices,uv,slot,test);
    r.setBigInt64(ptr+4,result.paint?native:film,true);
    if(!result.mixed)continue;
    relocated.set(mi,{indices:result.indices,uv:result.uv});
    r.setUint32(materials,num+1,true);
    const link=new Uint8Array(12);view(link).setBigInt64(4,film,true);
    renderer.bytes=insert(renderer.bytes,materials+4+12*num,link);
  }
  // Unity serialized file v22 uses big-endian header fields and little-endian
  // object records. Move the resource stream without changing its contents.
  const align=x=>Math.ceil(x/8)*8;
  const end=entries.reduce((p,e)=>p+align(e.bytes.length),base+extra);
  const out=new Uint8Array(end+data.length-nodes[0].length),dst=view(out);
  const tail=table+24*n;
  out.set(data.subarray(0,tail));out.set(data.subarray(tail,base),tail+extra);
  dst.setUint32(20,src.getUint32(20)+extra);dst.setBigUint64(24,BigInt(end));
  dst.setBigUint64(32,BigInt(base+extra));dst.setUint32(count,entries.length,true);
  let pos=base+extra;
  for(const [i,e] of entries.entries()){
    const at=table+24*i;
    dst.setBigInt64(at,e.id,true);dst.setBigUint64(at+8,BigInt(pos-base-extra),true);
    dst.setUint32(at+16,e.bytes.length,true);dst.setUint32(at+20,e.type,true);
    out.set(e.bytes,pos);pos+=align(e.bytes.length);
  }
  out.set(data.subarray(nodes[0].length),end);
  return {data:out,nodes:nodes.map((node,i)=>i?{...node,offset:end+node.offset-nodes[0].length}:{...node,length:end})};
}
