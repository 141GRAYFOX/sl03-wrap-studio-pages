export function transparentPaintAtlas(rgba,coverage,fallback,film){
  if(rgba.length!==coverage.length||rgba.length%4||!Array.isArray(fallback)||fallback.length!==3||
     !fallback.every(x=>Number.isInteger(x)&&x>=0&&x<=255)||!Number.isInteger(film)||film<5||film>250)
    throw Error('透明车衣覆盖数据无效。');
  const base=fallback.map(x=>srgb[x]);
  for(let p=0;p<rgba.length;p+=4){
    // Glass ink was composited over black. Only body ink includes the editor paint.
    const glass=coverage[p+1]===255;
    const alpha=(glass||coverage[p+1]===0)&&coverage[p+3]===255?coverage[p]/255:0;
    for(let c=0;c<3;c++){
      const background=glass?0:(1-alpha)*base[c];
      rgba[p+c]=alpha?encoded(Math.max(0,(srgb[rgba[p+c]]-background)/alpha)*film/100):0;
    }
    rgba[p+3]=Math.round(alpha*255);
  }
  return rgba;
}

const clamp=x=>Math.min(1,Math.max(0,x));
const srgb=new Float32Array(256).map((_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
const encoded=x=>{x=clamp(x);return Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));};

/** Convert the editor's composited color and coverage images to opaque native paint pixels. */
export function balanceAtlas(rgba,coverage,fallback,film,paint,width=4096,tile=1024,glassFilm=false,modelId){
  if(rgba.length!==width*width*4||coverage.length!==rgba.length||width%tile||
     !Array.isArray(fallback)||fallback.length!==3||!fallback.every(x=>Number.isInteger(x)&&x>=0&&x<=255)||
     ![film,paint].every(x=>Number.isInteger(x)&&x>=5&&x<=250))throw Error('贴图覆盖数据或亮度参数不匹配。');
  const base=fallback.map(x=>srgb[x]),body=base.map(x=>clamp(x*paint/100));
  const border=body.map(encoded);
  // G318 uses tile 7 for the spare cover. S05 uses tile 10 for the spoiler.
  const glassTiles=modelId==='g318'?[10,11,12,15]:modelId==='s05'?[7,11,12,15]:[7,10,11,12];
  const nearest=new Int32Array(tile*tile);
  function dist(source,x,y){
    if(!source)return 1e9;
    const sx=(source-1)%tile,sy=Math.floor((source-1)/tile);
    return (sx-x)**2+(sy-y)**2;
  }
  for(let top=0;top<width;top+=tile)for(let left=0;left<width;left+=tile){
    // The glass layers occupy dedicated tiles. Black-backed linear ink
    // is premultiplied during baking. Unity expects straight RGB and alpha.
    const slot=(width/tile-1-top/tile)*(width/tile)+left/tile;
    if(glassFilm&&glassTiles.includes(slot)){
      for(let y=top;y<top+tile;y++)for(let x=left;x<left+tile;x++){
        const p=(y*width+x)*4;
        const alpha=coverage[p+1]===255&&coverage[p+3]===255?coverage[p]:0;
        for(let c=0;c<3;c++)rgba[p+c]=alpha?encoded(srgb[rgba[p+c]]*255/alpha*film/100):0;
        rgba[p+3]=alpha;
      }
      continue;
    }
    nearest.fill(0);
    let valid=0;
    for(let y=0;y<tile;y++)for(let x=0;x<tile;x++){
      const pos=((top+y)*width+left+x)*4;
      if(coverage[pos+3]!==255||coverage[pos+1]!==0)continue;
      const a=coverage[pos]/255;
      for(let c=0;c<3;c++){
        const ink=Math.min(a,Math.max(0,srgb[rgba[pos+c]]-(1-a)*base[c]));
        rgba[pos+c]=encoded(Math.min(a,ink*film/100)+(1-a)*body[c]);
      }
      rgba[pos+3]=255;
      nearest[y*tile+x]=1+y*tile+x;
      valid++;
    }
    if(valid&&valid<nearest.length)for(const step of [1,-1]){
      for(let yi=0;yi<tile;yi++)for(let xi=0;xi<tile;xi++){
        const x=step===1?xi:tile-1-xi,y=step===1?yi:tile-1-yi;
        const i=y*tile+x;
        if(nearest[i]===i+1)continue;
        let best=nearest[i],distance=dist(best,x,y);
        // Propagate a nearby valid pixel inside the tile (bounded to a seven-pixel gutter).
        for(const [nx,ny] of [[x-step,y],[x-step,y-step],[x,y-step],[x+step,y-step]]){
          if(nx<0||nx>=tile||ny<0||ny>=tile)continue;
          const hit=nearest[ny*tile+nx],d=dist(hit,x,y);
          if(d<distance&&d<=49){best=hit;distance=d;}
        }
        nearest[i]=best;
      }
    }
    if(valid<nearest.length)for(let y=0;y<tile;y++)for(let x=0;x<tile;x++){
      const i=y*tile+x,hit=nearest[i],pos=((top+y)*width+left+x)*4;
      if(hit===i+1)continue;
      if(hit){
        const sx=(hit-1)%tile,sy=Math.floor((hit-1)/tile),from=((top+sy)*width+left+sx)*4;
        for(let c=0;c<3;c++)rgba[pos+c]=rgba[from+c];
      }else for(let c=0;c<3;c++)rgba[pos+c]=border[c];
      rgba[pos+3]=255;
    }
  }
  return rgba;
}
