import * as THREE from 'three';
const dir=new URL('../../assets/showroom/',import.meta.url).href;
export const paintRoughness = {gloss: 0.32, satin: 0.45, matte: 0.8};
const studios=new WeakMap();
export function loadShowroom(renderer,onProgress){
 if(!studios.has(renderer)){
   studios.set(renderer,buildShowroom(renderer,onProgress).catch(error=>{
     studios.delete(renderer);
     throw error;
   }));
 }
 return studios.get(renderer).then(result=>{onProgress?.(1,1);return result;});
}
async function buildShowroom(renderer,onProgress){
 const response=await fetch(dir+'materials.json');if(!response.ok)throw Error('展厅材质配置加载失败');const config=await response.json();
 const keys=new Set();for(const v of Object.values(config))for(const key of ['aoMap','diffuseMap','normalMap','emissiveMap'])if(v[key])keys.add(v[key]);
 const faces=['89099009-decoded.png','89099010-decoded.png','89099008-decoded.png','89099011-decoded.png','89099006-decoded.png','89099007-decoded.png'];
 const manager=new THREE.LoadingManager();
 const total=1+keys.size+faces.length;
 onProgress?.(1,total);
 manager.onProgress=(_,loaded)=>onProgress?.(1+loaded,total);
 const loader=new THREE.TextureLoader(manager),maps={};
 const materials=Promise.all([...keys].map(async file=>{const tex=await loader.loadAsync(dir+file);tex.flipY=false;tex.colorSpace=(file==='89098876.jpg'||['89098979.jpg','89098980.jpg','89098981.jpg','89098982.jpg'].includes(file))?THREE.SRGBColorSpace:THREE.NoColorSpace;maps[file]=tex}));
 const [cube]=await Promise.all([new THREE.CubeTextureLoader(manager).setPath(dir).loadAsync(faces),materials]);
 cube.colorSpace=THREE.SRGBColorSpace;const pmrem=new THREE.PMREMGenerator(renderer);const env=pmrem.fromCubemap(cube).texture;pmrem.dispose();cube.dispose();
 for(const texture of Object.values(maps))texture.userData.sharedShowroom=true;
 return {config,maps,env};
}
export function applyShowroom(car,showroom,paintColor,patch){
 const materials=new Map();let painted=0;
 car.traverse(o=>{if(!o.isMesh)return;const uv=o.geometry.getAttribute('uv');if(uv&&!o.geometry.getAttribute('uv1'))o.geometry.setAttribute('uv1',uv);
  const original=Array.isArray(o.material)?o.material:[o.material];o.material=original.map(old=>{const d=showroom.config[old.name];if(!d)return old;if(materials.has(old.name))return materials.get(old.name);
   const c=d.diffuse||[.4,.4,.4],color=new THREE.Color().setRGB(c[0],c[1],c[2],THREE.SRGBColorSpace),gloss=d.shininess??40,roughness=Math.max(.12,Math.min(.95,Math.sqrt(2/(Math.pow(2,gloss*.1)+2))));
   const mat=new THREE.MeshPhysicalMaterial({name:old.name,color,metalness:d.useMetalness?d.metalness??0:0,roughness,side:d.cull===0?THREE.DoubleSide:THREE.FrontSide,envMapIntensity:4.2});
   if(d.aoMap){mat.aoMap=showroom.maps[d.aoMap];mat.aoMapIntensity=1}if(d.diffuseMap)mat.map=showroom.maps[d.diffuseMap];if(d.normalMap){mat.normalMap=showroom.maps[d.normalMap];mat.normalScale.set(.65,.65)}
   if(d.emissiveMap){mat.emissiveMap=showroom.maps[d.emissiveMap];mat.emissive.setRGB(1,1,1);mat.emissiveIntensity=.72;mat.metalness=0}
   if(old.name==='windows_m'||old.name==='trans_side_m'){mat.transparent=true;mat.opacity=.88;mat.depthWrite=false;mat.metalness=.15;mat.roughness=.12;mat.color.set('#252a30');mat.envMapIntensity=3.5}
   if(old.name==='trans_white_m'){mat.transparent=true;mat.depthWrite=false;mat.blending=THREE.CustomBlending;mat.blendSrc=THREE.OneFactor;mat.blendDst=THREE.OneMinusSrcColorFactor;mat.blendEquation=THREE.AddEquation;mat.side=THREE.DoubleSide}
   if(old.name==='tire_m'){mat.metalness=0;mat.roughness=.79}
   if(old.name==='A1_car_paint_m'){mat.color.set(paintColor);mat.metalness=.3;mat.roughness=paintRoughness.gloss;mat.clearcoat=.15;mat.clearcoatRoughness=.08;painted++}
   if(old.name==='A1_car_paint_m'||old.name==='windows_m')patch(mat);
   materials.set(old.name,mat);return mat});if(!Array.isArray(o.material)||o.material.length===1)o.material=o.material[0];
 });return {painted,materials};
}
