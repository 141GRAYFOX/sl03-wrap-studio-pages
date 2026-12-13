import * as THREE from 'three';
import {attachPivot,rigidWheel,splitSurface} from '../vehicle-parts.js';
import {exteriorPaint,mark,normalizeVehicle,showroomModel,vehicleGlass} from '../showroom-model.js';

const files=[new URL('../../assets/s7.glb',import.meta.url).href];
const up=new THREE.Vector3(0,1,0),across=new THREE.Vector3(0,0,1);
const mirrorHousingFaces={first:1449,end:4327};

function bodyPanel(face,left){
  // The two sides share the same panels, but the mirrored primitive orders some faces differently.
  const hoodStart=left?2190:2446, rearStart=left?5454:5712;
  const frontStart=left?9878:10136, rearSill=left?17166:16212;
  const hoodEdge=left?19957:20359, hoodEnd=left?19969:20369;
  if(face<748||(face>=rearSill&&face<rearSill+329))return 'plain';
  if(face<hoodStart||(face>=hoodEnd&&face<20369)||(!left&&face>=16541&&face<16685))return 'door-jamb';
  if(face<rearStart||(face>=hoodEdge&&face<hoodEnd))return 'hood';
  if(face<frontStart)return 'rear-bumper';
  if(face<hoodEdge||face>=33376)return 'front-bumper';
  if(face>=24667)return 'side-panel';
  return 'roof-rail';
}

function assemble([gltf],color){
  const source=gltf.scene,car=new THREE.Group(),names=new Map();
  source.traverse(object=>{
    const index=gltf.parser.associations.get(object)?.nodes;
    const name=gltf.parser.json.nodes[index]?.name;
    if(name)names.set(name.split('/').at(-1),object);
  });
  names.get('B_20')?.removeFromParent();
  names.get('C_21')?.removeFromParent();
  source.updateMatrixWorld(true);
  const paint=exteriorPaint(color);
  const windshield=vehicleGlass('windshield',.58), sideGlass=vehicleGlass('rear-window',.77);
  const roofGlass=vehicleGlass('panorama',.86), backGlass=vehicleGlass('rear-glass',.84);
  const frontGlass=vehicleGlass('front-window',.69);
  const lights=new Map();
  const panes=[],mirrorParts=[];
  const doorKeys=['LF','LB','RF','RB'];
  const doorNodes=doorKeys.map(key=>names.get('Door_'+key));
  const trunk=names.get('Trunk');
  const fixed=[];

  for(const [id,door] of doorNodes.entries()){
    const front=id%2===0;
    const panel=[],sideMirror=[];
    let mirrorTrim;
    door.traverse(part=>{
      if(!part.isMesh)return;
      const name=part.material.name;
      if(name.includes('车身_车漆'))panel.push(part);
      if(name.includes('车窗'))panes[id]=mark(part,front?'front-window':'rear-window',front?frontGlass:sideGlass);
      if(!front)return;
      if(name.includes('后视镜')||name==='LightS_Flash')sideMirror.push(part);
      if(name.includes('车身_钢琴漆')&&part.geometry.index.count===5294*3)mirrorTrim=part;
    });
    for (const part of panel) {
      const left=id<2;
      const split=splitSurface(part,(_p,_n,face)=>{
        if(!front)return face<637?'plain':'paint';
        if(face>=5388)return 'mirror';
        const inner=left?face<556:face<496||(face>=4818&&face<4878);
        return inner?'plain':'paint';
      });
      mark(split.plain,'plain',paint);
      mark(split.paint,'door',paint);
      if(split.mirror)sideMirror.push(mark(split.mirror,'mirror',paint));
    }
    if(mirrorTrim){
      // The source primitive also contains the window seal and the stationary mirror stalk.
      const {first,end}=mirrorHousingFaces;
      const {housing}=splitSurface(mirrorTrim,(_p,_n,face)=>face>=first&&face<end?'housing':'fixed');
      sideMirror.push(housing);
    }
    if(front)mirrorParts.push(sideMirror);
  }
  trunk.traverse(part=>{
    if(!part.isMesh)return;
    if(part.material.name.includes('天窗后备箱'))mark(part,'rear-glass',backGlass);
  });
  const trunkPanels=splitSurface(trunk.getObjectByName('Trunk_5'),(_p,_n,face)=>{
    // The two painted upper corners continue the side artwork and move with the hatch.
    if(face>=2319&&face<2995)return 'side-panel';
    if((face>=322&&face<2319)||(face>=2995&&face<3379))return 'plain';
    return face>=3379&&face<9107?'rear-panel':'tailgate-panel';
  });
  for(const [role,part] of Object.entries(trunkPanels))mark(part,role,paint);

  const seen=new Set();
  source.traverse(part=>{
    if(!part.isMesh)return;
    const material=part.material,name=material.name;
    if(name==='Shadow'||name.includes('Flash')||name.includes('门把手灯')){part.visible=false;return;}
    if(name.includes('车身_车漆'))fixed.push(part);
    if(name.includes('玻璃_前挡风'))mark(part,'windshield',windshield);
    if(name.includes('玻璃_天窗后备箱'))mark(part,'panorama',roofGlass);
    if(name.includes('玻璃_后车窗'))mark(part,'rear-window',sideGlass);
    if(seen.has(material))return;
    seen.add(material);
    if(name.includes('轮胎'))material.envMapIntensity=2.10;
    if(name.includes('轮毂暗面')){material.color.multiplyScalar(1.55);material.roughness=.53;}
    if(name.includes('车内')){material.envMapIntensity=.65;material.side=THREE.DoubleSide;}
    if(name.includes('车灯玻璃')){
      material.transparent=true;material.opacity=.32;material.depthWrite=false;material.transmission=0;
      material.color.set('#7b8694');material.roughness=.19;
    }
    if(name.includes('车灯_后红色')){
      material.color.set('#650d19');material.emissive.set('#ff1728');material.emissiveIntensity=0;lights.set(material,'rear');
    }else if(name.includes('车灯_前大灯')||name.includes('车灯_前白色')){
      material.color.set('#b6c0cb');material.emissive.set('#e9f3ff');material.emissiveIntensity=0;
      lights.set(material,name.includes('前大灯')?'beam':'day');
    }
  });
  for(const part of fixed){
    if(/Body_[LR]0/.test(part.name)&&part.geometry.index.count===33392*3){
      const left=part.name.includes('Body_L0');
      const panels=splitSurface(part,(_p,_n,face)=>bodyPanel(face,left));
      for(const [role,panel] of Object.entries(panels))mark(panel,role==='door-jamb'?'plain':role,paint);
    }else mark(part,'body',paint);
  }

  normalizeVehicle(car,source,Math.PI);
  const world=xyz=>source.localToWorld(new THREE.Vector3(...xyz));
  const doorLocations=[[.493,.94,-.916],[-.591,.95,-.919],[.493,.94,.916],[-.591,.95,.919]];
  const doors=doorNodes.map((door,id)=>attachPivot(car,world(doorLocations[id]),[door],up,id<2?-58:58));
  const hatch=attachPivot(car,world([-1.820,1.522,0]),[trunk],across,64);
  const mirrors=mirrorParts.map((parts,id)=>attachPivot(doors[id*2].node,world([.30,1.161,id===0?-.896:.896]),parts,up,id===0?62:-62));
  const wheels=['LF','LB','RF','RB'].map(key=>{
    const wheel=names.get('A_19_'+key);
    const center=new THREE.Box3().setFromObject(wheel,true).getCenter(new THREE.Vector3());
    return rigidWheel(car,[wheel],center);
  });
  return {car,paint,doors,hatch,panes,mirrors,wheels,lights:[...lights]};
}

export default showroomModel({label:'S7',key:'s7',bodyColor:'#76b8b0',files,assemble,
  height:1.63,beltline:.96,roofHeight:1.29,lightBar:1.098,hasSeparateHood:true,
  dimensions:{size:[4750,1930,1625],wheelbase:2900}});
