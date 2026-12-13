import * as THREE from 'three';

// Sample the lower body in world space once, after assembly and centering.
// Longitudinal slices keep the bumpers and sills, without the mirrors and roof.
function footprint(car,wheels){
  const slices=new Map(),point=new THREE.Vector3();
  const tireParts=new Map();
  const tires=wheels.map(wheel=>{
    const box=new THREE.Box3();
    wheel.traverse(part=>tireParts.set(part,box));
    return box;
  });
  let clearance=Infinity;
  car.updateWorldMatrix(true,true);
  car.traverseVisible(part=>{
    if(!part.isMesh)return;
    const tire=tireParts.get(part);
    const positions=part.geometry.attributes.position;
    for(let i=0;i<positions.count;i++){
      point.fromBufferAttribute(positions,i).applyMatrix4(part.matrixWorld);
      if(tire)tire.expandByPoint(point);
      if(point.y>.60)continue;
      if(!tire)clearance=Math.min(clearance,point.y);
      const x=Math.round(point.x*32)/32;
      const slice=slices.get(x);
      if(!slice)slices.set(x,{x,min:point.z,max:point.z});
      else{
        slice.min=Math.min(slice.min,point.z);
        slice.max=Math.max(slice.max,point.z);
      }
    }
  });
  const profile=[...slices.values()].sort((a,b)=>a.x-b.x);
  const path=new Path2D();
  for(const {x,min} of profile)path.lineTo(x,min);
  for(const {x,max} of profile.reverse())path.lineTo(x,max);
  path.closePath();
  return {path,clearance,tires};
}

export function makeContactShadow(car,wheels){
  const {path,clearance,tires}=footprint(car,wheels);
  const canvas=document.createElement('canvas'),scale=128;
  canvas.width=8*scale;canvas.height=5*scale;
  const ctx=canvas.getContext('2d');
  ctx.translate(canvas.width/2,canvas.height/2);
  ctx.scale(scale,scale);

  // Draw the source outside the texture, keeping only the soft penumbra.
  // The same vehicle with more ground clearance casts a wider, lighter shadow.
  ctx.save();
  ctx.translate(-canvas.width/scale,0);
  ctx.shadowOffsetX=canvas.width;
  ctx.shadowColor='rgba(0,0,0,.47)';
  ctx.shadowBlur=scale*(.46+clearance);
  ctx.fill(path);
  ctx.scale(.94,.84);
  ctx.shadowColor=`rgba(0,0,0,${.70-clearance*.5})`;
  ctx.shadowBlur=scale*(.10+clearance);
  ctx.fill(path);
  ctx.restore();

  // The SL03 pivot is on the axle centreline, not inside the tire.
  for(const box of tires){
    const center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());
    ctx.save();
    ctx.translate(center.x,center.z);
    ctx.scale(size.x*.51,size.z);
    const fade=ctx.createRadialGradient(0,0,0,0,0,1);
    fade.addColorStop(0,'rgba(0,0,0,.99)');
    fade.addColorStop(.25,'rgba(0,0,0,.92)');
    fade.addColorStop(.47,'rgba(0,0,0,.64)');
    fade.addColorStop(.72,'rgba(0,0,0,.16)');
    fade.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=fade;
    ctx.fillRect(-1,-1,2,2);
    ctx.restore();
  }
  const mat=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas),transparent:true,depthWrite:false,toneMapped:false});
  const shadow=new THREE.Mesh(new THREE.PlaneGeometry(canvas.width/scale,canvas.height/scale),mat);
  shadow.rotation.x=-Math.PI/2;
  shadow.renderOrder=1;
  return shadow;
}

// Only moving doors need an update. Project two ends of each panel instead of
// regenerating the full ground texture while a hinge is turning.
export function createDoorShadows(scene,doors,hatch){
  const canvas=document.createElement('canvas');
  canvas.width=128;canvas.height=64;
  const ctx=canvas.getContext('2d');
  ctx.filter='blur(9px)';
  ctx.fillRect(22,23,84,18);
  const map=new THREE.CanvasTexture(canvas);
  const plane=new THREE.PlaneGeometry(1,1);
  plane.rotateX(-Math.PI/2);
  const tracks=new Map();
  for(const node of [...doors,hatch]){
    const box=new THREE.Box3().setFromObject(node,true);
    const rear=node===hatch;
    const a=box.getCenter(new THREE.Vector3()),b=a.clone();
    const axis=rear?'z':'x';
    a[axis]=box.min[axis];b[axis]=box.max[axis];
    a.y=b.y=box.min.y;
    const mesh=new THREE.Mesh(plane,new THREE.MeshBasicMaterial({
      map,transparent:true,depthWrite:false,toneMapped:false
    }));
    mesh.visible=false;
    mesh.renderOrder=1;
    scene.add(mesh);
    tracks.set(node,{mesh,a:node.worldToLocal(a),b:node.worldToLocal(b)});
  }
  const start=new THREE.Vector3(),end=new THREE.Vector3();
  return (node,amount)=>{
    const {mesh,a,b}=tracks.get(node);
    mesh.visible=amount>0;
    if(!mesh.visible)return;
    node.updateWorldMatrix(true,false);
    start.copy(a).applyMatrix4(node.matrixWorld);
    end.copy(b).applyMatrix4(node.matrixWorld);
    mesh.position.lerpVectors(start,end,.5);
    const clearance=Math.max(0,mesh.position.y);
    mesh.position.y=0;
    const dx=end.x-start.x,dz=end.z-start.z;
    mesh.rotation.y=-Math.atan2(dz,dx);
    mesh.scale.set(Math.hypot(dx,dz)*1.5,1,.65+clearance*.7);
    mesh.material.opacity=amount*.53/(1+2*clearance);
  };
}
