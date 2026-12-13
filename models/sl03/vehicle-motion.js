import * as THREE from 'three';

export function createVehicleMotion(doors, hatch, onMove) {
  const hinges = [...doors, hatch].map((node, index) => {
    const axis = index === 4 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const angle = THREE.MathUtils.degToRad(index === 4 ? -59 : -65);
    const closed = node.quaternion.clone();
    const open = closed.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle));
    return { node, closed, open, target: false, progress: 0 };
  });
  return {
    isOpen: index => hinges[index].target,
    isMovingOrOpen: indices => indices.some(index=>hinges[index].target||hinges[index].progress>0),
    set(indices, open) {
      for (const index of indices) hinges[index].target = open;
    },
    update(delta) {
      for (const hinge of hinges) {
        const next = THREE.MathUtils.clamp(hinge.progress + delta * (hinge.target ? 1 : -1), 0, 1);
        if (next === hinge.progress) continue;
        hinge.progress = next;
        // Using the same progress in either direction avoids snapping when reversed mid-swing.
        const amount=next * next * (3 - 2 * next);
        hinge.node.quaternion.slerpQuaternions(hinge.closed, hinge.open, amount);
        onMove?.(hinge.node,amount);
      }
    }
  };
}

function extractTriangles(geometry, pick) {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const kept=[], moved=[];
  for(let first=0;first<source.attributes.position.count;first+=3){
    (pick(source,first)?moved:kept).push(first,first+1,first+2);
  }
  if(!moved.length)return null;
  const remap = indices => {
    const next = new THREE.BufferGeometry();
    for(const [name,attribute] of Object.entries(source.attributes)){
      const array = new attribute.array.constructor(indices.length*attribute.itemSize);
      indices.forEach((id,i)=>{
        const start=id*attribute.itemSize;
        for(let k=0;k<attribute.itemSize;k++)array[i*attribute.itemSize+k]=attribute.array[start+k];
      });
      next.setAttribute(name,new THREE.BufferAttribute(array,attribute.itemSize,attribute.normalized));
    }
    return next;
  };
  return {moved:remap(moved),kept:kept.length?remap(kept):null};
}

function setupMirror(door,side,pickables){
  const model=door.getObjectByName('Door_F');
  const pivot=new THREE.Group();
  model.add(pivot);
  const worldPivot=new THREE.Vector3(-.745,1.033,side*.85);
  pivot.position.copy(model.worldToLocal(worldPivot.clone()));
  pivot.updateWorldMatrix(true,false);
  const axis=model.worldToLocal(worldPivot.clone().add(new THREE.Vector3(0,1,0))).sub(pivot.position).normalize();
  for(const mesh of [...model.children]){
    if(!mesh.isMesh || mesh.material.name==='windows_m')continue;
    const name=mesh.material.name;
    if(name==='mirror_m'||name==='trans_side_m'||mesh.name==='mesh_3_1'){pivot.attach(mesh);continue;}
    const selection=extractTriangles(mesh.geometry,(geo,first)=>{
      const marks=geo.attributes.wrapMark;
      if(marks)return marks.getX(first)===8||marks.getX(first)===9;
      const face=first/3;
      if(mesh.name==='mesh_3_3')return face>=1219&&face<4464;
      if(mesh.name==='mesh_3_4')return face<556;
      return false;
    });
    if(!selection)continue;
    const moving=mesh.clone();moving.name=`${mesh.name}-mirror`;
    moving.geometry=selection.moved;
    model.add(moving);
    pivot.attach(moving);
    if(pickables.includes(mesh))pickables.push(moving);
    if(selection.kept)mesh.geometry=selection.kept;
    else mesh.visible=false;
  }
  const end=new THREE.Quaternion().setFromAxisAngle(axis,THREE.MathUtils.degToRad(65*side));
  return {pivot,end};
}

export function createVehicleDetails(doors, pickables){
  const mirrors=[setupMirror(doors[0],1,pickables),setupMirror(doors[2],-1,pickables)];
  const windows=doors.map((door,id)=>{
    const pane=door.getObjectByName(id%2===0?'mesh_3_7':'mesh_4_4');
    const parent=pane.parent;
    const side=id<2?1:-1;
    const origin=pane.getWorldPosition(new THREE.Vector3());
    const travel=parent.worldToLocal(origin.clone().add(new THREE.Vector3(0,-.49,side*.16))).sub(parent.worldToLocal(origin.clone()));
    const props=pane.geometry.attributes.position;
    let bottom=Infinity;
    const point=new THREE.Vector3();
    for(let i=0;i<props.count;i++)bottom=Math.min(bottom,point.fromBufferAttribute(props,i).applyMatrix4(pane.matrixWorld).y);
    const at=new THREE.Vector3(origin.x,bottom-.004,origin.z);
    const localPoint=parent.worldToLocal(at.clone());
    const normal=parent.worldToLocal(at.clone().add(new THREE.Vector3(0,1,0))).sub(localPoint).normalize();
    const localPlane=new THREE.Plane().setFromNormalAndCoplanarPoint(normal,localPoint);
    const material=pane.material.clone();
    material.onBeforeCompile=pane.material.onBeforeCompile;
    const clip=new THREE.Plane();
    material.clippingPlanes=[clip];
    pane.material=material;
    return {pane,parent,travel,localPlane,clip,closed:pane.position.clone(),amount:0,target:0};
  });
  const identity=new THREE.Quaternion();
  let target=0,progress=0;
  return {
    get folded(){return target===1;},
    get movingMirrors(){return progress>0;},
    fold(value){target=Number(value);},
    windows(indices,value){for(const index of indices) windows[index].target=value;},
    update(delta){
      progress+=THREE.MathUtils.clamp(target-progress,-delta,delta);
      const eased=progress*progress*(3-2*progress);
      for(const {pivot,end} of mirrors)pivot.quaternion.slerpQuaternions(identity,end,eased);
      for(const window of windows){
        const {pane,parent,travel,localPlane,clip,closed,target}=window;
        window.amount+=THREE.MathUtils.clamp(target-window.amount,-delta*1.7,delta*1.7);
        pane.position.copy(closed).addScaledVector(travel,window.amount);
        parent.updateWorldMatrix(true,false);
        clip.copy(localPlane).applyMatrix4(parent.matrixWorld);
      }
    }
  };
}
