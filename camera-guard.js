import {Box3,Ray,Vector3} from './lib/three.module.js';

export function createCameraGuard(car){
  const bounds=new Box3(), padded=new Box3(), ray=new Ray(), hit=new Vector3();
  const direction=new Vector3();
  return (camera,target)=>{
    // Include moving doors and hatch. Geometry bounding boxes are cached by Three.
    car.updateWorldMatrix(true,true);
    bounds.makeEmpty();
    car.traverseVisible(part=>{
      if(!part.isMesh)return;
      const geometry=part.geometry;
      if(!geometry.boundingBox)geometry.computeBoundingBox();
      bounds.union(padded.copy(geometry.boundingBox).applyMatrix4(part.matrixWorld));
    });
    if(bounds.isEmpty())return;
    const distance=direction.subVectors(camera.position,target).length();
    if(!distance)return;
    direction.normalize();
    // Keep the entire near plane clear, including at the wider street-view setting.
    const halfHeight=camera.near*Math.tan(camera.fov*Math.PI/360)/camera.zoom;
    bounds.expandByScalar(.08+Math.hypot(camera.near,halfHeight,halfHeight*camera.aspect));
    // Cast inward from beyond the car so an off-centre mirror target also works.
    const reach=bounds.getCenter(hit).distanceTo(target)+bounds.getSize(hit).length()/2+1;
    if(distance>=reach)return;
    ray.origin.copy(target).addScaledVector(direction,reach);
    ray.direction.copy(direction).negate();
    if(ray.intersectBox(bounds,hit)&&hit.sub(target).dot(direction)>distance){
      camera.position.copy(target).add(hit);
      camera.updateMatrixWorld();
    }
  };
}
