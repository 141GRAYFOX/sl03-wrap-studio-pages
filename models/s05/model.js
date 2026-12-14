import * as THREE from 'three';
import {panelRoles} from './panels.js';
import {attachFoldingMirror,attachPivot,foldingMirrorMount,prefabParts,rigidWheel,sharpenVehicleTextures,splitSurface} from '../vehicle-parts.js';
import {exteriorPaint,mark,normalizeVehicle,showroomModel,vehicleGlass} from '../showroom-model.js';

const files=[new URL('../../assets/s05.glb',import.meta.url).href];
const root='/S05_2025/S05_2025';
const keys=['LF','LB','RF','RB'];
const up=new THREE.Vector3(0,1,0), across=new THREE.Vector3(0,0,1);
const glassFinish={
  windshield:['#333b46',.63],'front-window':['#38434e',.60],
  'rear-window':['#29323e',.72],'rear-glass':['#29313a',.73],
  panorama:['#242a34',.77]
};
const headlamp=new Set(['LightF','LightF1','LightF_Flash','LightS_Flash']);
const taillamp=new Set(['LightB','LightB_Flash','LightLogo']);
const shellRoles=['none','side-panel','front-bumper','rear-bumper','hood-panel','spoiler','tailgate-panel'];
const paneRoles={Glass1:'windshield',Glass2:'panorama',Glass4:'rear-glass',GlassL:'rear-window',GlassR_Mirror:'rear-window'};

function assemble([gltf],color){
  const car=new THREE.Group(),source=gltf.scene;
  const {objects,meshes}=prefabParts(gltf);
  normalizeVehicle(car,source,Math.PI);
  const paint=exteriorPaint(color), panes=[], folds=[[],[]], lights=new Map(), glass=new Map(), tuned=new Set();
  function glaze(part,role){
    if(!glass.has(role)){
      const [tint,opacity]=glassFinish[role];
      const m=vehicleGlass(role,opacity);
      m.color.set(tint);
      glass.set(role,m);
    }
    return mark(part,role,glass.get(role));
  }
  for(const {part,path} of meshes){
    const name=path.split('/').at(-1),finish=part.material.name;
    const key=path.match(/\/Door_(LF|LB|RF|RB)(?:\/|$)/)?.[1];
    const side=keys.indexOf(key);
    // The model includes the alternate radar-roof glazing in addition to the main pane.
    if(name==='Radiar'&&finish==='GlassTop'){part.visible=false;continue;}
    if(finish==='Glass'||finish==='GlassTop'){
      const role=name.startsWith('DoorGlass_')?(side===0||side===2?'front-window':'rear-window'):
        paneRoles[name]??(name==='Trunk'?'rear-glass':name==='Radiar'?'roof-trim':null);
      if(role&&role!=='roof-trim'){glaze(part,role);if(name.startsWith('DoorGlass_'))panes[side]=part;}
    }
    if((side===0||side===2)&&finish==='SmoothBlack'&&/\/Door_(LF|RF)(?:_Mirror)?$/.test(path)){
      // Split the door-belt trim away from the mirror shell using the original geometry.
      const cap=splitSurface(part,({y,z})=>Math.abs(z)>.83&&y>1.0?'mirror':'fixed');
      if(cap.mirror)folds[side/2].push(mark(cap.mirror,'mirror',paint));
      continue;
    }
    if(finish==='CarPaint'){
      const mask=panelRoles[name];
      if(mask){
        if(mask.length*3!==part.geometry.index.count)throw Error('S05 钣金分区与车型不匹配');
        const panels=splitSurface(part,(_point,_normal,i)=>shellRoles[mask[i]]);
        for(const [role,mesh] of Object.entries(panels))mark(mesh,role,paint);
        continue;
      }
      if(name==='Body_L0'||name==='Body_R0'){
        const panels=splitSurface(part,({x,y,z},n)=>{
          if(Math.abs(z)>.735&&(n.z*Math.sign(z)>.05||y>.92||y<.58))return 'side-panel';
          if(x>1.78&&n.x>.25&&y>.61&&y<1.14)return 'rear-bumper';
          return 'body';
        });
        for(const [role,mesh] of Object.entries(panels))mark(mesh,role,paint);
        continue;
      }
      const role=name.startsWith('Shell_Door_')||name.startsWith('Charger')?'side-panel':side>=0?'plain':
        name==='Trunk'||path.startsWith(root+'/Trunk/')?'hatch':'body';
      mark(part,role,paint);
    }
    if((side===0||side===2)&&(finish==='Mirror'||finish==='LightS_Flash'))folds[side/2].push(part);
    if(tuned.has(part.material))continue;
    tuned.add(part.material);
    const m=part.material;
    sharpenVehicleTextures(m);
    if(finish==='WheelTire'){
      m.color.set('#414144');
      m.metalness=0;
      m.roughness=.73;
      m.envMapIntensity=1.55;
    }else if(finish==='SliverWhite'||finish==='Sliver'){
      m.color.set(finish==='SliverWhite'?'#d7dde3':'#bbc3cc');
      m.metalness=.83;
      m.roughness=.27;
    }else if(finish==='Metal'||finish==='Braker'){
      m.metalness=finish==='Braker'?.93:.78;
      m.roughness=finish==='Braker'?.43:.32;
    }else if(finish==='GlassLight'||finish==='GlassLight1'){
      m.color.set(finish==='GlassLight'?'#9faebe':'#c6d4df');
      m.roughness=.19;
      m.depthWrite=false;
      m.envMapIntensity=1.3;
    }else if(finish==='GlassTop'){
      m.depthWrite=false;
      m.roughness=.21;
    }else if(finish==='SmoothBlack'||finish==='SmoothBlack1'){
      m.color.set(finish==='SmoothBlack'?'#24272c':'#16191e');
      m.roughness=.24;
      m.envMapIntensity=1.4;
    }else if(finish==='Mirror'){
      m.roughness=.13;
      m.envMapIntensity=1.8;
    }
    if(headlamp.has(finish)||taillamp.has(finish)){
      const rear=taillamp.has(finish);
      const red=finish==='LightB'||finish==='LightLogo';
      m.color.set(red?'#951928':rear?'#8d99a2':'#bccad6');
      m.emissive.set(red?'#ff182f':rear?'#dce8ef':'#f2f7ff');
      m.emissiveIntensity=0;
      lights.set(m,rear?'rear':finish==='LightF1'?'beam':'day');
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
    const node=objects.get(root+'/Wheel/A/A_'+key);
    return rigidWheel(car,[node],center(node));
  });
  return {car,paint,doors,hatch,panes,mirrors,wheels,lights:[...lights]};
}
export default showroomModel({label:'S05',key:'s05',bodyColor:'#adb5bf',files,assemble,
  height:1.60,beltline:.94,roofHeight:1.44,lightBar:1.12,hasSeparateHood:true,spoiler:true,roofGlassStart:-.14});
