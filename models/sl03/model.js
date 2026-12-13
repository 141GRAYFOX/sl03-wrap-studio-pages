import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {loadShowroom,applyShowroom,paintRoughness} from './showroom-materials.js';
import {makeContactShadow,createDoorShadows} from '../contact-shadow.js';
import {makeDisplayPlate} from './showroom-plate.js';
import {
  prepareWrapSurfaces,regionNames,wrapMaterialPatch,isSide,isMirror,TAILGATE_REGION,
  MIRROR_VIEW_DISTANCE,ROOF_RAIL,projectPoint,regionPoint,wrapHit
} from './wrap-surfaces.js';
import {createVehicleMotion,createVehicleDetails} from './vehicle-motion.js';
import {createStudioEffects} from './studio-effects.js';

const sideProjection = {label:'侧面贴合方式', options:{curved:'沿曲面展开',planar:'平面投影'}};
const frontProjection = {label:'前杠贴合方式',options:{curved:'沿曲面展开',planar:'平面投影'}};
const mirrorProjection = {label:'镜壳贴图方式', options:{planar:'近看保形',curved:'沿曲面包覆'}, closeup:'近看后视镜'};
const regionKeys = ['left-side','right-side','front-bumper','rear','hood','roof','tailgate','glass-roof','left-mirror','right-mirror'];
const regions = regionKeys.map((key,id)=>({
  key,label:regionNames[id],hidden:id===5,
  defaultMode:isSide(id)||id===2?'curved':'planar',
  projection:id===2?frontProjection:isSide(id)?sideProjection:isMirror(id)?mirrorProjection:null,
  glass:isSide(id)?'side':id===TAILGATE_REGION?'rear':null
}));

const doors = [{id:0,label:'左前门'},{id:2,label:'右前门'},{id:1,label:'左后门'},{id:3,label:'右后门'}];
const windows = [{id:0,label:'左前窗'},{id:2,label:'右前窗'},{id:1,label:'左后窗'},{id:3,label:'右后窗'}];
const drawing = new URL('../../downloads/sl03-ten-view-dimensions',import.meta.url).href;

function createUniforms(textures) {
  const uniforms = {
    rearBleed:{value:new THREE.Vector2()},frontOverlap:{value:0},
    wrapViews:{value:textures.map(()=>new THREE.Matrix4())},
    wrapBounds:{value:textures.map(()=>new THREE.Vector4(0,0,1,1))},
    wrapOptions:{value:textures.map(()=>new THREE.Vector4(0,0,0,-1))},
    wrapColors:{value:textures.map(()=>new THREE.Color('#ffffff'))},
    displayPlate:{value:makeDisplayPlate()}
  };
  textures.forEach(({texture},id)=>uniforms[`wrap${id}`]={value:texture});
  return uniforms;
}

function updateRegion({region,id,state,uniforms,polished}) {
  region.baseAxis??=region.axis;
  region.projectionPlane=region[state.mode].projectionPlane;
  region.mode=state.mode;
  Object.assign(region,region[state.mode]);
  region.axis=region.projectionPlane?.axis??region.editPlanes?.[state.mode]?.axis??region.baseAxis;
  // Negative selects a fixed view matrix. Zero and one retain the native planar and curved charts.
  if(region.projectionPlane)uniforms.wrapViews.value[id].copy(region.projectionPlane.matrix);
  uniforms.wrapBounds.value[id].set(region.min.x,region.min.y,region.size.x,region.size.y);
  const finish=polished?.10:paintRoughness[state.finish]??-1;
  const wrapGlass=id===TAILGATE_REGION?!state.hideRearGlass:state.rearWindow;
  uniforms.wrapOptions.value[id].set(region.projectionPlane?-1:Number(state.mode==='curved'),Number(wrapGlass)+2*Number(isSide(id)&&!!state.frontWindow),Number(!!state.color),finish);
  uniforms.wrapColors.value[id].set(state.color||'#ffffff');
}

const surfaceTools = {
  projectPoint,regionPoint,
  allowPlaneDrag:id=>!isSide(id),
  hit(hit,{getState,preferredRegion,selectedRegion,selectedLayer,surfaces}){
    const wrapped=wrapHit(hit,getState,preferredRegion);
    // The panoramic panel and painted rails can share the roof artwork.
    if((wrapped?.glass===3||wrapped?.glass===ROOF_RAIL)&&selectedRegion===5&&selectedLayer?.image){
      wrapped.id=5;
      wrapped.uv=projectPoint(surfaces.regions[5],wrapped.rest);
    }
    return wrapped;
  }
};

async function load({renderer,scene,uniforms,paintColor,onModelProgress,onShowroomProgress,onAssemble}) {
  const source=new URL('../../assets/sl03.glb',import.meta.url).href;
  const [showroom,gltf]=await Promise.all([
    loadShowroom(renderer,onShowroomProgress),
    new GLTFLoader().loadAsync(source,onModelProgress).then(result=>{
      onModelProgress();
      return result;
    })
  ]);
  await onAssemble();
  scene.environment=showroom.env;

  const car=gltf.scene;
  const side=car.getObjectByName('L');
  const mirrored=side.clone(true);
  mirrored.name='L_R';
  mirrored.scale.y=-1;
  side.parent.add(mirrored);
  const doorNodes=[side,mirrored].flatMap(panel=>['Door_F_ani','Door_B_ani'].map(name=>panel.getObjectByName(name)));
  const hatchNode=car.getObjectByName('Door_W_ani');
  const wheelPivot=car.getObjectByName('Wheel_pos');
  const pivots=[wheelPivot];
  for(const [x,sy,sx,rotation] of [[288,1,-1,Math.PI],[0,-1,1,0],[288,-1,-1,Math.PI]]){
    const copy=wheelPivot.clone(true);
    copy.position.x=x;
    copy.scale.set(sx,sy,1);
    copy.rotation.z=rotation;
    wheelPivot.parent.add(copy);
    pivots.push(copy);
  }
  const wheels=pivots.map(pivot=>pivot.getObjectByName('Wheel'));
  scene.add(car);
  car.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(car);
  car.position.copy(bounds.getCenter(new THREE.Vector3()).negate());
  car.position.y=-bounds.min.y;
  scene.add(makeContactShadow(car,wheels));
  const motion=createVehicleMotion(doorNodes,hatchNode,createDoorShadows(scene,doorNodes,hatchNode));
  const surfaces=prepareWrapSurfaces(car);
  const matched=applyShowroom(car,showroom,paintColor,wrapMaterialPatch(uniforms,{sl03Front:true}));
  if(!matched.painted)throw Error('未找到车漆材质');
  const materials=matched.materials;
  const details=createVehicleDetails(doorNodes,surfaces.targets);

  return {
    car,surfaces,wheels,motion,details,
    applyPaint({color,finish,polished}){
      const paint=materials.get('A1_car_paint_m');
      paint.color.set(color);
      paint.roughness=polished?.10:paintRoughness[finish];
      const glass=materials.get('windows_m');
      if(glass)glass.roughness=polished?.055:.12;
    },
    setLights(lights,lowBeam){
      for(const [name,color,intensity,on] of [['trans_white_m',0xc3d6ec,lowBeam?2.2:1.0,lights||lowBeam],['A1_light_back_white_m',0xbbcce4,1.2,lowBeam],['A1_light_back_red_m',0xff0010,1.3,lights||lowBeam]]){
        const material=materials.get(name);
        if(!material)continue;
        material.emissive.setHex(on?color:0);
        material.emissiveIntensity=on?intensity:0;
      }
    }
  };
}

function migrateDesign(data) {
  if(data?.format!=='sl03-wrap-studio'||![1,2,3].includes(data.version)
    ||!Array.isArray(data.regions)||data.regions.length!==(data.version===3?regions.length:7))return null;
  return Object.fromEntries(data.regions.map((section,id)=>{
    const items=data.version===1?(section.dataURL?[{...section,angle:-section.angle}]:[]):section.layers;
    const layers=Array.isArray(items)&&data.version<3&&[4,5,6].includes(id)?items.map(layer=>{
      const direction=id===TAILGATE_REGION?-1:1;
      return {...layer,x:-direction*layer.y,y:direction*layer.x,angle:THREE.MathUtils.euclideanModulo(layer.angle+direction*90+180,360)-180};
    }):items;
    const curved=id===2 || isSide(id)&&(section.mode==='curved'||data.version===3&&section.mode!=='planar')
      || isMirror(id)&&section.mode==='curved';
    return [regionKeys[id],{...section,layers,mode:curved?'curved':'planar'}];
  }));
}

export default {
  regions,createUniforms,updateRegion,surfaceTools,load,migrateDesign,
  createEffects:createStudioEffects,
  finishes:Object.keys(paintRoughness),
  bodyColor:'#ffffff',
  camera:{
    fov:30,maxPolarAngle:Math.PI*.49,minDistance:1.8,maxDistance:13,fitRatio:1.14,
    home:{target:[-.07,.62,0],offset:[-6.825,1.39,3.94]},
    viewTarget:[0,.62,0],
    views:{front:[-8.2,2,.001],back:[8.2,2,.001],left:[0,2,8.4],right:[0,2,-8.4],top:[-.05,11.5,0]}
  },
  controls:{doors,doorGroupLabel:'四门',hatch:{id:4,label:'尾门'},windows,foldMirrors:true,spinWheels:true,drive:true,lights:true},
  drawings:{
    note:'按整车 4820 × 1890 × 1480 mm、轴距 2900 mm 校准。带「≈」的尺寸为模型估算。',
    files:['zip','png','pdf'].map(ext=>({ext,url:`${drawing}.${ext}`,name:`深蓝SL03-十视图尺寸图.${ext}`}))
  },
  showFrame(id,motion,details){
    if(isMirror(id)&&details?.movingMirrors)return false;
    const movingWith=id===TAILGATE_REGION?[4]:id===0||id===8?[0,1]:id===1||id===9?[2,3]:null;
    return !movingWith||!motion?.isMovingOrOpen(movingWith);
  },
  closeup(region){
    const {axis,toWorld}=region.editPlanes.planar;
    return {target:new THREE.Vector3().setFromMatrixPosition(toWorld).toArray(),offset:axis.clone().multiplyScalar(MIRROR_VIEW_DISTANCE).toArray()};
  }
};
