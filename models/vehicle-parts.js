import * as THREE from 'three';

export function prefabParts(gltf) {
  const objects=new Map(),meshes=[];
  const nodeIndex=object=>gltf.parser.associations.get(object)?.nodes;
  gltf.scene.traverse(object=>{
    const path=gltf.parser.json.nodes[nodeIndex(object)]?.name;
    if(!path)return;
    objects.set(path,object);
    const primitives=object.isMesh?[object]:object.children.filter(child=>child.isMesh&&nodeIndex(child)===undefined);
    for(const part of primitives)meshes.push({part,path});
  });
  return {objects,meshes};
}

export function sharpenVehicleTextures(material) {
  for(const texture of [material.map,material.normalMap]){
    if(texture)texture.anisotropy=8;
  }
}

// Each returned surface has its own index and bounds. Hinged parts can then move independently.
export function splitSurface(mesh, identify) {
  const source=mesh.geometry;
  const index=source.index.array;
  const {position,normal}=source.attributes;
  const center=new THREE.Vector3(), facing=new THREE.Vector3(), temp=new THREE.Vector3();
  const groups=new Map();
  mesh.updateWorldMatrix(true,false);
  const normalMatrix=new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (let i=0;i<index.length;i+=3) {
    center.set(0,0,0);
    facing.set(0,0,0);
    for (let j=i;j<i+3;j++) {
      center.add(temp.fromBufferAttribute(position,index[j]).applyMatrix4(mesh.matrixWorld));
      facing.add(temp.fromBufferAttribute(normal,index[j]).applyNormalMatrix(normalMatrix));
    }
    const key=identify(center.multiplyScalar(1/3),facing.normalize(),i/3);
    if(key===null)continue;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(index[i],index[i+1],index[i+2]);
  }
  const result={};
  for (const [key,indices] of groups) {
    const used=[...new Set(indices)];
    const positions=new Map(used.map((value,id)=>[value,id]));
    const geometry=new THREE.BufferGeometry();
    geometry.setIndex(indices.map(value=>positions.get(value)));
    for (const [name,attribute] of Object.entries(source.attributes)) {
      const {array,itemSize,normalized}=attribute;
      const output=new array.constructor(used.length*itemSize);
      used.forEach((value,id)=>output.set(array.subarray(value*itemSize,(value+1)*itemSize),id*itemSize));
      geometry.setAttribute(name,new THREE.BufferAttribute(output,itemSize,normalized));
    }
    const part=mesh.clone(false);
    part.name=`${mesh.name}-${key}`;
    part.geometry=geometry;
    mesh.parent.add(part);
    result[key]=part;
  }
  mesh.removeFromParent();
  return result;
}

export function refineCurvature(mesh) {
  const geometry=mesh.geometry;
  const index=geometry.index.array;
  const {position,normal}=geometry.attributes;
  const edges=new Map(), refined=[];
  const values=Object.fromEntries(Object.entries(geometry.attributes).map(([key,attr])=>[key,Array.from(attr.array)]));
  const edge=(a,b)=>Math.min(a,b)*position.count+Math.max(a,b);
  for(let i=0;i<index.length;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2];
    for(const [start,end] of [[a,b],[b,c],[c,a]]){
      const key=edge(start,end);
      if(!edges.has(key))edges.set(key,{start,end,count:1});
      else edges.get(key).count++;
    }
  }
  const a=new THREE.Vector3(),b=new THREE.Vector3(),na=new THREE.Vector3(),nb=new THREE.Vector3();
  const center=new THREE.Vector3(),segment=new THREE.Vector3(),offset=new THREE.Vector3();
  let next=position.count;
  for(const item of edges.values()){
    const {start,end,count}=item;
    item.index=next++;
    for(const [key,attribute] of Object.entries(geometry.attributes)){
      for(let component=0;component<attribute.itemSize;component++){
        const i=start*attribute.itemSize+component,j=end*attribute.itemSize+component;
        values[key].push((attribute.array[i]+attribute.array[j])*.5);
      }
    }
    a.fromBufferAttribute(position,start); b.fromBufferAttribute(position,end);
    na.fromBufferAttribute(normal,start).normalize();nb.fromBufferAttribute(normal,end).normalize();
    center.copy(a).lerp(b,.5);segment.subVectors(b,a);
    // Interpolate the original tangent planes on shared smooth edges. Keep panel seams in place.
    if(count===2&&na.dot(nb)>.86){
      offset.copy(na).multiplyScalar(-segment.dot(na)*.125).addScaledVector(nb,segment.dot(nb)*.125);
      center.add(offset.clampLength(0,.004));
    }
    center.toArray(values.position,item.index*3);
    na.add(nb).normalize().toArray(values.normal,item.index*3);
  }
  for(let i=0;i<index.length;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2];
    const ab=edges.get(edge(a,b)).index,bc=edges.get(edge(b,c)).index,ca=edges.get(edge(c,a)).index;
    refined.push(a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca);
  }
  for(const [key,attribute] of Object.entries(geometry.attributes)){
    geometry.setAttribute(key,new THREE.BufferAttribute(new attribute.array.constructor(values[key]),attribute.itemSize,attribute.normalized));
  }
  geometry.setIndex(refined);
  geometry.boundingBox=null;
  geometry.boundingSphere=null;
}

export function attachPivot(parent, center, objects, axis, degrees) {
  const node=new THREE.Group();
  parent.add(node);
  node.position.copy(parent.worldToLocal(center.clone()));
  for(const object of objects)node.attach(object);
  const end=new THREE.Quaternion().setFromAxisAngle(axis,THREE.MathUtils.degToRad(degrees));
  return {node,end};
}

// Normalized studio vehicles face -X; rearward is +X. Positive world-Y rotation
// moves the +Z mirror toward the rear. A reflected parent reverses axial rotation.
export function mirrorFoldQuaternion(parent, worldCenter, degrees=62) {
  parent.updateWorldMatrix(true,false);
  const local=parent.worldToLocal(worldCenter.clone());
  const axis=parent.worldToLocal(worldCenter.clone().add(new THREE.Vector3(0,1,0))).sub(local).normalize();
  const orientation=Math.sign(parent.matrixWorld.determinant())||1;
  const side=worldCenter.z<0?-1:1;
  return new THREE.Quaternion().setFromAxisAngle(axis,THREE.MathUtils.degToRad(degrees*side*orientation));
}

// Some catalog meshes have part transforms at the door root, not the physical hinge.
// For split cap geometry use its referenced vertices; its attribute array still contains
// vertices from the original, much larger panel.
export function foldingMirrorMount(parts, fallback) {
  const cap=parts.find(part=>part.userData.wrapRole==='mirror');
  if(!cap)return fallback;
  cap.updateWorldMatrix(true,false);
  const positions=cap.geometry.attributes.position,index=cap.geometry.index;
  const point=new THREE.Vector3(),center=new THREE.Vector3();
  let inboard=Infinity;
  const count=index?.count??positions.count;
  if(!count)return fallback;
  for(let i=0;i<count;i++){
    point.fromBufferAttribute(positions,index?index.getX(i):i).applyMatrix4(cap.matrixWorld);
    center.add(point);
    inboard=Math.min(inboard,Math.abs(point.z));
  }
  center.divideScalar(count);
  center.x-=.025;
  center.z=Math.sign(center.z)*inboard;
  return center;
}

export function attachFoldingMirror(parent, center, parts, degrees=62) {
  const mirror=attachPivot(parent,center,parts,new THREE.Vector3(0,1,0),0);
  mirror.end.copy(mirrorFoldQuaternion(parent,center,degrees));
  return mirror;
}

export function createMotion(parts,onMove) {
  const hinges=parts.map(({node,end})=>({node,end,amount:0,target:0}));
  const neutral=new THREE.Quaternion();
  return {
    isOpen:index=>hinges[index]?.target===1,
    isMovingOrOpen:indices=>indices.some(index=>hinges[index]?.target||hinges[index]?.amount>0),
    set(indices,open){for(const index of indices)hinges[index].target=Number(open);},
    update(delta){
      for(const hinge of hinges){
        if(hinge.amount===hinge.target)continue;
        hinge.amount+=THREE.MathUtils.clamp(hinge.target-hinge.amount,-delta,delta);
        const t=hinge.amount;
        const amount=t*t*(3-2*t);
        hinge.node.quaternion.slerpQuaternions(neutral,hinge.end,amount);
        onMove?.(hinge.node,amount);
      }
    }
  };
}

export function createDetails(panes, mirrors) {
  const windowTracks=panes.map((pane,index)=>{
    const parent=pane.parent;
    const bounds=new THREE.Box3().setFromObject(pane,true);
    const base=bounds.getCenter(new THREE.Vector3());
    base.y=bounds.min.y;
    const local=parent.worldToLocal(base.clone());
    const up=parent.worldToLocal(base.clone().add(new THREE.Vector3(0,1,0))).sub(local).normalize();
    const travel=parent.worldToLocal(base.clone().add(new THREE.Vector3(0,-(bounds.max.y-bounds.min.y)-.018,index<2?.13:-.13))).sub(local);
    const clip=new THREE.Plane();
    const clipAtRest=new THREE.Plane().setFromNormalAndCoplanarPoint(up,local);
    const material=pane.material.clone();
    material.onBeforeCompile=pane.material.onBeforeCompile;
    material.customProgramCacheKey=pane.material.customProgramCacheKey;
    material.clippingPlanes=[clip];
    clip.copy(clipAtRest).applyMatrix4(parent.matrixWorld);
    pane.material=material;
    return {parent,pane,closed:pane.position.clone(),travel,clip,clipAtRest,amount:0,target:0};
  });
  const identity=new THREE.Quaternion();
  let folded=0,amount=0;
  return {
    get folded(){return folded===1;},
    get movingMirrors(){return amount>0 || folded===1;},
    fold(value){folded=Number(value);},
    windows(indices,value){for(const index of indices)windowTracks[index].target=value;},
    update(delta){
      amount+=THREE.MathUtils.clamp(folded-amount,-delta*1.4,delta*1.4);
      const phase=amount*amount*(3-2*amount);
      for(const {node,end} of mirrors)node.quaternion.slerpQuaternions(identity,end,phase);
      for(const track of windowTracks){
        track.amount+=THREE.MathUtils.clamp(track.target-track.amount,-delta*1.5,delta*1.5);
        track.pane.position.copy(track.closed).addScaledVector(track.travel,track.amount);
        track.parent.updateWorldMatrix(true,false);
        track.clip.copy(track.clipAtRest).applyMatrix4(track.parent.matrixWorld);
      }
    }
  };
}

export function rigidWheel(parent, parts, center) {
  const axle=new THREE.Group(), wheel=new THREE.Group();
  parent.add(axle);
  axle.position.copy(parent.worldToLocal(center.clone()));
  axle.rotation.x=Math.PI/2;
  axle.add(wheel);
  for(const part of parts)wheel.attach(part);
  return wheel;
}
