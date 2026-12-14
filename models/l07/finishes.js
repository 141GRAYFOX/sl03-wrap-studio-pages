import * as THREE from 'three';
// The stock L07 calls its 2048×256 tire normal "GitiControl". The measured
// UV chart and markings match the existing generated SL03 GitiControl texture.
import {makeSL03TireTextures} from '../sl03-app/tire-textures.js';

export function l07MaterialFinishes(){
  let rubber,brake;
  return material=>{
    if(material.name==='WheelTire'){
      rubber??=makeSL03TireTextures();
      material.map=rubber.color;
      material.normalMap=rubber.normal;
      material.normalScale.set(1.74,1.74);
      material.color.setRGB(.101,.101,.101);
      material.roughness=.311;
      material.metalness=.184;
      material.envMapIntensity=1.55;
    }else if(material.name==='AlloyDark'){
      material.color.setRGB(.14,.14,.14);
      material.metalness=.864;
      material.roughness=.216;
      material.envMapIntensity=1.65;
    }else if(material.name==='BrakeDisc'){
      if(!brake){
        const w=128, pixels=new Uint8Array(w*w*4);
        for(let y=0;y<w;y++)for(let x=0;x<w;x++){
          const row=2*Math.PI*y/w, col=2*Math.PI*x/w;
          const nx=.07*Math.sin(col*11+row*3),ny=.16*Math.sin(row*29)+.07*Math.sin(row*47);
          const inv=1/Math.hypot(nx,ny,1),p=4*(y*w+x);
          pixels[p]=128+127*nx*inv;pixels[p+1]=128+127*ny*inv;pixels[p+2]=128+127*inv;pixels[p+3]=255;
        }
        brake=new THREE.DataTexture(pixels,w,w,THREE.RGBAFormat);
        brake.name='L07 preview / brushed brake rotor';
        brake.wrapS=brake.wrapT=THREE.RepeatWrapping;brake.repeat.set(1,4);
        brake.magFilter=THREE.LinearFilter;brake.minFilter=THREE.LinearMipmapLinearFilter;
        brake.generateMipmaps=true;brake.anisotropy=8;brake.needsUpdate=true;
      }
      material.normalMap=brake;material.normalScale.set(.72,.72);material.envMapIntensity=1.55;
    }
  };
}
