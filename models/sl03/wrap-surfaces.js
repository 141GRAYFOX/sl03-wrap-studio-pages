import * as THREE from 'three';

const vector = (x,y,z) => new THREE.Vector3(x,y,z).normalize();
const X = vector(1,0,0), Y = vector(0,1,0), Z = vector(0,0,1);
const neg = v => v.clone().negate();
const definitions = [
  ['左侧',X,Y], ['右侧',neg(X),Y], ['前杠',Z,Y], ['车尾',neg(Z),Y],
  ['机盖',Z,vector(1,.20,0)], ['车顶',Z,X], ['车尾上方',neg(Z),vector(-.63,.78,0)],
  ['天幕',Z,X], ['左后视镜',vector(.43,0,.90),Y], ['右后视镜',vector(-.43,0,.90),Y]
];
export const regionNames = definitions.map(([label])=>label);
export const isSide = id => id === 0 || id === 1;
const ROOF_GLASS_START = -.26;
const WIDTH = 600, HEIGHT = 200;
const PAINT = 'A1_car_paint_m';
const WINDOW = 'windows_m';
export const ROOF_RAIL = 4;
export const REAR_CORNER = 5;
export const TAILGATE_REGION = 6;
const SPOILER_REGION=10;
// S05 stock spoiler: the dense end-cap seam starts at ~538 mm outboard
// and slopes inwards across the wing. Use the same contour for picking,
// artwork in WebGL, and the mobile atlas renderer.
const SPOILER_SEAM_FRONT_X=1.46;
const SPOILER_SEAM_REAR_X=1.76;
const SPOILER_SEAM_FRONT=.5382;
const SPOILER_SEAM_REAR=.5262;
const spoilerHalfWidth=x=>{
  const t=Math.min(1,Math.max(0,(x-SPOILER_SEAM_FRONT_X)/(SPOILER_SEAM_REAR_X-SPOILER_SEAM_FRONT_X)));
  return THREE.MathUtils.lerp(SPOILER_SEAM_FRONT,SPOILER_SEAM_REAR,t);
};
const SIDE_GLASS = 1, REAR_GLASS = 2;
export const FRONT_SIDE_GLASS = 6;
const FRONT_BUMPER = 2;
const FRONT_BLEND_START = -1.62;
const FRONT_CENTER_Z = -.074;
// S05: centered stock-model coordinates. The spoiler peak remains ahead
// of the rear turn; these constants must agree between picking and rendering.
const S05_REAR={start:1.79,end:2.17,outer:.91,limit:.54,lateral:.67,axial:.46,blendIn:.30,blendOut:.59,sideOnTop:true};
const L07_REAR={start:1.62,end:2.23,outer:.93,limit:.42,lateral:.73,axial:.43,blendIn:.55,blendOut:.78,sideOnTop:true};
export const sideRearTurnFor=key=>key==='s05'?true:key==='l07'?L07_REAR:false;
const rearConfig=value=>value===true?S05_REAR:value||S05_REAR;
function rearTurn(x,depth,config){
  const p=rearConfig(config);
  const weight=THREE.MathUtils.smoothstep(x,p.start,p.end);
  const inward=THREE.MathUtils.clamp(p.outer-depth,0,p.limit);
  return [weight*(p.lateral*inward-p.axial*Math.max(0,x-p.start)),weight];
}
const LEFT_MIRROR = 8;
const MIRROR_FIRST_FACE = 1153, MIRROR_END_FACE = 1916;
export const MIRROR_VIEW_DISTANCE = 1.8;
export const isMirror = id => id === LEFT_MIRROR || id === LEFT_MIRROR + 1;
const mirrorPerspective = depth => MIRROR_VIEW_DISTANCE / (MIRROR_VIEW_DISTANCE-depth);

function readPart(mesh) {
  const geometry = mesh.geometry;
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const world = new Float32Array(position.count*3);
  const outward = new Float32Array(position.count*3);
  const matrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const tmp = new THREE.Vector3();
  const seen = new Uint8Array(position.count);
  const indices = geometry.index.array;
  // The source shares large accessors across primitives. Only expand vertices used by this mesh.
  for (const index of indices) {
    if (seen[index]) continue;
    seen[index] = 1;
    tmp.fromBufferAttribute(position,index).applyMatrix4(mesh.matrixWorld).toArray(world,index*3);
    tmp.fromBufferAttribute(normal,index).applyNormalMatrix(matrix).toArray(outward,index*3);
  }
  return {mesh,indices,world,outward};
}

function depthAtlas(parts, u, v, axis, xmin, xmax, ymin, ymax, measurePaint = false) {
  const depth = new Float32Array(WIDTH*HEIGHT).fill(-10);
  const paintDepth = measurePaint ? new Float32Array(WIDTH*HEIGHT).fill(-10) : null;
  const sx = (WIDTH-1)/(xmax-xmin), sy = (HEIGHT-1)/(ymax-ymin);
  const vertex = index => {
    const x = current[index*3], y = current[index*3+1], z = current[index*3+2];
    return [(x*u.x+y*u.y+z*u.z-xmin)*sx,(x*v.x+y*v.y+z*v.z-ymin)*sy,x*axis.x+y*axis.y+z*axis.z];
  };
  let current;
  parts.forEach(part=>{
    current = part.world;
    const samplePaint = paintDepth && part.mesh.material.name === PAINT;
    for(let i=0;i<part.indices.length;i+=3){
      const [ax,ay,az]=vertex(part.indices[i]),[bx,by,bz]=vertex(part.indices[i+1]),[cx,cy,cz]=vertex(part.indices[i+2]);
      const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
      if(Math.abs(det)<1e-5)continue;
      const left=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),right=Math.min(WIDTH-1,Math.floor(Math.max(ax,bx,cx)));
      const bottom=Math.max(0,Math.ceil(Math.min(ay,by,cy))),top=Math.min(HEIGHT-1,Math.floor(Math.max(ay,by,cy)));
      for(let y=bottom;y<=top;y++)for(let x=left;x<=right;x++){
        const a=((by-cy)*(x-cx)+(cx-bx)*(y-cy))/det;
        const b=((cy-ay)*(x-cx)+(ax-cx)*(y-cy))/det, c=1-a-b;
        if(Math.min(a,b,c)<-.001)continue;
        const index=y*WIDTH+x, d=a*az+b*bz+c*cz;
        if(d>depth[index])depth[index]=d;
        if(samplePaint && d>paintDepth[index])paintDepth[index]=d;
      }
    }
  });
  function indexOf(x,y) {
    const col=THREE.MathUtils.clamp(Math.round((x-xmin)*sx),0,WIDTH-1);
    const row=THREE.MathUtils.clamp(Math.round((y-ymin)*sy),0,HEIGHT-1);
    return row*WIDTH+col;
  }
  return {
    paintAt(x,y){return paintDepth[indexOf(x,y)];},
    visibleSkin(point,tolerance){return depth[indexOf(point.dot(u),point.dot(v))] - point.dot(axis) < tolerance;}
  };
}

// The beltline gives the graphics one lengthwise reference from the front wing to the rear shoulder.
// Project the actual surface into that reference so glass, door skins and the roof rail share a chart.
function sideChart(atlas, sign, frontCenter = FRONT_CENTER_Z, beltline = .82, sideToHatch = false, s05RearTurn = false, sl03Rear = false) {
  const {lerp,clamp,smoothstep} = THREE.MathUtils;
  const x0=-2.44, step=.04, columns=123;
  const samples=Array.from({length:columns},(_,i)=>{
    const x=x0+i*step;
    const depths=[-.08,-.04,0,.04,.08].map(offset=>atlas.paintAt(x,beltline+offset)).filter(depth=>depth>.40);
    if(!depths.length)return null;
    depths.sort((a,b)=>a-b);
    return depths[Math.floor(depths.length/2)];
  });
  let previous=-1;
  for(let next=0;next<=columns;next++){
    if(next<columns && samples[next]===null)continue;
    const left=samples[previous]??samples[next], right=samples[next]??left;
    for(let i=previous+1;i<next;i++)samples[i]=lerp(left,right,(i-previous)/(next-previous));
    previous=next;
  }
  const profile=samples.map((_,i)=>{
    let depth=0;
    for(let offset=-4;offset<=4;offset++)depth+=(5-Math.abs(offset))*samples[clamp(i+offset,0,columns-1)];
    return depth/25;
  });
  const distance=new Float32Array(columns);
  distance[0]=x0;
  for(let i=1;i<columns;i++){
    distance[i]=distance[i-1]+Math.hypot(step,profile[i]-profile[i-1]);
  }
  function along(x){
    const column=(x-x0)/step, i=clamp(Math.floor(column),0,columns-2), t=column-i;
    return [lerp(distance[i],distance[i+1],t),lerp(profile[i],profile[i+1],t)];
  }
  const join=FRONT_BLEND_START*sign;
  const origin=along(join)[0]-join;
  const rearStart=1.76;
  const rearOrigin=along(sign*rearStart)[0]-origin;
  function map(x,y,z,stock=false){
    const [alongSide,belt]=along(x);
    const forward=FRONT_BLEND_START-x*sign;
    const bend=smoothstep(forward,0,.69);
    const aroundNose=.8*bend*Math.max(0,.86-Math.max(0,z-frontCenter*sign));
    // Unroll the last bend of the rear quarter instead of stretching the
    // final side texel over the nearly rear-facing paint beside the hatch.
    const rear=sideToHatch?smoothstep(x*sign,1.84,2.24)*Math.max(0,.88-Math.max(.52,z)):0;
    let u=alongSide-origin+sign*(rear-aroundNose);
    // A shared cross-section tilt adds distance where the shoulder and rail turn toward the roof.
    // Measuring from the beltline avoids importing wheel arch / panel gap offsets into the doors.
    const tilt=.68*smoothstep(y,beltline-.04,beltline+.31)-.34*(1-smoothstep(y,.32,.66));
    let roll=Math.max(-.30,belt-z);
    // The C-pillar and lamp shoulder face upward. Fade out the bumper
    // projection on both axes so vertical strokes do not turn with the bumper.
    const shoulder=sl03Rear&&!stock?smoothstep(x*sign,.75,1.48)*smoothstep(y,.72,.94):0;
    if(sl03Rear&&!stock&&x*sign>rearStart){
      // Rotate toward the rear across 40 cm. Reduce axial scale gradually
      // to .48 while adding lateral travel and levelling the vertical axis.
      const run=x*sign-rearStart;
      const turn=smoothstep(run,0,.40);
      const inward=clamp(.89-(z-frontCenter*sign),0,.89);
      const distance=run-.52*(run<.40?run*run/.80:run-.20);
      u=rearOrigin+sign*(distance+.86*turn*inward);
      roll*=1-turn;
    }
    if(s05RearTurn&&z>0){
      const [delta,weight]=rearTurn(x*sign,z,s05RearTurn);
      // The side chart's axial component collapses on the back-facing skin.
      // Trade some axial extent for lateral distance, without widening the
      // complete artwork chart by the whole bumper width. Vertical scale
      // tapers back to the unrolled ordinate instead of chasing the belt.
      u+=sign*delta;
      roll=lerp(roll,clamp(roll,-.30,.14),weight);
    }
    const rise=tilt*(1-bend)*roll;
    if(!shoulder)return new THREE.Vector2(u,y+rise);
    // Both rear quarters are centred on Z=0. The 2022 nose offset does not
    // apply here. Project from slightly above and behind the side view.
    const inset=.89-z;
    const upperU=rearOrigin+sign*(.97*(x*sign-rearStart)+.245*inset);
    const upperV=.92*(y-.90)+.90+.39*inset;
    return new THREE.Vector2(lerp(u,upperU,shoulder),lerp(y+rise,upperV,shoulder));
  }
  function inverse(u,v,z){
    function solveX(y){
      let lo=x0-10,hi=x0+step*(columns-1)+10;
      for(let i=0;i<24;i++){const x=(lo+hi)/2;if(map(x,y,z).x<u)lo=x;else hi=x;}
      return (lo+hi)/2;
    }
    // In the shoulder transition horizontal placement also depends on height.
    const base=solveX(0);
    const upper=sl03Rear&&base*sign>.75?solveX(.94):base;
    const atHeight=y=>upper===base||y<=.72?base:y>=.94?upper:solveX(y);
    let lo=v-2,hi=v+2;
    for(let i=0;i<24;i++){
      const y=(lo+hi)/2;
      if(map(atHeight(y),y,z).y<v)lo=y;else hi=y;
    }
    const y=(lo+hi)/2;
    return new THREE.Vector2(atHeight(y),y);
  }
  return {map,inverse};
}

// Compensate for the bumper turning around the wheel arches and under the lower intake.
function frontChart(frontCenter = FRONT_CENTER_Z) {
  const {clamp,smoothstep} = THREE.MathUtils;
  function map(z,y,depth) {
    const width=Math.abs(z-frontCenter);
    const corner=smoothstep(width,.26,.85);
    const u=z+Math.sign(z-frontCenter)*corner*.86*Math.max(-.08,2.37-depth);
    const lower=1-smoothstep(y,.25,.66);
    const profile=2.37-.32*corner;
    return new THREE.Vector2(u,y-.54*lower*clamp(depth-profile,-.25,.25));
  }
  function inverse(u,v,depth) {
    let lo=u-1.5,hi=u+1.5;
    for(let i=0;i<24;i++){const z=(lo+hi)/2;if(map(z,v,depth).x<u)lo=z;else hi=z;}
    const z=(lo+hi)/2;
    lo=v-.4;hi=v+.4;
    for(let i=0;i<24;i++){const y=(lo+hi)/2;if(map(z,y,depth).y<v)lo=y;else hi=y;}
    return new THREE.Vector2(z,(lo+hi)/2);
  }
  return {map,inverse};
}

const freshBounds = () => ({min:new THREE.Vector2(Infinity,Infinity),max:new THREE.Vector2(-Infinity,-Infinity)});
const includes = (profile,point) => {profile.min.min(point);profile.max.max(point);};

function prepareMirrorChart(part, regions) {
  const {mesh,world,indices}=part;
  const uv=mesh.geometry.getAttribute('uv');
  const start=MIRROR_FIRST_FACE*3, end=MIRROR_END_FACE*3;
  const side=world[indices[start]*3+2]>=0?1:-1;
  const region=regions[side===1?LEFT_MIRROR:LEFT_MIRROR+1];
  // The factory shell is a continuous UV island. Keep text readable on the mirrored door.
  const native=index=>new THREE.Vector2(side*uv.getY(index),uv.getX(index));
  const bounds=freshBounds();
  for(let i=start;i<end;i++)includes(bounds,native(indices[i]));
  const center=bounds.min.clone().lerp(bounds.max,.5);
  const at=index=>new THREE.Vector3().fromArray(world,index*3);
  let worldArea=0,uvArea=0,frame;
  for(let i=start;i<end;i+=3){
    const a=indices[i], b=indices[i+1], c=indices[i+2];
    const uvA=native(a), uvAB=native(b).sub(uvA), uvAC=native(c).sub(uvA);
    const det=uvAB.cross(uvAC);
    const origin=at(a), ab=at(b).sub(origin), ac=at(c).sub(origin);
    worldArea+=ab.clone().cross(ac).length();
    uvArea+=Math.abs(det);
    if(frame || Math.abs(det)<1e-10)continue;
    const relative=center.clone().sub(uvA);
    const bWeight=relative.cross(uvAC)/det, cWeight=uvAB.cross(relative)/det;
    if(bWeight<0 || cWeight<0 || bWeight+cWeight>1)continue;
    frame={
      origin:origin.addScaledVector(ab,bWeight).addScaledVector(ac,cWeight),
      u:ab.clone().multiplyScalar(uvAC.y/det).addScaledVector(ac,-uvAB.y/det),
      v:ac.multiplyScalar(uvAB.x/det).addScaledVector(ab,-uvAC.x/det)
    };
  }
  if(!frame)throw Error(`未找到${region.label}的贴图编辑平面`);
  const scale=Math.sqrt(worldArea/uvArea);
  const makePlane=(u,v,axis)=>{
    const toWorld=new THREE.Matrix4().makeBasis(u,v,axis).setPosition(frame.origin);
    return {axis,toWorld,toChart:toWorld.clone().invert()};
  };
  const tangent=frame.u.clone().cross(frame.v).normalize();
  // Use a fixed exterior inspection angle, mirrored for the two sides.
  const axis=vector(-.53,.38,side*.76);
  const horizontal=Y.clone().cross(axis).normalize();
  const vertical=axis.clone().cross(horizontal);
  region.editPlanes={
    planar:makePlane(horizontal,vertical,axis),
    curved:makePlane(frame.u.divideScalar(scale),frame.v.divideScalar(scale),tangent)
  };
  region.axis=axis;
  const eye=frame.origin.clone().addScaledVector(axis,MIRROR_VIEW_DISTANCE);
  return {unfold:index=>native(index).sub(center).multiplyScalar(scale),eye,plane:region.editPlanes.planar.toChart};
}

function localRegion(regions,id,point,curved) {
  const region=regions[id];
  if(!region)return new THREE.Vector2();
  const result=new THREE.Vector2(point.dot(region.u),point.dot(region.v));
  if(curved && region.chart)return region.chart.map(result.x,result.y,point.dot(region.axis));
  return result;
}

function classify(part, point, normal, face, maxX, atlases) {
  const name=part.mesh.name, material=part.mesh.material.name;
  const {x,y,z}=point, side=z>=0?0:1;
  const sign=side===0?1:-1, outsideZ=normal.z*sign;
  if(material===WINDOW){
    if(name==='mesh_3_7')return [side,FRONT_SIDE_GLASS];
    if(name==='mesh_4_4'||name==='mesh_0_9')return [side,SIDE_GLASS];
    if(name==='mesh_6_7')return [TAILGATE_REGION,REAR_GLASS];
    if(name==='mesh_5_5'&&maxX>ROOF_GLASS_START)return [7,3];
    return [-1,0];
  }
  if(y<.17)return [-1,0];
  if(name==='mesh_3' && face>=MIRROR_FIRST_FACE && face<MIRROR_END_FACE)return [LEFT_MIRROR+side,0];
  if(name==='mesh_3'||name==='mesh_4'){
    const exposed=outsideZ>.14 && atlases.side[side].visibleSkin(point,.008);
    return [exposed?side:-1,0];
  }
  if(name==='mesh_6'){
    const exposed=normal.x>.08 && atlases.rear.visibleSkin(point,.022);
    if(face>=4261 || y>1.04){
      const top=normal.y>.25 && atlases.top.visibleSkin(point,.022);
      return [top||exposed?TAILGATE_REGION:-1,0];
    }
    // The fascia below the light bar belongs to the rear design and moves with the liftgate.
    return [exposed && y<.974 ? 3 : -1,0];
  }
  // The shared GLB primitives contain contiguous factory components. Keep their seams intact.
  if(name==='mesh_5'){
    if(face<1660)return [normal.y>.28?4:-1,0];
    if(face<12582){
      const corner=outsideZ>.14 && atlases.side[side].visibleSkin(point,.012);
      return [normal.x<-.12||normal.y>.28||corner?FRONT_BUMPER:-1,0];
    }
    if(face<12882)return [-1,0]; // Fixed hatch seat, concealed by the lid in its closed position.
    // The fixed painted roof rails and C-pillars extend above the side-facing depth pass.
    if(face<15959 && y>1.045 && Math.abs(z)>.45 && normal.y>.11 && atlases.top.visibleSkin(point,.016))return [side,ROOF_RAIL];
  }
  if(name==='mesh_0'){
    if(face>=7043&&face<7697)return [-1,0]; // Door jamb / sill backing.
    if((face>=4314&&face<5630) || face>=8426)return [-1,0]; // Lower bumper follows body paint.
    if(face>=8057&&face<8426)return [2,0];
    if(face>=5630&&face<7043){
      const exposed=(outsideZ>.10||normal.x>.4) && (atlases.side[side].visibleSkin(point,.017)||atlases.rear.visibleSkin(point,.009));
      return [exposed?side:-1,0];
    }
  }
  if(x<-1.66 && y<.86 && normal.x<-.52)return [2,0];
  if(x>1.82 && normal.x>.58)return [-1,0];
  if(x>ROOF_GLASS_START && y>1.23 && normal.y>.52 && atlases.top.visibleSkin(point,.025))return [5,0];
  const sideSkin=outsideZ>.21 && Math.abs(z)>.56 && normal.y>-.77;
  const visible=sideSkin && atlases.side[side].visibleSkin(point,.010);
  return [visible?side:-1,0];
}

function mirrorChart(mesh, region, side) {
  const center=new THREE.Box3().setFromObject(mesh,true).getCenter(new THREE.Vector3());
  const axis=vector(-.53,.38,side*.76);
  const u=Y.clone().cross(axis).normalize(),v=axis.clone().cross(u);
  const toWorld=new THREE.Matrix4().makeBasis(u,v,axis).setPosition(center);
  const plane={axis,toWorld,toChart:toWorld.clone().invert()};
  region.axis=axis;
  region.editPlanes={planar:plane,curved:plane};
  return {plane:plane.toChart,eye:center.clone().addScaledVector(axis,MIRROR_VIEW_DISTANCE),unfold(index,point){
    const local=point.clone().applyMatrix4(plane.toChart);
    return new THREE.Vector2(local.x,local.y).multiplyScalar(1.12-local.z*1.8);
  }};
}

export function prepareWrapSurfaces(car, layout) {
  // Cars with a spare cover share one roof chart for the glazing and the
  // metal. The spare takes the released sampler with a rear-facing plane.
  const planes=definitions.slice();
  if(layout?.spoiler)planes.push(["尾翼",Z,X]);
  if(layout?.spareCover){
    planes[6]=['后挡',neg(Z),vector(-.52,.85,0)];
    planes[7]=['备胎区',neg(Z),Y];
  }
  const regions=planes.map(([label,u,v])=>({label,u,v,axis:u.clone().cross(v).normalize(),
    planar:freshBounds(),curved:freshBounds(),depth:-Infinity}));
  car.updateMatrixWorld(true);
  const all=[];
  car.traverse(mesh=>{
    if(mesh.isMesh && (layout?layout.measure(mesh):!mesh.parent.parent?.name.startsWith('Wheel_pos')))all.push(readPart(mesh));
  });
  const maxHeight=layout?.maxHeight??1.52;
  const frontCenter=layout?.frontCenter??FRONT_CENTER_Z;
  const atlases={
    side:[depthAtlas(all,X,Y,Z,-2.5,2.5,.12,maxHeight,true),depthAtlas(all,neg(X),Y,neg(Z),-2.5,2.5,.12,maxHeight,true)],
    rear:depthAtlas(all,neg(Z),Y,X,-1.1,1.1,.1,maxHeight),
    top:depthAtlas(all,X,Z,Y,-2.5,2.5,-1.2,1.2)
  };
  if(layout)atlases.front=depthAtlas(all,Z,Y,neg(X),-1.1,1.1,.12,maxHeight);
  regions[0].chart=sideChart(atlases.side[0],1,frontCenter,layout?.beltline,layout?.sideToHatch,layout?.s05RearTurn,!layout||layout.sl03Rear);
  regions[1].chart=sideChart(atlases.side[1],-1,frontCenter,layout?.beltline,layout?.sideToHatch,layout?.s05RearTurn,!layout||layout.sl03Rear);
  regions[FRONT_BUMPER].chart=frontChart(frontCenter);
  // Keep verified App atlas coordinates independent of the artwork projection.
  if(layout?.sl03Rear)for(const side of [0,1])regions[side].curved.atlasBounds=freshBounds();
  const pickables=[];
  const p=new THREE.Vector3(), n=new THREE.Vector3(),tmp=new THREE.Vector3();
  all.forEach(part=>{
    const {mesh,world,outward,indices}=part;
    if(![PAINT,WINDOW].includes(mesh.material.name))return;
    const mirrorSide=world[indices[0]*3+2]>=0?1:-1;
    const mirrorCoordinates=layout&&mesh.userData.wrapRole==='mirror'?mirrorChart(mesh,regions[mirrorSide===1?8:9],mirrorSide):mesh.name==='mesh_3'?prepareMirrorChart(part,regions):null;
    const geometry=mesh.geometry.toNonIndexed();
    const rest=new Float32Array(indices.length*3);
    let stockSideUV;
    const coordinates=new Float32Array(indices.length*4);
    const frontSides=new Float32Array(indices.length*4);
    const marks=new Float32Array(indices.length*2);
    for(let first=0;first<indices.length;first+=3){
      p.set(0,0,0);n.set(0,0,0);
      let maxX=-Infinity;
      for(let i=first;i<first+3;i++){
        tmp.fromArray(world,indices[i]*3).toArray(rest,i*3);
        p.add(tmp);maxX=Math.max(maxX,tmp.x);
        n.add(tmp.fromArray(outward,indices[i]*3));
      }
      const [id,glass]=(layout?.classify??classify)(part,p.multiplyScalar(1/3),n.normalize(),first/3,maxX,atlases);
      for(let i=first;i<first+3;i++){
        marks[i*2]=id;marks[i*2+1]=glass;
        if(id<0)continue;
        tmp.fromArray(rest,i*3);
        const region=regions[id];
        let planar,curved,projectedBounds;
        if(isMirror(id)){
          const projected=tmp.clone().applyMatrix4(mirrorCoordinates.plane);
          planar=new THREE.Vector2(projected.x,projected.y);
          curved=mirrorCoordinates.unfold(indices[i],tmp);
          projectedBounds=planar.clone().multiplyScalar(mirrorPerspective(projected.z));
          const sight=mirrorCoordinates.eye.clone().sub(tmp).normalize();
          const normal=sight.dot(new THREE.Vector3().fromArray(outward,indices[i]*3));
          frontSides.set([projected.z,normal],i*4);
        }else{
          planar=localRegion(regions,id,tmp,false);
          curved=localRegion(regions,id,tmp,true);
        }
        if(layout?.sl03Rear&&isSide(id)){
          const stock=region.chart.map(planar.x,planar.y,tmp.dot(region.axis),true);
          stockSideUV??=new Float32Array(indices.length*2);
          stock.toArray(stockSideUV,i*2);
          if(glass!==FRONT_SIDE_GLASS)includes(region.curved.atlasBounds,stock);
        }
        coordinates.set([planar.x,planar.y,curved.x,curved.y],i*4);
        // Both rear windows share the side coordinates and are included in its coverage bounds.
        if(glass!==FRONT_SIDE_GLASS && !(glass===3 && tmp.x<(layout?.roofGlassStart??ROOF_GLASS_START))){
          includes(region.planar,projectedBounds??planar);includes(region.curved,curved);
        }
        region.depth=Math.max(region.depth,tmp.dot(region.axis));
        if(glass===ROOF_RAIL){
          const roof=regions[5], uv=localRegion(regions,5,tmp,false);
          includes(roof.planar,uv);includes(roof.curved,uv);
          roof.depth=Math.max(roof.depth,tmp.y);
        }
        if(id===FRONT_BUMPER||glass===REAR_CORNER||(id===SPOILER_REGION&&layout?.spoilerSideCaps!==false)){
          const left=localRegion(regions,0,tmp,true),right=localRegion(regions,1,tmp,true);
          frontSides.set([left.x,left.y,right.x,right.y],i*4);
          const side=tmp.z>=frontCenter?0:1;
          if(id!==SPOILER_REGION||Math.abs(tmp.z)>=spoilerHalfWidth(tmp.x)){
            const receiver=regions[side];
            includes(receiver.planar,localRegion(regions,side,tmp,false));
            const uv=side===0?left:right;
            includes(receiver.curved,uv);
            if(layout?.sl03Rear)includes(receiver.curved.atlasBounds,uv); // front bumper
          }
        }
      }
    }
    if(stockSideUV)geometry.userData.stockSideUV=stockSideUV;
    geometry.setAttribute('wrapRest',new THREE.BufferAttribute(rest,3));
    geometry.setAttribute('wrapCoords',new THREE.BufferAttribute(coordinates,4));
    geometry.setAttribute('wrapFrontSides',new THREE.BufferAttribute(frontSides,4));
    geometry.setAttribute('wrapMark',new THREE.BufferAttribute(marks,2));
    mesh.geometry=geometry;
    pickables.push(mesh);
  });
  if(!layout?.spareCover){
    for(const key of ['planar','curved']){
      regions[5][key].min.min(regions[7][key].min);
      regions[5][key].max.max(regions[7][key].max);
    }
    regions[5].depth=Math.max(regions[5].depth,regions[7].depth);
  }
  if(layout?.spoiler){
    for(const profile of [regions[SPOILER_REGION].planar,regions[SPOILER_REGION].curved]){
      profile.atlasBounds={min:profile.min.clone(),size:profile.max.clone().sub(profile.min)};
      if(layout.spoilerSideCaps!==false){
        profile.min.x=-SPOILER_SEAM_FRONT;
        profile.max.x=SPOILER_SEAM_FRONT;
      }
    }
  }
  for(const region of regions)for(const profile of [region.planar,region.curved]){
    if(!Number.isFinite(profile.min.x) || profile.max.x<=profile.min.x)throw Error(`未找到${region.label}的车衣表面`);
    if(profile.atlasBounds?.max)profile.atlasBounds.size=profile.atlasBounds.max.clone().sub(profile.atlasBounds.min);
    profile.size=profile.max.clone().sub(profile.min);
    profile.center=profile.min.clone().lerp(profile.max,.5);
  }
  return {regions,targets:pickables};
}

export function projectPoint(region, point) {
  if(region.projectionPlane){
    const p=point.clone().applyMatrix4(region.projectionPlane.matrix);
    return new THREE.Vector2(p.x,p.y);
  }
  if(region.editPlanes){
    const position=point.clone().applyMatrix4(region.editPlanes[region.mode].toChart);
    return new THREE.Vector2(position.x,position.y).multiplyScalar(region.mode==='planar'?mirrorPerspective(position.z):1);
  }
  const result=new THREE.Vector2(point.dot(region.u),point.dot(region.v));
  return region.mode==='curved'&&region.chart?region.chart.map(result.x,result.y,point.dot(region.axis)):result;
}

export function regionPoint(region, uv, depth=region.depth) {
  if(region.projectionPlane){
    const {origin,u,v}=region.projectionPlane;
    return origin.clone().addScaledVector(u,uv.x).addScaledVector(v,uv.y);
  }
  if(region.editPlanes)return new THREE.Vector3(uv.x,uv.y,0).applyMatrix4(region.editPlanes[region.mode].toWorld);
  const local=region.mode==='curved'&&region.chart?region.chart.inverse(uv.x,uv.y,depth):uv;
  return region.u.clone().multiplyScalar(local.x).addScaledVector(region.v,local.y).addScaledVector(region.axis,depth);
}

export function wrapHit(hit, getState, preferredRegion, {frontCenter=FRONT_CENTER_Z,roofGlassStart=ROOF_GLASS_START,spareCover=false,s05RearTurn=false,spoilerSideCaps=true}={}) {
  if(!hit)return null;
  const {a,b,c}=hit.face,geometry=hit.object.geometry, mark=geometry.attributes.wrapMark;
  const id=mark.getX(a),glass=mark.getY(a);
  if((id===5&&!spareCover) || id<0 || (glass===FRONT_SIDE_GLASS&&!getState(id).frontWindow) || (glass===SIDE_GLASS&&!getState(id).rearWindow) || (glass===REAR_GLASS&&getState(id).hideRearGlass))return null;
  const point=hit.object.worldToLocal(hit.point.clone());
  const vertex=(index,attr='position')=>new THREE.Vector3().fromBufferAttribute(geometry.attributes[attr],index);
  const bary=THREE.Triangle.getBarycoord(point,vertex(a),vertex(b),vertex(c),new THREE.Vector3());
  const rest=new THREE.Vector3();
  const uv=new THREE.Vector2(), coords=geometry.attributes.wrapCoords;
  const curved=getState(id).mode==='curved';
  const mirrorProjection=isMirror(id)&&!curved?geometry.attributes.wrapFrontSides:null;
  let depth=0;
  [a,b,c].forEach((index,i)=>{
    const weight=bary.getComponent(i);
    rest.addScaledVector(vertex(index,'wrapRest'),weight);
    uv.x+=weight*(curved?coords.getZ(index):coords.getX(index));
    uv.y+=weight*(curved?coords.getW(index):coords.getY(index));
    if(mirrorProjection)depth+=weight*mirrorProjection.getX(index);
  });
  if(mirrorProjection)uv.multiplyScalar(mirrorPerspective(depth));
  if(glass===3&&rest.x<roofGlassStart)return null;
  const side=rest.z>=frontCenter?0:1;
  const spoilerEnd=spoilerSideCaps&&id===SPOILER_REGION&&Math.abs(rest.z)>=spoilerHalfWidth(rest.x);
  if(spoilerEnd||((id===FRONT_BUMPER||glass===REAR_CORNER&&(!s05RearTurn||Math.abs(rest.z)>rearConfig(s05RearTurn).blendIn))&&preferredRegion===side)){
    const sides=geometry.attributes.wrapFrontSides;
    if(getState(side).mode==='curved'){
      uv.set(0,0);
      [a,b,c].forEach((index,i)=>{
        const weight=bary.getComponent(i);
        uv.x+=weight*(side===0?sides.getX(index):sides.getZ(index));
        uv.y+=weight*(side===0?sides.getY(index):sides.getW(index));
      });
    }else{
      const turn=s05RearTurn&&glass===REAR_CORNER?rearTurn(rest.x,Math.abs(rest.z),s05RearTurn)[0]:0;
      uv.set((rest.x+turn)*(side===0?1:-1),rest.y);
    }
    return {id:side,rest,world:hit.point,glass,uv};
  }
  return {id,rest,world:hit.point,glass,uv};
}

export function wrapMaterialPatch(uniforms, {frontCenter=FRONT_CENTER_Z,roofGlassStart=ROOF_GLASS_START,displayPlate=true,sl03Front=false,regionCount=definitions.length,s05RearTurn=false,premultipliedArtwork=false,spoilerSideCaps=true}={}) {
  const rear=rearConfig(s05RearTurn);
  const ids=Array.from({length:regionCount},(_,i)=>i);
  const samplers=ids.map(i=>`uniform sampler2D wrap${i};`).join('\n');
  const sample=ids.map(i=>`if (id == ${i}) return straightArtwork(texture2D(wrap${i},uv));`).join('\n');
  return material=>{
    material.customProgramCacheKey=()=>`wrap-${sl03Front}-${frontCenter}-${roofGlassStart}-${displayPlate}-${regionCount}-${JSON.stringify(s05RearTurn)}-${premultipliedArtwork}-${spoilerSideCaps}`;
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
attribute vec3 wrapRest;
attribute vec4 wrapCoords;
attribute vec4 wrapFrontSides;
attribute vec2 wrapMark;
varying vec3 vWrapRest;
varying vec4 vWrapCoords;
varying vec4 vWrapFrontSides;
flat varying vec2 vWrapMark;`).replace('#include <worldpos_vertex>',`#include <worldpos_vertex>
vWrapRest = wrapRest;
vWrapCoords = wrapCoords;
vWrapFrontSides = wrapFrontSides;
vWrapMark = wrapMark;`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
varying vec3 vWrapRest;
varying vec4 vWrapCoords;
varying vec4 vWrapFrontSides;
flat varying vec2 vWrapMark;
uniform mat4 wrapViews[${regionCount}];
vec2 screenPoint(int id,vec3 p) {
 vec4 q=wrapViews[id]*vec4(p,1.);
 return q.xy/q.w;
}
uniform vec2 rearBleed;
uniform float frontOverlap;
uniform vec4 wrapBounds[${regionCount}];
uniform vec4 wrapOptions[${regionCount}];
uniform vec3 wrapColors[${regionCount}];
uniform sampler2D displayPlate;
${samplers}
vec4 straightArtwork(vec4 color) {
 ${premultipliedArtwork?'color.rgb = min(vec3(1.0), color.rgb / max(color.a, 0.00001));':''}
 return color;
}
vec4 readArtwork(int id, vec2 point) {
 vec4 box=wrapBounds[id];
 if(id==3)box+=vec4(-rearBleed,2.*rearBleed.x,rearBleed.y);
 vec2 uv=(point-box.xy)/box.zw;
 if (any(lessThan(uv,vec2(0.0))) || any(greaterThan(uv,vec2(1.0)))) return vec4(0.0);
 ${sample}
 return vec4(0.0);
}
vec4 readSideArtwork(sampler2D artwork, vec2 uv, vec2 dx, vec2 dy) {
 if (any(lessThan(uv,vec2(0.0))) || any(greaterThan(uv,vec2(1.0)))) return vec4(0.0);
 return straightArtwork(textureGrad(artwork,uv,dx,dy));
}`).replace('#include <color_fragment>',`#include <color_fragment>
int region = int(vWrapMark.x);
int surfaceKind = int(vWrapMark.y);
bool rail = surfaceKind == ${ROOF_RAIL};
bool rearCorner = surfaceKind == ${REAR_CORNER};
bool spoiler = ${spoilerSideCaps?'true':'false'} && region == ${SPOILER_REGION};
vec3 spoilerBase = diffuseColor.rgb;
bool glass = surfaceKind > 0 && !rail && !rearCorner;
float filmAlpha = 0.0;
float regionInkAlpha = 0.0, regionTintAlpha = 0.0, roofInkAlpha = 0.0, roofTintAlpha = 0.0;
float filmRoughness = -1.0;
// Measure each side independently before choosing one. Mixed UVs at the seam pick an overly coarse mip level.
vec2 leftPoint = wrapOptions[0].x > 0.5 ? vWrapFrontSides.xy : vWrapRest.xy;
vec2 rightPoint = wrapOptions[1].x > 0.5 ? vWrapFrontSides.zw : vec2(-vWrapRest.x,vWrapRest.y);
if (${s05RearTurn?'true':'false'} && rearCorner) {
 float turn=smoothstep(${rear.start.toFixed(2)},${rear.end.toFixed(2)},vWrapRest.x);
 float inward=clamp(${rear.outer.toFixed(2)}-abs(vWrapRest.z),0.0,${rear.limit.toFixed(2)});
 float shift=turn*(${rear.lateral.toFixed(2)}*inward-${rear.axial.toFixed(2)}*max(0.0,vWrapRest.x-${rear.start.toFixed(2)}));
 if(wrapOptions[0].x<.5)leftPoint.x+=shift;
 if(wrapOptions[1].x<.5)rightPoint.x-=shift;
}
if(wrapOptions[0].x<-.5)leftPoint=screenPoint(0,vWrapRest);
if(wrapOptions[1].x<-.5)rightPoint=screenPoint(1,vWrapRest);
vec2 leftUV = (leftPoint-wrapBounds[0].xy)/wrapBounds[0].zw;
vec2 rightUV = (rightPoint-wrapBounds[1].xy)/wrapBounds[1].zw;
vec2 leftDx = dFdx(leftUV), leftDy = dFdy(leftUV);
vec2 rightDx = dFdx(rightUV), rightDy = dFdy(rightUV);
if (region >= 0 && (!glass || gl_FrontFacing)) {
 vec4 options = wrapOptions[region];
 bool frontSide = surfaceKind == ${FRONT_SIDE_GLASS};
 bool optionalGlass = surfaceKind == ${SIDE_GLASS} || surfaceKind == ${REAR_GLASS};
 bool allowed = (!optionalGlass || mod(options.y,2.0) > 0.5) && (!frontSide || options.y >= 2.0) && (surfaceKind != 3 || vWrapRest.x >= ${roofGlassStart.toFixed(4)});
 if (allowed) {
  vec2 place = options.x > 0.5 ? vWrapCoords.zw : vWrapCoords.xy;
  if(options.x<-.5)place=screenPoint(region,vWrapRest);
  bool mirrorProjection = (region == ${LEFT_MIRROR} || region == ${LEFT_MIRROR+1}) && abs(options.x) < 0.5;
  if (mirrorProjection) {
   float viewDistance = ${MIRROR_VIEW_DISTANCE.toFixed(2)};
   place *= viewDistance / (viewDistance - vWrapFrontSides.x);
  }
  vec4 frontReturn = vec4(0.0), rearReturn = vec4(0.0);
  float sideFinish = -1.0;
  if (region == ${FRONT_BUMPER} || rearCorner) {
   int side = vWrapRest.z >= ${frontCenter.toFixed(4)} ? 0 : 1;
   vec4 sideArtwork = side == 0 ? readSideArtwork(wrap0,leftUV,leftDx,leftDy) : readSideArtwork(wrap1,rightUV,rightDx,rightDy);
   if (rearCorner && wrapOptions[side].z > 0.5) sideArtwork = vec4(mix(wrapColors[side],sideArtwork.rgb,sideArtwork.a),1.0);
   if (${sl03Front?'true':'false'} && region == ${FRONT_BUMPER}) {
    float lateral = abs(vWrapRest.z - (${frontCenter.toFixed(4)}));
    frontReturn = vec4(sideArtwork.rgb,sideArtwork.a*smoothstep(0.735,0.855,lateral-frontOverlap));
    sideFinish = wrapOptions[side].w;
   }
   // The outer return takes the side art. Hand the inboard area to the
   // independent rear design without dragging a sliver of its source edge
   // across the whole rear or creating another hard seam.
   if (${s05RearTurn?'true':'false'} && rearCorner) sideArtwork.a*=smoothstep(
     ${rear.blendIn.toFixed(2)},${rear.blendOut.toFixed(2)},abs(vWrapRest.z));
   if (${s05RearTurn&&rear.sideOnTop?"true":"false"} && rearCorner) {
    // S05 and L07: the side-facing return remains part of the side design even
    // when the rear has its own base color or an opaque artwork layer.
    rearReturn = sideArtwork;
    sideFinish = wrapOptions[side].w;
   } else {
    diffuseColor.rgb = mix(diffuseColor.rgb,sideArtwork.rgb,sideArtwork.a);
   filmAlpha = sideArtwork.a;
    if (sideArtwork.a > 0.0) filmRoughness=wrapOptions[side].w;
   }
  }
  if ((surfaceKind == 3 && region != 5) || rail) {
   vec4 roofArtwork = readArtwork(5,rail ? vWrapRest.zx : place);
   roofInkAlpha = roofArtwork.a;
   roofTintAlpha = wrapOptions[5].z > 0.5 ? 1.0 : 0.0;
   if (wrapOptions[5].z > 0.5) roofArtwork = vec4(mix(wrapColors[5],roofArtwork.rgb,roofArtwork.a),1.0);
   if (roofArtwork.a > 0.0) {
    diffuseColor.rgb = mix(diffuseColor.rgb,roofArtwork.rgb,roofArtwork.a);
    filmAlpha=roofArtwork.a;
    filmRoughness=wrapOptions[5].w;
   }
  }
  // Evaluate both materials at the same continuous width cut, rather
  // than assigning whole mesh triangles to either side of the cut.
  if(spoiler)place.x=clamp(place.x,wrapBounds[region].x+.0001,wrapBounds[region].x+wrapBounds[region].z-.0001);
  vec4 artwork = readArtwork(region,place);
  if (mirrorProjection) artwork.a *= smoothstep(0.0,0.16,vWrapFrontSides.y);
  // Reverse the overlap order without adding the side film's alpha twice.
  regionInkAlpha = artwork.a*(1.0-frontReturn.a);
  regionTintAlpha = options.z > 0.5 && surfaceKind != ${SIDE_GLASS} && !frontSide ? 1.0-frontReturn.a : 0.0;
  artwork.rgb = mix(artwork.rgb,frontReturn.rgb,frontReturn.a);
  if (options.z > 0.5 && surfaceKind != ${SIDE_GLASS} && !frontSide) {diffuseColor.rgb=mix(wrapColors[region],frontReturn.rgb,frontReturn.a);filmAlpha=1.0;}
  diffuseColor.rgb = mix(diffuseColor.rgb,artwork.rgb,artwork.a);
  filmAlpha = 1.0-(1.0-filmAlpha)*(1.0-artwork.a);
  if (options.w >= 0.0) filmRoughness = options.w;
  if (frontReturn.a > 0.5) filmRoughness = sideFinish;
  if (rearReturn.a > 0.0) {
   diffuseColor.rgb = mix(diffuseColor.rgb,rearReturn.rgb,rearReturn.a);
   filmAlpha = 1.0-(1.0-filmAlpha)*(1.0-rearReturn.a);
   regionInkAlpha *= 1.0-rearReturn.a;
   regionTintAlpha *= 1.0-rearReturn.a;
   if (rearReturn.a > 0.5) filmRoughness = sideFinish;
  }
  if(spoiler){
    int side = vWrapRest.z >= 0.0 ? 0 : 1;
    vec4 cap = side == 0 ? readSideArtwork(wrap0,leftUV,leftDx,leftDy) : readSideArtwork(wrap1,rightUV,rightDx,rightDy);
    if(wrapOptions[side].z > 0.5)cap=vec4(mix(wrapColors[side],cap.rgb,cap.a),1.0);
    float seamPhase=clamp((vWrapRest.x-${SPOILER_SEAM_FRONT_X.toFixed(3)})/
                           (${SPOILER_SEAM_REAR_X.toFixed(3)}-${SPOILER_SEAM_FRONT_X.toFixed(3)}),0.0,1.0);
    float span=mix(${SPOILER_SEAM_FRONT.toFixed(4)},${SPOILER_SEAM_REAR.toFixed(4)},seamPhase);
    float distance=abs(vWrapRest.z)-span;
    float delta=max(.00002,0.5*fwidth(distance));
    float endMix=smoothstep(-delta,delta,distance);
    diffuseColor.rgb=mix(diffuseColor.rgb,mix(spoilerBase,cap.rgb,cap.a),endMix);
    filmAlpha=mix(filmAlpha,cap.a,endMix);
    regionInkAlpha*=1.0-endMix;
    regionTintAlpha*=1.0-endMix;
    if(endMix>.5)filmRoughness=wrapOptions[side].w;
  }
  // The rear film crosses the hatch seam without changing the side atlas.
  if (rearBleed.x>0.0 && region<2 && surfaceKind==0 && vWrapRest.x>2.09) {
   vec2 rearPoint=wrapOptions[3].x<-.5?screenPoint(3,vWrapRest):vec2(-vWrapRest.z,vWrapRest.y);
   vec4 spill=readArtwork(3,rearPoint);
   if (${sl03Front?'true':'false'}) {
    vec4 rearBox=wrapBounds[3];
    float inset=rearBox.z*.5+rearBleed.x-abs(rearPoint.x-rearBox.x-rearBox.z*.5);
    spill.a*=smoothstep(0.,min(.025,rearBleed.x),inset);
   }
   diffuseColor.rgb=mix(diffuseColor.rgb,spill.rgb,spill.a);
   filmAlpha=1.0-(1.0-filmAlpha)*(1.0-spill.a);
   if(spill.a>0.0 && wrapOptions[3].w>=0.0)filmRoughness=wrapOptions[3].w;
  }
  if (glass) diffuseColor.a=mix(diffuseColor.a,1.0,filmAlpha);
 }
}
#if defined(USE_AOMAP) && ${displayPlate?1:0}
vec2 plateUV=(vAoMapUv-vec2(.221,.821))/vec2(.098,.027);
if (vWrapRest.x < -2.25 && all(greaterThan(plateUV,vec2(0.0))) && all(lessThan(plateUV,vec2(1.0)))) {
 diffuseColor.rgb=texture2D(displayPlate,vec2(1.0-plateUV.x,plateUV.y)).rgb;
}
#endif`).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
if(filmRoughness>=0.0) roughnessFactor=mix(roughnessFactor,filmRoughness,glass?filmAlpha:1.0);
if(glass) roughnessFactor=mix(roughnessFactor,0.29,filmAlpha*0.75);`).replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
if(glass) metalnessFactor*=1.0-filmAlpha;`);
    };
    material.needsUpdate=true;
  };
}
