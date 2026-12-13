// Expand only geometry routing metadata. All stock vertex records and index sources
// come from the exact original cache; UV numbers come from the user's local editor.
const valid=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const check=(condition)=>{if(!condition)throw Error('车型结构规则不匹配，未改动手机。');};
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const align16=n=>Math.ceil(n/16)*16;
function unpack(text,width,max){
  check(typeof text==='string'&&text.length<=Math.ceil(max*width/3)*4);
  const bytes=Uint8Array.from(atob(text),x=>x.charCodeAt(0));
  check(bytes.length%width===0&&bytes.length/width<=max);
  return {v:view(bytes),count:bytes.length/width};
}
function half(n){
  const sign=n&0x8000?-1:1,exponent=(n>>>10)&31,mantissa=n&1023;
  check(exponent!==31);
  return sign*(exponent===0?mantissa*2**-24:(1+mantissa/1024)*2**(exponent-15));
}
// Reuse editor triangle corners for retessellated panels in the split-shell S7.
export function extendProjection(coordinates,count,projected){
  check(valid(count,2_000_000)&&coordinates instanceof Float32Array&&coordinates.length===2*count);
  if(!projected)return coordinates;
  const {v,count:n}=unpack(projected,12,2_000_000-count);
  const out=new Float32Array(2*(count+n));out.set(coordinates);
  for(let i=0;i<n;i++){
    const p=i*12,a=v.getUint32(p,true),x=v.getFloat32(p+4,true),y=v.getFloat32(p+8,true);
    check(a%3===0&&a+2<count&&Math.abs(x)<=2&&Math.abs(y)<=2);
    for(let c=0;c<2;c++){
      const j=2*a+c,b=coordinates[j];
      out[2*(count+i)+c]=b+x*(coordinates[j+2]-b)+y*(coordinates[j+4]-b);
    }
  }
  return out;
}
export function createStructuralWriter(original,result,coordinates,count){
  check(valid(count,2_000_000)&&coordinates instanceof Float32Array&&coordinates.length===2*count);
  const src=view(original),dst=view(result);
  let literals=0;
  const copy=(from,length,to)=>{
    check(valid(from,original.length)&&valid(length,original.length-from)&&valid(length,result.length-to));
    result.set(original.subarray(from,from+length),to);
  };
  return (op,output)=>{
    const tag=op[0];
    if(tag==='fields'){
      const values=op[1];
      check(Array.isArray(values)&&values.length<=96&&valid(values.length,result.length-output)&&values.every(x=>valid(x,255)));
      literals+=values.length;check(literals<32000);result.set(values,output);
      return values.length;
    }
    if(tag==='zero'){
      const len=op[1];check(valid(len,7)&&valid(len,result.length-output));
      return len;
    }
    if(tag==='indices'){
      const [,from,oldWidth,newWidth,entries,faceData,changeData,outputCount=entries]=op;
      check([2,4].includes(oldWidth)&&[2,4].includes(newWidth)&&valid(entries,1_800_000)&&entries%3===0);
      // A glass pane may reuse its triangles once for a transparent film.
      check(valid(outputCount,entries*2)&&outputCount>=entries&&outputCount%3===0);
      check(valid(from,original.length)&&valid(entries*oldWidth,original.length-from)&&valid(outputCount*newWidth,result.length-output));
      const order=unpack(faceData,4,outputCount/3),deltas=unpack(changeData,4,outputCount);
      check(order.count===outputCount/3&&deltas.count===outputCount);
      for(let i=0;i<order.count;i++){
        const face=order.v.getUint32(i*4,true);check(face<entries/3);
        for(let j=0;j<3;j++){
          const p=from+(face*3+j)*oldWidth, target=output+(i*3+j)*newWidth;
          const prior=oldWidth===2?src.getUint16(p,true):src.getUint32(p,true);
          const next=prior+deltas.v.getInt32((i*3+j)*4,true);
          check(valid(next,newWidth===2?65535:0xffffffff));
          if(newWidth===2)dst.setUint16(target,next,true);else dst.setUint32(target,next,true);
        }
      }
      return outputCount*newWidth;
    }
    if(tag==='vertices'){
      const [,from,stride,rowSize,initial,copyData,routing]=op;
      check(valid(from,original.length)&&valid(stride,128)&&rowSize>0&&(stride===rowSize||stride===rowSize+4)
        &&valid(initial,65535)&&valid(initial*stride,original.length-from));
      const copies=unpack(copyData,2,65535-initial),total=initial+copies.count;
      const uv=unpack(routing,4,total),uvStart=align16(total*rowSize),bytes=uvStart+8*total;
      check(uv.count===total&&valid(bytes,result.length-output));
      if(stride===rowSize)copy(from,initial*stride,output);
      else for(let i=0;i<initial;i++)copy(from+i*stride,rowSize,output+i*rowSize);
      for(let i=0;i<copies.count;i++){
        const source=copies.v.getUint16(i*2,true);check(source<initial);
        copy(from+source*stride,rowSize,output+(initial+i)*rowSize);
      }
      for(let i=0;i<total;i++){
        const pick=uv.v.getInt32(i*4,true),p=output+uvStart+i*8;
        let u=.875,v=.875;
        if(pick>=0){check(pick<count);u=coordinates[pick*2];v=coordinates[pick*2+1];}
        else if(pick!==-1){
          const j=-2-pick;check(j<initial&&rowSize+4===stride);
          u=half(src.getUint16(from+j*stride+rowSize,true));
          v=half(src.getUint16(from+j*stride+rowSize+2,true));
        }
        check(Number.isFinite(u)&&Number.isFinite(v));
        dst.setFloat32(p,u,true);dst.setFloat32(p+4,v,true);
      }
      return bytes;
    }
    throw Error('车型结构规则包含未知步骤。');
  };
}
