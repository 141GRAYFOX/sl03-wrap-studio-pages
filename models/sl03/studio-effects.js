import * as THREE from 'three';

export function createStudioEffects(scene){
  const beams=new THREE.Group();
  const canvas=document.createElement('canvas');
  canvas.width=128;canvas.height=256;
  const ctx=canvas.getContext('2d');
  const gradient=ctx.createRadialGradient(64,128,0,64,128,64);
  gradient.addColorStop(0,'rgba(230,235,255,.9)');
  gradient.addColorStop(.4,'rgba(225,233,255,.45)');
  gradient.addColorStop(1,'rgba(225,233,255,0)');
  ctx.save();ctx.scale(1,2);ctx.translate(0,-64);ctx.fillStyle=gradient;ctx.fillRect(0,64,128,128);ctx.restore();
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  for (const side of [-1,1]) {
    const beam=new THREE.Mesh(new THREE.PlaneGeometry(4.8,1.8),new THREE.MeshBasicMaterial({map,transparent:true,opacity:.52,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));
    beam.rotation.x=-Math.PI/2;
    beam.position.set(-3.9,.013,side*.63);
    beam.renderOrder=2;
    beams.add(beam);
  }
  beams.visible=false;
  scene.add(beams);
  const trails=new THREE.Group(), streaks=[];
  const material=new THREE.LineBasicMaterial({color:0x74c8ef,transparent:true,opacity:.5,depthWrite:false});
  for(let i=0;i<21;i++){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(24),3));
    const line=new THREE.Line(geometry,material);
    line.frustumCulled=false;
    trails.add(line);
    streaks.push(line);
  }
  scene.add(trails);
  let elapsed=0;
  return {
    beams(value){beams.visible=value;},
    drive(active,speed,delta){
      trails.visible=active;
      if(!active)return;
      elapsed+=delta*(1.3+speed*.045);
      streaks.forEach((line,i)=>{
        const row=i%7, lane=Math.floor(i/7);
        const path=line.geometry.attributes.position;
        const start=-4.5+(elapsed+row*1.4+lane*.65)%9;
        for(let j=0;j<8;j++){
          const x=start+j*.12;
          const bulge=Math.exp(-((x/2.1)**4));
          const offset=(row%3)*.10;
          path.setXYZ(j,x,lane===0?1.57+offset+bulge*.21:.54+offset+.21*bulge,lane===0?(row-3)*.18:(lane===1?1:-1)*(1.02+offset+.16*bulge));
        }
        path.needsUpdate=true;
      });
    }
  };
}
