import * as THREE from 'three';
import {panelRoles} from './panels.js';
import {l07MaterialFinishes} from './finishes.js';
import {attachFoldingMirror,attachPivot,foldingMirrorMount,prefabParts,rigidWheel,sharpenVehicleTextures,splitSurface} from '../vehicle-parts.js';
import {exteriorPaint,mark,normalizeVehicle,showroomModel,vehicleGlass} from '../showroom-model.js';

const files=[new URL('../../assets/l07.glb',import.meta.url).href];
const root='/L07/L07',keys=['LF','LB','RF','RB'];
const up=new THREE.Vector3(0,1,0),across=new THREE.Vector3(0,0,1);
const roles=['plain','side-panel','front-bumper','rear-bumper','hood-panel','spoiler','tailgate-panel','mirror'];
const glazing={Glass1:'windshield',Glass2:'panorama',Glass4:'rear-glass',GlassL:'rear-window',GlassR_Mirror:'rear-window'};
const alpha={windshield:.65,panorama:.79,'rear-glass':.76,'front-window':.69,'rear-window':.74};

function assemble([gltf],color){
  const car=new THREE.Group(),{objects,meshes}=prefabParts(gltf);
  normalizeVehicle(car,gltf.scene,Math.PI);
  const paint=exteriorPaint(color),panes=[],folds=[[],[]],lamps=new Map(),tuned=new Set();
  const finishMaterial=l07MaterialFinishes();
  const glass=Object.fromEntries(Object.entries(alpha).map(([role,opacity])=>[role,vehicleGlass(role,opacity)]));
  for(const {part,path} of meshes){
    const name=path.split('/').at(-1),finish=part.material.name;
    if(name==='Trunk_UV'&&finish==='2_车灯_门把手灯'){part.visible=false;continue;}
    const door=keys.indexOf(path.match(/\/Door_(LF|LB|RF|RB)(?:\/|$)/)?.[1]);
    if((finish.endsWith('_Flash')||finish.endsWith('FlashGradient'))&&finish!=='LightS_Flash'){part.visible=false;continue;}
    const pane=name.startsWith('DoorGlass_')&&door>=0?(door===0||door===2?'front-window':'rear-window'):glazing[name];
    if(pane){
      mark(part,pane,glass[pane]);
      if(name.startsWith('DoorGlass_'))panes[door]=part;
      continue;
    }
    if((door===0||door===2)&&(finish==='Mirror'||finish==='LightS_Flash'))folds[door/2].push(part);
    if(finish==='CarPaint'){
      const mask=panelRoles[name];
      if(mask){
        if(mask.length*3!==part.geometry.index.count)throw Error('L07 stock partition mismatch');
        const groups=splitSurface(part,(_point,_normal,face)=>roles[mask[face]]);
        for(const [role,group] of Object.entries(groups)){
          mark(group,role,paint);
          if(role==='mirror'&&(door===0||door===2))folds[door/2].push(group);
        }
      }else{
        const role=name.startsWith('Shell_Door_')||name.startsWith('Charger')?'side-panel':
          name==='Shell_C'?'front-bumper':name==='Shell_Tail'?'tailgate-panel':
          name==='Shell_Trunk'||name==='Trunk'?'rear-panel':'plain';
        mark(part,role,paint);
      }
      continue;
    }
    const m=part.material;
    if(tuned.has(m))continue;
    tuned.add(m);sharpenVehicleTextures(m);
    finishMaterial(m);
    if(finish==='Plate'){m.color.set('#242833');m.roughness=.46;m.metalness=.25;}
    if(finish==='GlassLight'){m.roughness=.17;m.depthWrite=false;}
    if(['LightF','LightF1','LightB','LightLogo'].includes(finish)){
      const rear=finish==='LightB'||finish==='LightLogo';
      m.emissive.set(rear?'#fa2536':'#e9f2ff');
      m.emissiveIntensity=0;lamps.set(m,rear?'rear':finish==='LightF1'?'beam':'day');
    }
  }
  const center=o=>o.getWorldPosition(new THREE.Vector3());
  const doors=keys.map((key,i)=>{
    const node=objects.get(root+'/Door/Door_'+key);
    return attachPivot(car,center(node),[node],up,i<2?-55:55);
  });
  const trunk=objects.get(root+'/Trunk'),hatch=attachPivot(car,center(trunk),[trunk],across,64);
  const wheels=keys.map(key=>{
    const node=objects.get(root+'/Wheel/A_20/A_20_'+key);
    return rigidWheel(car,[node],center(node));
  });
  const mirrors=folds.map((parts,i)=>attachFoldingMirror(doors[i*2].node,foldingMirrorMount(parts,center(parts[0])),parts));
  return {car,paint,doors,hatch,panes,mirrors,wheels,lights:[...lamps]};
}
export default showroomModel({label:'L07',key:'l07',bodyColor:'#aab0b8',files,assemble,
  height:1.50,glassRoughness:.061,beltline:.90,roofHeight:1.39,lightBar:1.00,hasSeparateHood:true,mergeRearWingGlass:true});
