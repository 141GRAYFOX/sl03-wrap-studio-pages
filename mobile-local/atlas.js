// Unity RGBA32 mip chain is bottom-up. Keep a fixed atlas allocation so serialized object offsets cannot move.
export function rgbaMipChain(rgba,width,height,levels){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>4096||height>4096||
      !Number.isInteger(levels)||levels<1||levels>13||rgba.length!==width*height*4)throw Error('贴图尺寸有误');
  let size=0;
  for(let level=0;level<levels;level++)size+=Math.max(1,width>>level)*Math.max(1,height>>level)*4;
  const out=new Uint8Array(size);
  let start=0, w=width,h=height, pixels=rgba;
  for(let l=0;l<levels;l++){
    for(let row=0;row<h;row++)out.set(pixels.subarray(row*w*4,(row+1)*w*4),start+(h-1-row)*w*4);
    start+=w*h*4;
    if(l===levels-1)break;
    const nw=Math.max(1,w>>1),nh=Math.max(1,h>>1),next=new Uint8Array(nw*nh*4);
    for(let y=0;y<nh;y++)for(let x=0;x<nw;x++){
      const xx=Math.min(2*x+1,w-1),yy=Math.min(2*y+1,h-1),d=(y*nw+x)*4;
      const a=(2*y*w+2*x)*4,b=(2*y*w+xx)*4,c=(yy*w+2*x)*4,e=(yy*w+xx)*4;
      for(let k=0;k<4;k++)next[d+k]=(pixels[a+k]+pixels[b+k]+pixels[c+k]+pixels[e+k]+2)>>2;
    }
    pixels=next;w=nw;h=nh;
  }
  return out;
}
