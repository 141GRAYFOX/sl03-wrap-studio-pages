import * as THREE from 'three';
import {makeSL03TireTextures} from './tire-textures.js';

// Web-only finishes by the App model's original material roles. The model's
// geometry, UVs and hardware-specific cache are not part of this translation.
const surfaces={
  '1_车身_黑色塑料':['Satin trim',0x292d34,.06,.61,.09,1.85],
  '1_车身_前进气格栅':['Grille',0x3f4248,.24,.43,.12,2.5,'grille'],
  '1_车身_前进气格栅2':['Grille inset',0x565a60,.30,.43,.15,2.5,'grille'],
  '1_车身_钢琴漆':['Gloss trim',0x191d25,.23,.24,.58,3.05],
  '1_车身_车门柱':['Pillars',0x292b32,.58,.25,.44,2.9],
  '1_车身_边条':['Bright trim',0x9fa8b4,.84,.24,.29,3.8],
  '1_车身_车标':['Badge',0xc0cbd8,.88,.19,.28,3.95],
  '1_车身_车牌':['Plate',0x343947,.41,.4,.13,2.2],
  '1_车身_车底':['Underbody',0x24262a,.15,.69,.02,1.35],
  '2_玻璃_后视镜':['Mirror',0xaab6c7,.90,.12,.36,4],
  '3_车灯_前车灯网格':['Headlamp detail',0x748ba6,.49,.26,.38,3.2,'lens'],
  '3_车灯_车大灯':['Projector',0xb4c4d4,.75,.17,.5,3.8,'lens'],
  '3_车灯_白色':['Daylight strip',0xc2d0df,.18,.23,.48,3.2],
  '3_车灯_红色尾灯':['Tail lamp',0x8b2029,.29,.24,.51,2.85,'lens'],
  '3_车灯_红色':['Red insert',0xa53038,.23,.3,.34,2.8,'lens'],
  '3_车灯_红色警示灯':['Marker',0x751820,.24,.32,.3,2.55],
  '3_车灯_反光贴':['Reflector',0x8f2028,.45,.35,.24,2.25,'lens'],
  '3_车灯_转向灯':['Turn lens',0x967448,.53,.28,.39,2.95],
  '2_车灯_门把手灯':['Handle light',0x93a9bc,.30,.22,.38,3],
  'LightF_Flash':['Front insert',0x8096ad,.46,.28,.37,3],
  'LightB_Flash':['Rear insert',0x65202e,.36,.29,.42,2.9],
  'LightS_Flash':['Mirror insert',0x8696a7,.42,.26,.41,2.9],
  '4_轮胎_轮毂暗面':['Machined alloy',0x626872,.86,.26,.22,3.0],
  '4_轮胎_轮面':['Rubber',0x414247,.07,.73,.06,1.82,'rubber'],
  '0_车内_黑色塑料':['Cabin trim',0x33363d,.10,.57,.10,1.9],
  '0_车内_金属':['Cabin metal',0x8995a1,.72,.33,.16,2.75],
  '0_车内_白色':['Cabin accent',0x9d9ca0,.17,.46,.12,1.9],
  '0_车内_刹车黑色':['Brake trim',0x3b414a,.51,.41,.15,2.25],
  '0_车内_安全带':['Seat belt',0x353846,.05,.7,0,1.65],
  '0_车内_屏幕':['Screen',0x191f2b,.37,.20,.52,2.8]
};
const leather=['Leather',0x454147,.04,.64,.13,2.15,'leather'];

function grilleMesh(){
  const n=128,bytes=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    // Neutral patterned holes, aligned to the existing grille UVs.
    const row=Math.floor(y/16),u=((x+(row%2)*8)%16-7.5)/8,v=(y%16-7.5)/8;
    const radius=Math.max(Math.abs(u),Math.abs(u)*.5+Math.abs(v)*.866);
    const value=radius<.62?58:radius<.76?102:radius<.88?195:151;
    const p=(y*n+x)*4; bytes[p]=bytes[p+1]=bytes[p+2]=value;bytes[p+3]=255;
  }
  const tex=new THREE.DataTexture(bytes,n,n,THREE.RGBAFormat);
  tex.name='SL03 preview procedural grille';
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
  tex.magFilter=THREE.LinearFilter;tex.minFilter=THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;tex.anisotropy=8;tex.needsUpdate=true;
  return tex;
}

function relief(kind){
  const n=128,bytes=new Uint8Array(n*n*4);
  const tau=2*Math.PI/n;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=x*tau,v=y*tau;
    const a=kind==='lens'?.14*Math.sin(u*9+v*.5):
      kind==='rubber'?.12*Math.cos(u*8+Math.sin(v*3)):.06*Math.sin(u*13+v*11);
    const b=kind==='lens'?.06*Math.cos(v*8):kind==='rubber'?.10*Math.sin(v*8+u*4):.06*Math.cos(v*15-u*11);
    const p=(y*n+x)*4;
    bytes[p]=128+a*127;bytes[p+1]=128+b*127;bytes[p+2]=255;bytes[p+3]=255;
  }
  const texture=new THREE.DataTexture(bytes,n,n,THREE.RGBAFormat);
  texture.name='SL03 preview procedural '+kind;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;texture.anisotropy=8;texture.needsUpdate=true;
  return texture;
}

export function createSL03AppFinishes(){
  const materials=new Map(),maps=new Map();
  let tire;
  return (part,finish)=>{
    const lens=finish==='2_玻璃_车灯';
    const spec=finish.startsWith('0_车内_')&&finish.includes('皮革')?leather:surfaces[finish];
    if(!lens&&!spec)return;
    const hasUv=Boolean(part.geometry.getAttribute('uv')),key=finish+':'+hasUv;
    let mat=materials.get(key);
    if(!mat){
      if(lens)mat=new THREE.MeshPhysicalMaterial({
        name:'SL03 23 / Lens',color:0x9cb0ca,metalness:.15,roughness:.09,
        clearcoat:.87,clearcoatRoughness:.10,transparent:true,opacity:.37,depthWrite:false,envMapIntensity:3.4
      });
      else{
        const [name,color,metalness,roughness,clearcoat,envMapIntensity,detail]=spec;
        mat=new THREE.MeshPhysicalMaterial({name:'SL03 23 / '+name,color,metalness,roughness,clearcoat,clearcoatRoughness:.17,envMapIntensity});
        if(detail==='rubber'&&hasUv){
          tire??=makeSL03TireTextures();
          mat.map=tire.color;
          mat.normalMap=tire.normal;
          mat.normalScale.setScalar(1.27);
        }else if(detail&&hasUv){
          if(!maps.has(detail))maps.set(detail,detail==='grille'?grilleMesh():relief(detail));
          if(detail==='grille')mat.map=maps.get(detail);
          else{
            mat.normalMap=maps.get(detail);
            mat.normalScale.setScalar(detail==='lens'?.26:detail==='rubber'?.55:.33);
          }
        }
      }
      materials.set(key,mat);
    }
    part.material=mat;
  };
}
