import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {tuneShowroom,shadeRecesses} from './studio-lighting.js';
import {makeContactShadow,createDoorShadows} from './contact-shadow.js';
import sl03 from './sl03/model.js';
import {loadShowroom,paintRoughness} from './sl03/showroom-materials.js';
import {prepareWrapSurfaces,wrapMaterialPatch,wrapHit,projectPoint,REAR_CORNER,ROOF_RAIL,FRONT_SIDE_GLASS,sideRearTurnFor} from './sl03/wrap-surfaces.js';
import {createDetails,createMotion} from './vehicle-parts.js';

export const PAINT='A1_car_paint_m';
export const GLASS='windows_m';
const charts={frontCenter:0,roofGlassStart:-3,displayPlate:false};
const previewUniforms=new WeakMap();

export function mark(part, role, material=part.material) {
  part.userData.wrapRole=role;
  part.material=material;
  return part;
}

export function exteriorPaint(color) {
  return new THREE.MeshPhysicalMaterial({name:PAINT,color,metalness:.29,roughness:.25,clearcoat:.52,clearcoatRoughness:.12,envMapIntensity:3.1});
}

export function vehicleGlass(role, opacity=.76) {
  return new THREE.MeshPhysicalMaterial({name:GLASS,color:role==='windshield'?0x333c48:0x202732,opacity,transparent:true,depthWrite:false,side:THREE.DoubleSide,roughness:.13,metalness:.23,clearcoat:.65,envMapIntensity:2.5});
}

function classify({mesh},point,normal,_face,_maxX,atlas,{beltline,roofHeight,lightBar,hasSeparateHood,sideToHatch,spareCover}) {
  const role=mesh.userData.wrapRole;
  const {x,y,z}=point, side=z>=0?0:1;
  const outward=normal.z*(side===0?1:-1);
  if(mesh.material.name===GLASS){
    if(role==='front-window')return [side,FRONT_SIDE_GLASS];
    if(role==='rear-window')return [side,1];
    if(role==='rear-glass')return [6,2];
    if(role==='panorama')return [spareCover?5:7,3];
    return [-1,0];
  }
  if(mesh.material.name!==PAINT)return [-1,0];
  if(role==='mirror')return [8+side,0];
  if(role==='front-bumper')return [2,0];
  if(role==='rear-bumper')return [3,REAR_CORNER];
  if(role==='rear-panel')return [3,0];
  if(role==='roof-panel')return [5,0];
  if(role==='spare-cover')return [7,0];
  if(role==='spoiler')return [10,0];
  if(role==='tailgate-panel')return [6,0];
  // An explicitly segmented hood includes the rolled edges below the top silhouette.
  if(role==='hood-panel')return [4,0];
  if(role==='side-panel')return [side,0];
  if(role==='plain'||y<.18||normal.y<-.78)return [-1,0];
  const visibleSide=atlas.side[side].visibleSkin(point,.018);
  const top=normal.y>.30&&atlas.top.visibleSkin(point,.021);
  if(role==='hatch'){
    const outside=(normal.x>.12&&atlas.rear.visibleSkin(point,.024))||top;
    return [outside?(y>=lightBar?6:3):-1,0];
  }
  if(role==='hood')return [top?4:-1,0];
  if(role==='door')return [outward>.13&&visibleSide?side:-1,0];
  if(y>roofHeight&&top){
    return [Math.abs(z)>.48?side:5,Math.abs(z)>.48?ROOF_RAIL:0];
  }
  const sideSkin=outward>.15&&Math.abs(z)>.52&&visibleSide;
  if(role==='roof-rail')return [sideSkin?side:-1,0];
  if(x<-.64&&top&&y>beltline-.11&&!hasSeparateHood)return [4,0];
  if(x< -1.50&&y<1.04){
    const forward=normal.x<-.13&&atlas.front.visibleSkin(point,.023);
    if(forward||outward>.17&&visibleSide)return [2,0];
  }
  if(x>1.63&&normal.x>.59&&atlas.rear.visibleSkin(point,.020)){
    // On the L06 the fixed quarter panels curve all the way to the moving hatch.
    // A normal threshold can test visibility but must not cut a seam across the panel.
    return [y>.51?(sideToHatch?side:3):-1,0];
  }
  return [sideSkin?side:-1,0];
}

export function normalizeVehicle(container, source, rotation) {
  source.rotation.y=rotation;
  container.add(source);
  const bounds=new THREE.Box3().setFromObject(source,true);
  const offset=bounds.getCenter(new THREE.Vector3()).negate();
  offset.y=-bounds.min.y;
  source.position.add(offset);
  container.updateMatrixWorld(true);
  return source;
}

export function showroomModel({label,key,bodyColor,files,assemble,beltline,roofHeight,lightBar,height,dimensions,sideToHatch=false,hasSeparateHood=false,spareCover=false,spoiler=false,mergeRearWingGlass=false,glassRoughness=.13,roofGlassStart=charts.roofGlassStart}) {
  const layout={...charts,spoilerSideCaps:key!=='l07',sl03Rear:key==='sl03-app',s05RearTurn:sideRearTurnFor(key),roofGlassStart,beltline,sideToHatch,spareCover,spoiler,maxHeight:height+.08,
    measure:mesh=>mesh.visible&&[PAINT,GLASS].includes(mesh.material.name),
    classify:(...args)=>classify(...args,{beltline,roofHeight,lightBar,hasSeparateHood,sideToHatch,spareCover})
  };
  const regions=sl03.regions.slice();
  if(key!=='sl03-app'&&key!=='s07')regions[2]={...regions[2],projection:null};
  if(mergeRearWingGlass)regions[6]={...regions[6],label:'后挡玻璃与尾翼',defaultHideRearGlass:false};
  if(spoiler)regions.push({key:"spoiler",label:"尾翼",defaultMode:"planar"});
  if(spareCover){
    regions[5]={...regions[5],hidden:false};
    regions[6]={...regions[6],label:'后挡',glass:'rear-only'};
    regions[7]={...regions[7],key:'spare-cover',label:'备胎区'};
  }
  const base=new URL('../../downloads/',import.meta.url);
  return {
    ...sl03,bodyColor,regions,
    ...(mergeRearWingGlass?{restoreSections(sections){
      if(!sections||typeof sections!=='object'||Array.isArray(sections)||!sections.spoiler)return sections;
      const {spoiler,tailgate,...rest}=sections;
      if(!Array.isArray(spoiler.layers)||(tailgate&&!Array.isArray(tailgate.layers)))throw Error('图层格式不正确');
      const layers=[...spoiler.layers,...(tailgate?.layers??[])];
      return {...rest,tailgate:{...spoiler,...tailgate,layers,active:0}};
    }}:{}),
    showFrame(id,motion,details){return sl03.showFrame(id===10?6:id,motion,details);},
    previewAlpha:key==='sl03-app',
    createUniforms(textures){
      const uniforms=sl03.createUniforms(textures);
      if(key==='sl03-app'){
        const preview={...uniforms};
        textures.forEach(({previewTexture},id)=>{preview[`wrap${id}`]={value:previewTexture};});
        previewUniforms.set(uniforms,preview);
      }
      return uniforms;
    },
    camera:{...sl03.camera,home:{target:[-.05,height*.44,0],offset:[-6.825,1.39,3.94]},viewTarget:[0,height*.42,0]},
    drawings:dimensions?{
      note:`车型规格 ${dimensions.size.join(' × ')} mm，轴距 ${dimensions.wheelbase} mm。带 ≈ 的尺寸为模型估算，镜壳为近似展开，裁切前请实车复核。`,
      files:['zip','png','pdf'].map(ext=>({ext,url:new URL(`${key}-ten-view-dimensions.${ext}`,base).href,name:`深蓝${label}-十视图尺寸图.${ext}`}))
    }:null,
    surfaceTools:{...sl03.surfaceTools,hit(hit,{getState,preferredRegion,selectedRegion,selectedLayer,surfaces}){
      const wrapped=wrapHit(hit,getState,preferredRegion,layout);
      if(!spareCover&&(wrapped?.glass===3||wrapped?.glass===ROOF_RAIL)&&selectedRegion===5&&selectedLayer?.image){
        wrapped.id=5;
        wrapped.uv=projectPoint(surfaces.regions[5],wrapped.rest);
      }
      return wrapped;
    }},
    migrateDesign:undefined,
    async load({renderer,scene,uniforms,paintColor,onModelProgress,onShowroomProgress,onAssemble}) {
      const loader=new GLTFLoader();
      const progress=files.map(()=>({loaded:0,total:0}));
      const models=files.map((file,index)=>loader.loadAsync(file,(event)=>{
        progress[index]={loaded:event.loaded,total:event.total};
        const loaded=progress.reduce((sum,p)=>sum+p.loaded,0),total=progress.reduce((sum,p)=>sum+p.total,0);
        onModelProgress({loaded,total,lengthComputable:progress.every(p=>p.total>0)});
      }));
      const [showroom,sources]=await Promise.all([
        loadShowroom(renderer,onShowroomProgress),
        Promise.all(models).then(result=>{onModelProgress();return result;})
      ]);
      await onAssemble();
      const result=assemble(sources,paintColor);
      const {car,paint,doors,hatch,panes,mirrors,wheels,lights}=result;
      scene.environment=showroom.env;
      shadeRecesses(car,paint);
      scene.add(car,makeContactShadow(car,wheels));
      const surfaces=prepareWrapSurfaces(car,layout);
      const preview=previewUniforms.get(uniforms);
      const patch=wrapMaterialPatch(preview??uniforms,{...charts,sl03Front:key==="sl03-app",premultipliedArtwork:!!preview,s05RearTurn:layout.s05RearTurn,spoilerSideCaps:layout.spoilerSideCaps,roofGlassStart,regionCount:regions.length});
      const materials=new Set(surfaces.targets.map(part=>part.material));
      for(const material of materials)patch(material);
      const gloss=tuneShowroom(key,car,paint);
      const motion=createMotion([...doors,hatch],createDoorShadows(scene,doors.map(door=>door.node),hatch.node));
      const details=createDetails(panes,mirrors);
      return {
        car,surfaces,motion,details,wheels,
        applyPaint({color,finish,polished}){
          paint.color.set(color);
          paint.roughness=polished?.10:finish==='gloss'?gloss:paintRoughness[finish];
          car.traverse(part=>{
            if(part.isMesh&&part.material.name===GLASS)part.material.roughness=polished?Math.min(.065,glassRoughness):glassRoughness;
          });
        },
        setLights(day,beam){
          for(const [material,type] of lights){
            const enabled=type==='beam'?beam:day||beam;
            material.emissiveIntensity=enabled?(type==='beam'?2.1:1.2):0;
          }
        }
      };
    }
  };
}
