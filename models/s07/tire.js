import * as THREE from 'three';

// Original rubber UV: upper half is the tread, lower half both sidewalls.
// This repeatable relief is painted digitally; no App texture pixels are copied.
export function s07Rubber(){
  const w=2048,h=256,canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const c=canvas.getContext('2d',{willReadFrequently:true});
  const band=(y,h,tone)=>{c.fillStyle=tone;c.fillRect(0,y,w,h);};
  band(0,h,'#929292');
  for(const y of [8,52,97,130,242]){
    band(y,3,'#555');band(y+3,2,'#aaa');
  }
  for(let i=-1;i<=64;i++){
    const x=i*32+(i%2?4:0);
    c.strokeStyle='#545454';c.lineWidth=3.5;
    c.beginPath();c.moveTo(x+7,0);c.lineTo(x+3,33);c.lineTo(x+9,52);
    c.moveTo(x+10,55);c.lineTo(x+14,78);c.lineTo(x+8,98);
    c.moveTo(x+8,99);c.lineTo(x-3,130);c.stroke();
    c.strokeStyle='#737373';c.lineWidth=1;c.beginPath();
    c.moveTo(x+7,34);c.lineTo(x+33,29);c.moveTo(x+16,77);c.lineTo(x+39,81);c.stroke();
  }
  for(let x=14;x<w-110;x+=11)for(let y=153;y<=211;y+=8){
    c.fillStyle=(x%3?'#8b8b8':'#a0a0a0');c.fillRect(x,y+2*Math.sin(x),2,1.6);
  }
  const emboss=(text,x,y,font)=>{
    c.font=font+' Arial, sans-serif';c.lineWidth=2.3;c.strokeStyle='#666';
    c.strokeText(text,x,y+1.4);c.fillStyle='#c9c9c9';c.fillText(text,x,y);
  };
  emboss('Continental',580,190,'bold 53px');
  emboss('Continental',1605,197,'bold 45px');
  emboss('RADIAL TUBELESS',41,183,'600 24px');
  emboss('OUTSIDE',1009,173,'600 28px');
  emboss('SAFETY WARNING',1310,173,'600 20px');
  emboss('MADE FOR TUBELESS WHEELS',1184,212,'600 17px');
  const a=c.getImageData(0,0,w,h).data;
  const normal=new Uint8Array(a.length),color=new Uint8Array(a.length);
  const at=(x,y)=>a[(Math.max(0,Math.min(h-1,y))*w+(x+w)%w)*4];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=(y*w+x)*4;
    const dx=(at(x-1,y)-at(x+1,y))*.014,dy=(at(x,y+1)-at(x,y-1))*.014;
    const d=127/Math.hypot(dx,dy,1);
    normal[p]=128+dx*d;normal[p+1]=128+dy*d;normal[p+2]=128+d;normal[p+3]=255;
    const v=Math.max(92,Math.min(245,183+(at(x,y)-146)*(y>130?1.05:.49)));
    color[p]=color[p+1]=color[p+2]=v;color[p+3]=255;
  }
  const texture=(pixels,name)=>{
    const t=new THREE.DataTexture(pixels,w,h,THREE.RGBAFormat);
    t.name=name;t.generateMipmaps=true;t.wrapS=THREE.RepeatWrapping;
    t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.anisotropy=8;t.needsUpdate=true;
    return t;
  };
  return {normal:texture(normal,'S07 / Tire tread and emboss'),color:texture(color,'S07 / Tire color and markings')};
}
