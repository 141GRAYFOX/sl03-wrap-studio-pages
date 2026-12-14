import * as THREE from 'three';
import {attachFoldingMirror,attachPivot,prefabParts,rigidWheel,sharpenVehicleTextures,splitSurface} from '../vehicle-parts.js';
import {exteriorPaint,mark,normalizeVehicle,showroomModel,vehicleGlass} from '../showroom-model.js';

const files=[new URL('../../assets/g318.glb',import.meta.url).href];
const up=new THREE.Vector3(0,1,0);
const doorKeys=['LF','LB','RF','RB'];
const root='/G318_ORV/G318_ORV';

// The left and right shells have the same physical panels but different primitive ordering.
const hoodFaces={
  L:[[1742,1743],[8013,10243],[11067,11111],[15446,15451],[16074,16110]],
  R:[[1806,1807],[7462,9692],[10309,10353],[14778,14783],[15547,15583]]
};
const bumperFaces={
  L:[[1743,3314],[10243,11067],[11111,11159],[15451,15469],[16397,16414]],
  R:[[1807,3357],[9692,10309],[10353,10401],[14525,14754],[14783,14800],[16397,16414]]
};
// Each entire lamp surround and lower quarter is shared by the rear and side
// projections. A per-triangle visibility test splits folds around the lights.
const rearCornerFaces={
  L:[[3314,3333],[11159,15422],[15469,16074],[16424,16517]],
  R:[[3357,3376],[10401,14522],[14800,15547],[16424,16517]]
};
const mirrorFaces={
  L:[[963,2396],[3216,3218],[12857,14106],[16273,16311],[17698,17740],[18375,18418]],
  R:[[963,2396],[3216,3218],[12786,14035],[16202,16240],[17627,17669],[18304,18347]]
};
const mirrorTrimFaces={
  L:[[2556,2557],[14193,15271],[16311,16366]],
  R:[[2556,2557],[14122,15200],[16240,16295]]
};
const hasFace=(ranges,face)=>ranges.some(([first,end])=>face>=first&&face<end);

function assemble([gltf],color){
  const source=gltf.scene,car=new THREE.Group();
  const {objects,meshes}=prefabParts(gltf);
  const doorNodes=doorKeys.map(key=>objects.get(`${root}/Door/Door_${key}`));
  const trunk=objects.get(`${root}/Trunk`);
  const wheelNodes=doorKeys.map(key=>objects.get(`${root}/Wheel/D/WheelD_${key}`));
  normalizeVehicle(car,source,Math.PI);

  const paint=exteriorPaint(color);
  const glass={
    windshield:vehicleGlass('windshield',.65),
    panorama:vehicleGlass('panorama',.82),
    'rear-glass':vehicleGlass('rear-glass',.78),
    'front-window':vehicleGlass('front-window',.65),
    'rear-window':vehicleGlass('rear-window',.76)
  };
  const glassRoles={Glass1:'windshield',Glass2:'panorama',Glass3:'panorama',Glass4:'rear-glass',Glass_L:'rear-window',Glass_R_Mirror:'rear-window'};
  const panes=[],mirrorParts=[[],[]],lights=new Map(),materials=new Set();
  const rearLights=['LightB','LightB_Flash'];
  const frontLights=['LightF0','LightF_Anim','LightF_Flash','LightT'];

  for(const {part,path} of meshes){
    const name=path.split('/').at(-1),material=part.material;
    const finish=material.name;
    const doorMatch=path.match(/\/Door_(LF|LB|RF|RB)(?:\/|$)/);
    const door=doorMatch?doorKeys.indexOf(doorMatch[1]):-1;
    const frontDoor=door===0||door===2;
    if(name.startsWith('DoorGlass_')){
      const role=frontDoor?'front-window':'rear-window';
      panes[door]=mark(part,role,glass[role]);
      continue;
    }
    const role=glassRoles[name];
    if(finish==='Glass'&&role){
      mark(part,role,glass[role]);
      continue;
    }
    if(frontDoor&&(name===`Door_${doorKeys[door]}`||name===`Door_${doorKeys[door]}_Mirror`)){
      const mirror=mirrorParts[door/2];
      if(finish==='Mirror'||finish==='LightS_Flash')mirror.push(part);
      if(finish==='PlasticBlack'){
        const side=door===0?'L':'R';
        const panels=splitSurface(part,(_point,_normal,face)=>{
          if(hasFace(mirrorFaces[side],face))return 'cap';
          return hasFace(mirrorTrimFaces[side],face)?'trim':'fixed';
        });
        // The factory mirror cap is black and can receive an independent film.
        const mirrorPaint=exteriorPaint('#202124');
        mirror.push(mark(panels.cap,'mirror',mirrorPaint),panels.trim);
      }
    }
    if(finish==='CarPaint'){
      if(name==='Shell_L'||name==='Shell_R_Mirror'){
        const side=name==='Shell_L'?'L':'R';
        const panels=splitSurface(part,({x,y},_normal,face)=>{
          if(hasFace(hoodFaces[side],face))return 'hood-panel';
          if(hasFace(bumperFaces[side],face)||(x<-2.44&&y<.73))return 'front-bumper';
          if(hasFace(rearCornerFaces[side],face))return 'rear-bumper';
          // Includes the turned-up lip just ahead of the A-pillar.
          return 'side-panel';
        });
        for(const [panel,mesh] of Object.entries(panels))mark(mesh,panel,paint);
      }else if(name==='Shell_C'){
        mark(part,'front-bumper',paint);
      }else if(name.startsWith('Shell_Ceiling_')){
        mark(part,'roof-panel',paint);
      }else if(name==='Shell_Trunk'){
        // Separate disconnected shells at the empty space behind the spare
        // and above the rear glass. Keep the paint beneath the spare on the door.
        const panels=splitSurface(part,({x,y})=>
          x>2.32?'spare-cover':y>1.7?'roof-panel':'rear-panel');
        for(const [panel,mesh] of Object.entries(panels))mark(mesh,panel,paint);
      }else if(name.startsWith('Shell_Door_')||name.startsWith('Charger_')){
        mark(part,'side-panel',paint);
      }else{
        // The other door primitive is the inner stamping, not the outer skin.
        mark(part,door>=0?'plain':'body',paint);
      }
    }
    if(materials.has(material))continue;
    materials.add(material);
    sharpenVehicleTextures(material);
    if(finish==='WheelTireAT'){
      material.color.set('#353637');
      material.roughness=.77;
      material.metalness=0;
    }
    if(finish==='GlassLight'){
      material.opacity=.34;
      material.depthWrite=false;
      material.roughness=.17;
    }
    if(rearLights.includes(finish)||frontLights.includes(finish)){
      const rear=rearLights.includes(finish);
      material.color.set(rear?'#811b24':'#bbc5d2');
      material.emissive.set(rear?'#ff2635':'#e7f2ff');
      material.emissiveIntensity=0;
      lights.set(material,rear?'rear':finish==='LightF0'?'beam':'day');
    }
  }

  const hinge=(object,degrees)=>attachPivot(car,object.getWorldPosition(new THREE.Vector3()),[object],up,degrees);
  const doors=doorNodes.map((door,id)=>hinge(door,id<2?-57:57));
  const hatch=hinge(trunk,trunk.getWorldPosition(new THREE.Vector3()).z<0?86:-86);
  const mirrorMounts=[0,2].map((id,i)=>doorNodes[id].localToWorld(new THREE.Vector3(.15,.33,i===0?-.055:.055)));
  // The source door bases are not symmetric; mirror the calibrated +Z mount.
  const mount=mirrorMounts.find(point=>point.z>0);
  const mirrors=mirrorParts.map((parts,id)=>{
    const center=mount.clone();center.z*=Math.sign(mirrorMounts[id].z);
    return attachFoldingMirror(doors[id*2].node,center,parts,58);
  });
  const wheels=wheelNodes.map(wheel=>rigidWheel(car,[wheel],wheel.getWorldPosition(new THREE.Vector3())));
  return {car,paint,doors,hatch,panes,mirrors,wheels,lights:[...lights]};
}

const model=showroomModel({label:'G318',key:'g318',bodyColor:'#f6cf3b',files,assemble,
  dimensions:{size:[5010,1985,1960],wheelbase:2880},
  height:1.96,beltline:1.33,roofHeight:1.71,lightBar:1.32,hasSeparateHood:true,sideToHatch:true,spareCover:true});
// Earlier projects saved the visible roof artwork under glass-roof, with
// an empty hidden roof slot. Never reinterpret it as the spare cover.
model.restoreSections=sections=>{
  if(!sections?.['glass-roof']||sections['spare-cover'])return sections;
  const glass=sections['glass-roof'],roof=sections.roof;
  if(!roof?.layers?.length)return {...sections,roof:glass.layers?.length||glass.color?glass:roof??glass};
  if(!glass.layers?.length&&!glass.color)return sections;
  return {...sections,roof:{...glass,color:glass.color??roof.color,
    layers:[...roof.layers,...glass.layers],active:roof.layers.length+(glass.active??0)}};
};
const showFrame=model.showFrame;
model.showFrame=(id,motion,details)=>showFrame(id===3||id===7?6:id,motion,details);
model.controls={...model.controls,hatch:{id:4,label:'侧开尾门'}};
export default model;
