// Unity RGBA32 mip chain is bottom-up. Keep a fixed atlas allocation so serialized object offsets cannot move.
// Keep ink color through linear sampling at a transparent edge without adding opacity.
// Work within each vehicle chart so an adjacent panel cannot contribute its color.
function padClearInk(out,offset,w,h,tile){
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=offset+(y*w+x)*4;
    if(out[p+3])continue;
    const left=x%tile,x1=left>0?x-1:x,x2=left<tile-1&&x+1<w?x+1:x;
    const top=y%tile,y1=top>0?y-1:y,y2=top<tile-1&&y+1<h?y+1:y;
    let sum=0,r=0,g=0,b=0;
    for(let yy=y1;yy<=y2;yy++)for(let xx=x1;xx<=x2;xx++){
      const q=offset+(yy*w+xx)*4, a=out[q+3];
      if(!a)continue;
      sum+=a;r+=out[q]*a;g+=out[q+1]*a;b+=out[q+2]*a;
    }
    if(sum){out[p]=Math.round(r/sum);out[p+1]=Math.round(g/sum);out[p+2]=Math.round(b/sum);}
  }
}

export function rgbaMipChain(rgba,width,height,levels,{transparentTile,onLevel}={}){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>4096||height>4096||
      !Number.isInteger(levels)||levels<1||levels>13||rgba.length!==width*height*4)throw Error('贴图尺寸有误');
  if(transparentTile!==undefined&&(!Number.isInteger(transparentTile)||transparentTile<1||
      width%transparentTile||height%transparentTile))throw Error('Invalid transparent atlas tile size');
  let size=0;
  for(let level=0;level<levels;level++)size+=Math.max(1,width>>level)*Math.max(1,height>>level)*4;
  const out=new Uint8Array(size);
  let start=0, w=width,h=height, pixels=rgba;
  for(let l=0;l<levels;l++){
    for(let row=0;row<h;row++)out.set(pixels.subarray(row*w*4,(row+1)*w*4),start+(h-1-row)*w*4);
    if(transparentTile)padClearInk(out,start,w,h,Math.max(1,transparentTile>>l));
    start+=w*h*4;
    onLevel?.(l+1,levels);
    if(l===levels-1)break;
    const nw=Math.max(1,w>>1),nh=Math.max(1,h>>1),next=new Uint8Array(nw*nh*4);
    for(let y=0;y<nh;y++)for(let x=0;x<nw;x++){
      const xx=Math.min(2*x+1,w-1),yy=Math.min(2*y+1,h-1),d=(y*nw+x)*4;
      const a=(2*y*w+2*x)*4,b=(2*y*w+xx)*4,c=(yy*w+2*x)*4,e=(yy*w+xx)*4;
      if(transparentTile){
        const aa=pixels[a+3],ab=pixels[b+3],ac=pixels[c+3],ae=pixels[e+3];
        const sum=aa+ab+ac+ae;
        if(sum)for(let k=0;k<3;k++)next[d+k]=Math.round(
          (pixels[a+k]*aa+pixels[b+k]*ab+pixels[c+k]*ac+pixels[e+k]*ae)/sum);
        next[d+3]=(sum+2)>>2;
      }else for(let k=0;k<4;k++)next[d+k]=(pixels[a+k]+pixels[b+k]+pixels[c+k]+pixels[e+k]+2)>>2;
    }
    pixels=next;w=nw;h=nh;
  }
  return out;
}
