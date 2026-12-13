import * as THREE from 'three';

// Secondary vehicles stay beyond the adjacent bays. Their differing rooflines,
// sidelights and body colours give scale to the street without blocking the wrap.
export function buildTraffic(root) {
  const group=new THREE.Group();
  root.add(group);
  const trim=new THREE.MeshStandardMaterial({color:0x161c27,roughness:.34,metalness:.28});
  const tire=new THREE.MeshStandardMaterial({color:0x101014,roughness:.85});
  const glass=new THREE.MeshStandardMaterial({color:0x233040,metalness:.62,roughness:.13});
  const silver=new THREE.MeshStandardMaterial({color:0xbcbcbc,metalness:.75,roughness:.33});
  const front=new THREE.MeshStandardMaterial({color:0xe0ebff,emissive:0xdceaff});
  const rear=new THREE.MeshStandardMaterial({color:0x950908,emissive:0xff1107});
  const coats=[0x5e6776,0xeee9e4,0x673232,0x19273a,0xbdb7ab,0x3a5156]
    .map(color=>new THREE.MeshStandardMaterial({color,metalness:.49,roughness:.23}));
  const box=new THREE.BoxGeometry();
  const wheel=new THREE.CylinderGeometry(.337,.337,.21,24).rotateZ(Math.PI/2);
  const hub=new THREE.CylinderGeometry(.217,.217,.218,20).rotateZ(Math.PI/2);
  const batches=new Map(), part=new THREE.Object3D();
  function stamp(frame,geometry,mat,x=0,y=0,z=0,w=1,h=1,d=1) {
    const key=geometry.id+'-'+mat.id;
    if(!batches.has(key))batches.set(key,{geometry,mat,transforms:[]});
    part.position.set(x,y,z);
    part.scale.set(w,h,d);
    part.updateMatrix();
    batches.get(key).transforms.push(part.matrix.clone().premultiply(frame));
  }
  // Width and height at each longitudinal section of the shell.
  function shell(sections) {
    const vertices=[],idx=[];
    for(const [z,w,b,t] of sections){
      const a=vertices.length/3;
      for(const [x,y] of [[-.9,0],[.9,0],[1,.23],[1,.85],[.9,1],[-.9,1],[-1,.85],[-1,.23]])
        vertices.push(w*x,b+(t-b)*y,z);
      if(a)for(let i=0;i<8;i++){
        const j=(i+1)%8;
        idx.push(a+i-8,a+j-8,a+i,a+i,a+j-8,a+j);
      }
    }
    const end=vertices.length/3-8;
    for(let i=1;i<7;i++)idx.push(0,i+1,i,end,end+i,end+i+1);
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  const body=shell([[-2.31,.77,.31,.88],[-2.12,.88,.21,.99],[-1.47,.925,.2,1.02],
    [.9,.92,.2,.95],[1.67,.9,.22,.9],[2.18,.81,.24,.77],[2.3,.68,.31,.69]]);
  const cabins=[false,true].map(tall=>{
    const height=tall?1.63:1.41;
    const tail=tall?-1.8:-1.06;
    return {
      glass:shell([[tall?-2.07:-1.94,.84,.89,.98],[tail,.735,.92,height],[-.69,.74,.91,height+.04],
        [.34,.714,.9,height],[1.34,.829,.87,.93]]),
      roof:shell([[tail,.72,height-.037,height+.027],[-.69,.733,height,height+.073],[.34,.72,height-.02,height+.031]])
    };
  });
  // The nearest car is three spaces away. Keep the center lanes open at the camera.
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d');
  const grad=ctx.createRadialGradient(64,64,0,64,64,64);
  grad.addColorStop(0,'#000');
  grad.addColorStop(.55,'#000c');
  grad.addColorStop(1,'#0000');
  ctx.fillStyle=grad;
  ctx.fillRect(0,0,128,128);
  const shade=new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas),transparent:true,depthWrite:false});
  const shadow=new THREE.PlaneGeometry(2.8,6.6).rotateX(-Math.PI/2);
  const cars=[
    [0,-19.2,1,0,0],[0,25.6,1,1,1],[12.3,19.2,-1,0,3],[12.3,-25.6,-1,1,4],
    [4.1,-32,1,1,3],[8.31,-58,-1,0,1],[8.31,-65,-1,1,5],[8.31,-74,-1,0,4],
    [4.1,30,1,0,2],[4.1,23,1,1,0],[8.31,65,-1,0,1],[0,70.4,1,1,4],
    [12.3,-64,-1,0,2],[-8,43,0,0,3],[22,-46,0,1,5]
  ];
  for(const [x,z,dir,style,color] of cars){
    const frame=new THREE.Matrix4().makeRotationY(dir===1?0:dir===-1?Math.PI:Math.PI/2).setPosition(x,0,z);
    const coat=coats[color],cabin=cabins[style];
    stamp(frame,shadow,shade,0,.009);
    stamp(frame,body,coat);
    stamp(frame,cabin.glass,glass);
    stamp(frame,cabin.roof,coat);
    for(const side of [-1,1]){
      for(const offset of [-1.39,1.39]){
        stamp(frame,wheel,tire,.832*side,.337,offset);
        stamp(frame,hub,silver,.839*side,.337,offset);
      }
      stamp(frame,box,trim,.944*side,1.02,.8,.205,.108,.156);
      stamp(frame,box,front,.575*side,.687,2.221,.36,.073,.096);
      stamp(frame,box,rear,.589*side,.806,-2.302,.419,.091,.058);
    }
    stamp(frame,box,trim,0,.395,2.299,1.13,.137,.032);
    stamp(frame,box,silver,0,.6,-2.314,.4,.118,.024);
  }
  for(const {geometry,mat,transforms} of batches.values()){
    const mesh=new THREE.InstancedMesh(geometry,mat,transforms.length);
    transforms.forEach((m,i)=>mesh.setMatrixAt(i,m));
    group.add(mesh);
  }
  return time=>{
    front.emissiveIntensity=time==='day'?.34:time==='sunset'?2.1:5.3;
    rear.emissiveIntensity=time==='day'?.21:time==='sunset'?1.25:2.5;
  };
}
