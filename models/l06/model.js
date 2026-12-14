import * as THREE from 'three';
import {attachFoldingMirror,attachPivot,prefabParts,rigidWheel,sharpenVehicleTextures,splitSurface} from '../vehicle-parts.js';
import {exteriorPaint,mark,normalizeVehicle,showroomModel,vehicleGlass} from '../showroom-model.js';

const files=[new URL('../../assets/l06.glb',import.meta.url).href];
const up=new THREE.Vector3(0,1,0),across=new THREE.Vector3(0,0,1);
const doorKeys=['LF','LB','RF','RB'];

// Connected panels from the L06 Unity prefab. Its mirrored primitives use distinct triangle order.
const hoodFaces={
  L:[[0,1],[12117,13005],[20819,20853]],
  R:[[0,1],[12632,13520],[21151,21185]]
};
// Connected painted handle recesses, indexed by doorKeys. The lower shelf
// turns away from the side camera and fails the normal/depth test for door skins.
const handleFaces=[
  [[49,51],[52,366],[8770,8787],[9346,9586],[11658,11666]],
  [[90,92],[96,379],[10528,10547],[11794,12066],[14527,14532]],
  [[49,51],[52,366],[9420,9437],[10047,10287],[11598,11606]],
  [[90,92],[96,379],[10955,10974],[12312,12584],[14596,14601]]
];
const mirrorCapFaces={
  L:[[1,1022],[2727,2739],[5934,6449],[7807,7809],[7856,7901],[8132,8159]],
  R:[[1,1022],[2280,2292],[6021,6536],[7815,7817],[7864,7909],[8137,8164]]
};
const containsFace=(ranges,face)=>ranges.some(([first,end])=>face>=first&&face<end);

function assemble([gltf],color){
  const source=gltf.scene,car=new THREE.Group();
  const {objects,meshes}=prefabParts(gltf);

  const root='/L06/L06';
  const doorNodes=doorKeys.map(key=>objects.get(`${root}/Door/Door_${key}`));
  const trunk=objects.get(`${root}/Trunk`);
  const wheelNodes=doorKeys.map(key=>objects.get(`${root}/Wheel/A_20/A_20_${key}`));
  normalizeVehicle(car,source,Math.PI);

  const paint=exteriorPaint(color);
  paint.clearcoat=.46;
  const glass={
    windshield:vehicleGlass('windshield',.65),
    panorama:vehicleGlass('panorama',.86),
    'rear-glass':vehicleGlass('rear-glass',.78),
    'front-window':vehicleGlass('front-window',.69),
    'rear-window':vehicleGlass('rear-window',.75)
  };
  const panes=[],mirrors=[[],[]],lights=new Map(),materials=new Set();
  const fixedGlass={Glass1:'windshield',Glass2:'panorama',Glass3:'rear-glass',GlassL:'rear-window',GlassR_Mirror:'rear-window'};

  for(const {part,path} of meshes){
    const name=path.split('/').at(-1),material=part.material;
    const finish=material.name;
    const doorMatch=path.match(/\/Door_(LF|LB|RF|RB)(?:\/|$)/);
    const door=doorMatch?doorKeys.indexOf(doorMatch[1]):-1;
    const frontDoor=door===0||door===2;
    if(name==='EVE'||finish.endsWith('_Flash')&&finish!=='LightS_Flash'){
      part.visible=false;
      continue;
    }
    if(name.startsWith('DoorGlass_')){
      const role=frontDoor?'front-window':'rear-window';
      panes[door]=mark(part,role,glass[role]);
      continue;
    }
    const role=fixedGlass[name]??(name==='Trunk'&&finish==='Glass'?'rear-glass':null);
    if(role){
      mark(part,role,glass[role]);
      continue;
    }
    if(frontDoor&&(name===`Door_${doorKeys[door]}`||name===`Door_${doorKeys[door]}_Mirror`)){
      const mirror=mirrors[door/2];
      if(finish==='Mirror'||finish==='LightS_Flash')mirror.push(part);
      if(finish==='SmoothBlack'){
        const side=door===0?'L':'R';
        const local=new THREE.Vector3();
        const transform=part.matrixWorld.clone().invert();
        const split=splitSurface(part,(point,_normal,face)=>{
          if(containsFace(mirrorCapFaces[side],face))return 'cap';
          local.copy(point).applyMatrix4(transform);
          const outward=local.z*(side==='L'?1:-1);
          return local.x>.14&&local.x<.35&&local.y>.38&&outward>-.07?'housing':'fixed';
        });
        mirror.push(mark(split.cap,'mirror',paint),split.housing);
      }
    }
    if(finish==='CarPaint'){
      if(name==='Shell_L'||name==='Shell_R_Mirror'){
        const ranges=hoodFaces[name==='Shell_L'?'L':'R'];
        const panels=splitSurface(part,(_point,_normal,face)=>containsFace(ranges,face)?'hood-panel':'body');
        for(const [panel,mesh] of Object.entries(panels))mark(mesh,panel,paint);
      }else if(name==='Shell_C'){
        // The painted windshield returns face upward or inward at the A-pillar base.
        // Keep them on the side chart even when hidden in the lateral depth pass.
        const panels=splitSurface(part,({x,y,z},normal)=>
          x<-.70&&y>.95&&y<1.22&&Math.abs(z)>.70&&normal.y>0?'side-panel':'body');
        for(const [panel,mesh] of Object.entries(panels))mark(mesh,panel,paint);
      }else if(door>=0&&name.startsWith('Shell_Door_')){
        const panels=splitSurface(part,(_point,_normal,face)=>
          containsFace(handleFaces[door],face)?'side-panel':'door');
        for(const [panel,mesh] of Object.entries(panels))mark(mesh,panel,paint);
      }else if(door>=0){
        mark(part,'plain',paint);
      }else{
        mark(part,path.startsWith(`${root}/Trunk/`)?'hatch':'body',paint);
      }
    }
    if(materials.has(material))continue;
    materials.add(material);
    sharpenVehicleTextures(material);
    if(finish==='WheelTire'){
      material.color.set('#37373b');
      material.metalness=0;
      material.roughness=.73;
      material.envMapIntensity=1.8;
    }
    if(finish==='GlassLight'){
      material.opacity=.38;
      material.depthWrite=false;
      material.roughness=.17;
    }
    if(['LightF','LightF1','LightB','LightB1'].includes(finish)){
      const rear=finish.startsWith('LightB');
      material.color.set(rear?'#741521':'#acb5c3');
      material.emissive.set(rear?'#ff1732':'#e9f1ff');
      material.emissiveIntensity=0;
      lights.set(material,rear?'rear':finish==='LightF1'?'beam':'day');
    }
  }

  const pivot=(object,axis,degrees)=>attachPivot(car,object.getWorldPosition(new THREE.Vector3()),[object],axis,degrees);
  const doors=doorNodes.map((door,id)=>pivot(door,up,id<2?-56:56));
  const hatch=pivot(trunk,across,64);
  const mirrorMounts=[0,2].map((id,i)=>doorNodes[id].localToWorld(new THREE.Vector3(.16,.405,i===0?-.043:.043)));
  // The source door bases are not symmetric; mirror the calibrated +Z mount.
  const mount=mirrorMounts.find(point=>point.z>0);
  const folded=mirrors.map((parts,id)=>{
    const center=mount.clone();center.z*=Math.sign(mirrorMounts[id].z);
    return attachFoldingMirror(doors[id*2].node,center,parts,62);
  });
  const wheels=wheelNodes.map(wheel=>rigidWheel(car,[wheel],wheel.getWorldPosition(new THREE.Vector3())));
  return {car,paint,doors,hatch,panes,mirrors:folded,wheels,lights:[...lights]};
}

export default showroomModel({label:'L06',key:'l06',bodyColor:'#937eab',files,assemble,
  height:1.48,beltline:.90,roofHeight:1.30,
  // The lamp gap separates the lower skin (up to .97 m) from the upper lip (above 1.03 m).
  dimensions:{size:[4830,1905,1480],wheelbase:2900},
  lightBar:1.00,sideToHatch:true,hasSeparateHood:true});
