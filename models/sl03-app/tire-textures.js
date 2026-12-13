import * as THREE from 'three';

// Preview-only rubber relief, constructed in the factory tire's existing
// cylindrical UV chart. No original App images are embedded in the site.
const width=2048,height=256;

export function makeSL03TireTextures(){
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#929292';ctx.fillRect(0,0,width,height);
  const h=(x,y,w,n,tone)=>{ctx.fillStyle=String.fromCharCode(35)+tone.toString(16).padStart(2,'0').repeat(3);ctx.fillRect(x,y,w,n);};
  h(0,111,width,4,93);h(0,116,width,2,188);
  h(0,128,width,3,94);h(0,132,width,2,173);
  h(0,242,width,2,116);h(0,248,width,3,86);
  ctx.lineWidth=3.2;ctx.strokeStyle='#606060';
  for(let x=0;x<width+16;x+=32){
    ctx.beginPath();ctx.moveTo(x-7,0);ctx.quadraticCurveTo(x+7,30,x+.5,56);ctx.lineTo(x-1,106);ctx.stroke();
  }
  h(0,12,width,4,84);h(0,17,width,2,168);
  for(const x of [81,571,1058,1555]){
    ctx.fillStyle='#858585';
    ctx.beginPath();ctx.moveTo(x,137);ctx.lineTo(x+373,137);ctx.lineTo(x+353,184);ctx.lineTo(x+18,184);ctx.closePath();ctx.fill();
    ctx.save();ctx.clip();
    h(x,178,375,2,108);h(x,182,375,1,174);
    for(let ox=12;ox<373;ox+=7)for(let oy=4;oy<36;oy+=6)h(x+ox,yFor(oy,ox),1.6,1.5,122);
    ctx.restore();
  }
  function yFor(oy,ox){return 139+oy+1.8*Math.sin(ox*.46);}
  function emboss(text,x,y,size,face='600'){
    ctx.font=face+' '+size+'px Arial, sans-serif';ctx.textBaseline='alphabetic';
    ctx.strokeStyle='#696969';ctx.lineWidth=2;ctx.strokeText(text,x,y+1.2);
    ctx.fillStyle='#bfbfbf';ctx.fillText(text,x,y);
  }
  // Markings printed on the verified 19-inch SL03 App model's tire.
  emboss('GitiControl P10',112,170,34,'italic 700');
  emboss('245/45R19',470,171,31);
  emboss('GITI',794,197,61,'italic 800');
  emboss('OUTSIDE',1110,161,24);
  emboss('245/45R19  100W XL',1236,218,23);
  emboss('GitiControl P10',1672,176,32,'italic 700');
  emboss('RADIAL TUBELESS',125,223,20);
  emboss('EXTRA LOAD',1594,225,18);
  const hmap=ctx.getImageData(0,0,width,height).data;
  const normal=new Uint8Array(hmap.length), color=new Uint8Array(hmap.length);
  const at=(x,y)=>hmap[(Math.max(0,Math.min(height-1,y))*width+(x+width)%width)*4];
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=(y*width+x)*4,v=at(x,y);
    const dx=(at(x-1,y)-at(x+1,y))*.012,dy=(at(x,y+1)-at(x,y-1))*.012;
    const n=1/Math.hypot(dx,dy,1);
    normal[p]=128+127*dx*n;normal[p+1]=128+127*dy*n;normal[p+2]=128+127*n;normal[p+3]=255;
    // Linear color contrast under embossed lettering remains visible head-on.
    const relief=Math.max(99,Math.min(239,175+(v-146)*(y>135?1.05:.64)));
    color[p]=color[p+1]=color[p+2]=relief;color[p+3]=255;
  }
  function tex(array,name){
    const t=new THREE.DataTexture(array,width,height,THREE.RGBAFormat);
    t.name=name;t.wrapS=THREE.RepeatWrapping;t.wrapT=THREE.ClampToEdgeWrapping;
    t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;
    t.generateMipmaps=true;t.anisotropy=8;t.needsUpdate=true;return t;
  }
  return {color:tex(color,'SL03 23 / Tire color and markings'),normal:tex(normal,'SL03 23 / Tire tread and emboss')};
}
