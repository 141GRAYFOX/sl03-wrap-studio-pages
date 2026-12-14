import {nativePaintPanels} from './panel-seams.js';
import {createSL03AppFinishes} from './finishes.js';
import * as THREE from 'three';
import {attachFoldingMirror,attachPivot,foldingMirrorMount,prefabParts,rigidWheel,splitSurface} from '../vehicle-parts.js';
import {exteriorPaint,mark,normalizeVehicle,showroomModel,vehicleGlass} from '../showroom-model.js';

const files=[new URL('../../assets/sl03-app.glb',import.meta.url).href];
const root='/SL03/SL03';
const keys=['LF','LB','RF','RB'];
const up=new THREE.Vector3(0,1,0), across=new THREE.Vector3(0,0,1);
const paneRoles={Glass1:'windshield',Glass2:'panorama',Glass4:'rear-glass',GlassL:'rear-window',GlassR_Mirror:'rear-window'};

function assemble([gltf],color){
  const car=new THREE.Group(),source=gltf.scene;
  const {objects,meshes}=prefabParts(gltf);
  normalizeVehicle(car,source,Math.PI);
  const paint=exteriorPaint(color), panes=[], folds=[[],[]], lights=new Map(), glass=new Map();
  const finishPart=createSL03AppFinishes();
  function glaze(part,role){
    if(!glass.has(role)){
      const pane=vehicleGlass(role,role==='panorama'?.88:.82);
      pane.color.set(role==='panorama'?0x20252e:0x252c35);
      pane.clearcoat=.47;pane.clearcoatRoughness=.12;
      glass.set(role,pane);
    }
    return mark(part,role,glass.get(role));
  }
  for(const {part,path} of meshes){
    const name=path.split('/').at(-1),finish=part.material.name;
    finishPart(part,finish);
    // The Unity rear plate light card is a transparent effect, not physical trim.
    if(name==='Trunk_UV'&&finish==='2_车灯_门把手灯')part.visible=false;
    const key=path.match(/\/Door_(LF|LB|RF|RB)(?:\/|$)/)?.[1];
    const side=keys.indexOf(key);
    if(finish.includes('玻璃')&&!finish.includes('镜')&&!finish.includes('灯')){
      const role=name.startsWith('DoorGlass_')?(side===0||side===2?'front-window':'rear-window'):
        paneRoles[name]??(name==='Trunk'?'rear-glass':null);
      if(role){glaze(part,role);if(name.startsWith('DoorGlass_'))panes[side]=part;}
    }
    if((side===0||side===2)&&finish==='1_车身_钢琴漆'&&/\/Door_(LF|RF)(?:_Mirror)?$/.test(path)){
      // Split the door-belt trim away from the mirror shell using the original geometry.
      const cap=splitSurface(part,({y,z})=>Math.abs(z)>.83&&y>.91?'mirror':'fixed');
      if(cap.mirror)folds[side/2].push(cap.mirror);
      continue;
    }
    if(finish==='1_车身_车漆'){
      const panels=nativePaintPanels[name];
      if(panels){
        if(part.geometry.index.count!==panels.faces*3)throw Error('SL03 App 车身网格与分区版本不一致。');
        const chunks=splitSurface(part,(_point,_normal,face)=>{
          for(const [role,ranges] of Object.entries(panels.regions))
            if(ranges.some(([from,to])=>from<=face&&face<to))return role;
          throw Error('SL03 App 车身网格分区不完整。');
        });
        for(const [role,mesh] of Object.entries(chunks)){
          mark(mesh,role,paint);
          if(role==='mirror')folds[side/2].push(mesh);
        }
      }else{
        const role=name.startsWith('Shell_Door_')||name.startsWith('Charger')?'side-panel':'plain';
        mark(part,role,paint);
      }
    }
    if((side===0||side===2)&&(finish==='2_玻璃_后视镜'||finish==='LightS_Flash'))folds[side/2].push(part);
    if(['3_车灯_白色','3_车灯_车大灯','3_车灯_红色尾灯','3_车灯_红色'].includes(finish)){
      const rear=finish.startsWith('3_车灯_红');
      part.material.emissive.set(rear?'#ff1732':'#e9f1ff');
      lights.set(part.material,rear?'rear':finish==='3_车灯_车大灯'?'beam':'day');
    }
  }
  const center=object=>object.getWorldPosition(new THREE.Vector3());
  const doors=keys.map((key,i)=>{
    const obj=objects.get(root+'/Door/Door_'+key);
    return attachPivot(car,center(obj),[obj],up,i<2?-55:55);
  });
  const trunk=objects.get(root+'/Trunk');
  const hatch=attachPivot(car,center(trunk),[trunk],across,62);
  const mirrors=folds.map((parts,i)=>attachFoldingMirror(doors[i*2].node,foldingMirrorMount(parts,parts.length?center(parts[0]):center(doors[i*2].node)),parts));
  const wheels=keys.map(key=>{
    const node=objects.get(root+'/Wheel/A_19/A_19_'+key);
    return rigidWheel(car,[node],center(node));
  });
  return {car,paint,doors,hatch,panes,mirrors,wheels,lights:[...lights]};
}
export default showroomModel({label:'SL03 App',key:'sl03-app',bodyColor:'#bdc5ca',files,assemble,
  height:1.49,beltline:.90,roofHeight:1.31,lightBar:.90,hasSeparateHood:true});
