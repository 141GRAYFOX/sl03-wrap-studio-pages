import * as THREE from '../../lib/three.module.js';

// Use the nominal showroom cameras so saved artwork stays fixed when the viewer orbits or resizes.
const views=['left','right','front','back','top',null,'back','top','front','front'];
const names={left:'左视',right:'右视',front:'正视',back:'后视',top:'俯视'};
export function screenRegions(regions){
  return regions.map((region,id)=>{
    const view=views[id];
    if(!view)return region;
    const options={...region.projection?.options};
    if(id===3)options.planar='平面投影（后视）';
    if(id===4||id===6){
      options.planar='原车倾斜平面';
      options.overhead='平面投影（俯视）';
    }
    if(id===6)options.rearPlane='平面投影（后视）';
    if(id===7)options.planar='平面投影（俯视）';
    if(id>=8)options.frontPlane='平面投影（正视）';
    options.screen='屏幕投影（'+names[view]+'）';
    if(id===6)options.topScreen='屏幕投影（俯视）';
    return {...region,projection:{...region.projection,label:region.label+'贴合方式',options}};
  });
}

export function prepareProjection(surfaces,id,mode,camera){
  const region=surfaces.regions[id];
  if(region[mode])return;
  const view=mode==='topScreen'?'top':views[id];
  const perspective=mode==='screen'||mode==='topScreen';
  const eye=new THREE.Vector3().fromArray(camera.views[view]);
  const target=new THREE.Vector3().fromArray(camera.viewTarget);
  const axis=perspective?eye.clone().sub(target).normalize():
    mode==='overhead'?new THREE.Vector3(0,1,0):new THREE.Vector3(mode==='rearPlane'?1:-1,0,0);
  const u=mode==='overhead'?new THREE.Vector3(0,0,1):
    new THREE.Vector3(0,1,0).cross(axis).normalize();
  const v=axis.clone().cross(u);
  const point=new THREE.Vector3();
  function vertices(visit){
    for(const mesh of surfaces.targets){
      const {wrapRest,wrapMark}=mesh.geometry.attributes;
      for(let i=0;i<wrapRest.count;i++){
        if(wrapMark.getX(i)===id && wrapMark.getY(i)!==6)visit(point.fromBufferAttribute(wrapRest,i));
      }
    }
  }
  let depth=-Infinity;
  vertices(p=>{depth=Math.max(depth,p.dot(axis));});
  if(!Number.isFinite(depth))throw Error('未找到可投影的车身表面');
  const origin=target.clone().addScaledVector(axis,depth-target.dot(axis));
  const matrix=new THREE.Matrix4().makeBasis(u,v,axis).setPosition(origin).invert();
  if(perspective){
    const divide=new THREE.Matrix4();
    divide.elements[11]=-1/eye.distanceTo(origin);
    matrix.premultiply(divide);
  }
  const box=new THREE.Box2();
  vertices(p=>box.expandByPoint(p.applyMatrix4(matrix)));
  region[mode]={min:box.min,max:box.max,size:box.getSize(new THREE.Vector2()),
    center:box.getCenter(new THREE.Vector2()),projectionPlane:{matrix,origin,u,v,axis}};
}
