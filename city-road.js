import * as THREE from 'three';

const CURB_LEFT=-1.7, CURB_RIGHT=14, DECK=.15, ROAD=.002;

// Markings are part of the asphalt shader. They share the aggregate relief,
// receive the same shadows and never separate from the ground at grazing angles.
const streetPaint = `
  varying vec2 vStreet;
  uniform sampler2D aggregateNoise;
  float stripe(float d,float halfWidth,float aa) {
    return 1.0 - smoothstep(halfWidth-aa,halfWidth+aa,abs(d));
  }
  vec3 markings(vec2 p,vec2 aa){
    float x=p.x, z=abs(p.y), centre=abs(x-6.15);
    float sideX=6.15-centre;
    float inStreet=step(centre,7.85);
    float crossStreet=1.0-step(8.0,abs(z-44.0));
    float bay=abs(mod(z+3.2,6.4)-3.2);
    float parking=step(z,28.86)+step(60.74,z)*step(z,99.26);
    float outer=stripe(sideX-1.29,.050,aa.x);
    float inner=stripe(sideX+1.26,.042,aa.x);
    float endLine=stripe(3.2-bay,.050,aa.y)*step(abs(sideX-.015),1.325);
    float white=parking*max(endLine,max(inner,outer));
    // Lane-edge dashes and paired centre lines.
    float dashed=stripe(mod(z+2.3,6.0)-3.0,1.48,aa.y);
    white=max(white,stripe(sideX-1.72,.055,aa.x)*dashed*step(11.0,z));
    float yellow=stripe(centre-.12,.055,aa.x);
    // Zebra crossings, stop bars and lane arrows on the approach.
    float crossing=step(abs(abs(z-44.0)-9.9),1.4);
    float bars=stripe(mod(x+.37,.78)-.39,.21,aa.x)*inStreet;
    white=max(white,bars*crossing);
    yellow*=1.0-crossing;
    float forward=x<6.15?p.y:-p.y;
    float stop=stripe(forward-31.4,.15,aa.y)+stripe(forward+56.6,.15,aa.y);
    white=max(white,stop*step(.21,centre)*step(centre,6.1));
    float arrowZ=forward<0.?forward+64.7:forward-23.3;
    float ax=abs(centre-2.44);
    float arrow=max(step(ax,.095)*step(abs(arrowZ),1.4),
        step(ax,.48*(2.3-arrowZ))*step(1.3,arrowZ));
    white=max(white,arrow);
    float sideRoad=stripe(abs(z-44.)-.12,.055,aa.y)*(1.-inStreet);
    return vec3(white*(1.-crossStreet),max(yellow*(1.-crossStreet),sideRoad),sideX+1.7);
  }`;

const wear = `
  vec2 roadAA=clamp(fwidth(vStreet)*.5,vec2(.001),vec2(.14));
  float mottling=texture2D(aggregateNoise,vStreet*vec2(.035,.018)).r-.5;
  float grit=texture2D(aggregateNoise,vStreet*.135).r-.5;
  float patches=texture2D(aggregateNoise,vStreet*.0032).r-.5;
  float patina=grit*.19+mottling*.25+patches*.26;
  vec3 lines=markings(vStreet+vec2(grit,mottling)*.009,roadAA);
  float stone=diffuseColor.g;
  float wearMask=smoothstep(.014,.041,stone+.042*grit+.025*mottling);
  float roadPaint=max(lines.r,lines.g)*wearMask;
  vec3 enamel=mix(vec3(.61,.615,.57),vec3(.85,.46,.05),lines.g);
  float verge=lines.b;
  float tracks=1.-smoothstep(.05,.47,abs(abs(verge-5.43)-.82)+patches*.19);
  float bayEdge=1.0-smoothstep(.1,.56,abs(verge-2.57));
  diffuseColor.rgb*=1.0+patina-tracks*.15-bayEdge*.08;
  diffuseColor.rgb=mix(diffuseColor.rgb,enamel*(.80+patina+.9*(stone-.05)),roadPaint);
  // Cut granite channel blocks, seams and accumulated dust below the kerb.
  if(abs(abs(vStreet.y)-44.)>8.0 && verge>=0.0){
    float ditch=1.0-smoothstep(.26-roadAA.x,.26+roadAA.x,verge);
    float joint=max(stripe(mod(vStreet.y+.5,1.)-.5,.006,roadAA.y),
                    stripe(verge-.26,.008,roadAA.x));
    diffuseColor.rgb*=1.0+ditch*(.74-.55*joint);
    diffuseColor.rgb*=1.0-.70*exp(-verge*9.)-.33*stripe(verge-.26,.009,roadAA.x);
  }`;

function addRoadShader(material){
  // Low-frequency mottling breaks up repeats without expanding the scan files.
  const grain=new Uint8Array(256*256);
  let state=1531;
  for(let i=0;i<grain.length;i++){
    state=Math.imul(1664525,state)+1013904223|0;
    grain[i]=state>>>24;
  }
  const noise=new THREE.DataTexture(grain,256,256,THREE.RedFormat);
  noise.wrapS=noise.wrapT=THREE.RepeatWrapping;
  noise.magFilter=THREE.LinearFilter;
  noise.minFilter=THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps=true;
  noise.needsUpdate=true;
  material.addEventListener('dispose',()=>noise.dispose());
  material.onBeforeCompile=shader=>{
    shader.uniforms.aggregateNoise={value:noise};
    shader.vertexShader='varying vec2 vStreet;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vStreet=position.xz;');
    shader.fragmentShader=streetPaint+'\n'+shader.fragmentShader
      .replace('#include <map_fragment>','#include <map_fragment>\n'+wear)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=clamp(roughnessFactor+patina*.36-tracks*.046+roadPaint*.08,.21,.98);`);
  };
  material.customProgramCacheKey=()=>'city-road-v1';
}

function surface(name,geometry,material,root){
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name=name;
  mesh.receiveShadow=true;
  root.add(mesh);
  return mesh;
}

// Batch the paving details by material. The local +Z axis of each unit follows
// the curb, so the same profile can turn through the radius at a junction.
function batch(root,name,material,geometry=new THREE.BoxGeometry()){
  const instances=[];
  return {
    add(x,y,z,width,height,length,color,angle=0){
      instances.push({x,y,z,width,height,length,color,angle});
    },
    finish(){
      const group=new THREE.InstancedMesh(geometry,material,instances.length);
      const unit=new THREE.Object3D(), tint=new THREE.Color();
      for(let i=0;i<instances.length;i++){
        const v=instances[i];
        unit.position.set(v.x,v.y,v.z);
        unit.rotation.y=v.angle;
        unit.scale.set(v.width,v.height,v.length);
        unit.updateMatrix();
        group.setMatrixAt(i,unit.matrix);
        group.setColorAt(i,tint.set(v.color));
      }
      group.name=name;
      group.receiveShadow=true;
      root.add(group);
    }
  };
}

function curbProfile(){
  // 12 mm bevel on the exposed edge catches low street light.
  const outline=new THREE.Shape();
  outline.moveTo(-.5,-.5);
  outline.lineTo(.5,-.5);
  outline.lineTo(.5,.5);
  outline.lineTo(-.44,.5);
  outline.lineTo(-.5,.43);
  outline.closePath();
  const geometry=new THREE.ExtrudeGeometry(outline,{depth:1,bevelEnabled:false});
  geometry.translate(0,0,-.5);
  return geometry;
}

function addSidewalks(root,stone){
  const blocks=batch(root,'city-kerbs',new THREE.MeshStandardMaterial({roughness:.84}),curbProfile());
  const metal=batch(root,'city-drains',new THREE.MeshStandardMaterial({metalness:.64,roughness:.64}));
  const ribs=batch(root,'city-tactile',new THREE.MeshStandardMaterial({roughness:.82}));
  const edgeTint=[0x98978f,0x93948e,0x9c9d99,0xa3a39e,0x999b96];
  const radius=1.8;
  for(const sign of [-1,1]){
    const edge=sign===-1?CURB_LEFT:CURB_RIGHT;
    const X=d=>edge+sign*d;
    const turn=sign===-1?Math.PI:0;
    for(const [start,end] of [[-100,-52],[-36,36],[52,100]]){
      const front=start+radius,back=end-radius;
      const outline=new THREE.Shape();
      // Convert to the XY convention used by ShapeGeometry, then flatten.
      outline.moveTo(X(0),-front);
      outline.quadraticCurveTo(X(0),-start,X(radius),-start);
      outline.lineTo(X(60),-start);
      outline.lineTo(X(60),-end);
      outline.lineTo(X(radius),-end);
      outline.quadraticCurveTo(X(0),-end,X(0),-back);
      outline.closePath();
      const geometry=new THREE.ShapeGeometry(outline,12);
      geometry.rotateX(-Math.PI/2);
      const uv=geometry.getAttribute('uv');
      for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getX(i)/3.5,uv.getY(i)/2.5);
      surface('city-paving',geometry,stone,root).position.y=DECK;
      const count=Math.round(back-front),pitch=(back-front)/count;
      for(let i=0;i<count;i++){
        const z=front+(i+.5)*pitch;
        blocks.add(X(.10),.073,z,.204,.18,pitch-.006,edgeTint[i%5],turn);
      }
      for(const dir of [-1,1]){
        const corner=dir<0?front:back;
        for(let i=0;i<12;i++){
          const t=(i+.5)*Math.PI/24;
          blocks.add(X(radius-(radius-.10)*Math.cos(t)),.073,corner+dir*(radius-.10)*Math.sin(t),
            .204,.18,.234,edgeTint[i%5],turn+sign*dir*t);
        }
        for(let i=0;i<28;i++) blocks.add(X(radius+i+.5),.073,corner+dir*(radius-.10),.204,.18,.992,edgeTint[i%5],dir*Math.PI/2);
      }
      // Ribbed tactile route through the broad, unobstructed pedestrian area.
      const run=back-front;
      ribs.add(X(4.15),DECK+.002,(front+back)/2,.36,.004,run,0xb69c63);
      for(let i=-2;i<=2;i++) ribs.add(X(4.15+i*.064),DECK+.006,(front+back)/2,.027,.007,run,0xc9ad72);
      for(const z of [front,back]){
        ribs.add(X(2.18),DECK+.002,z,3.94,.004,.36,0xb69c63);
        for(let i=-2;i<=2;i++) ribs.add(X(2.18),DECK+.006,z+i*.064,3.6,.007,.027,0xc9ad72);
        for(let i=0;i<5;i++)for(let j=-2;j<=2;j++) ribs.add(X(.25+i*.065),DECK+.008,z+j*.064,.025,.01,.025,0xe0c58b);
      }
      // Cast-iron gullies run along the edge of the drainage channel.
      for(let z=Math.ceil((front-4)/8)*8+4;z<back;z+=8){
        metal.add(X(-.13),ROAD+.0005,z,.235,.002,.63,0x131618);
        for(const s of [-1,1]){
          metal.add(X(-.13+s*.11),ROAD+.003,z,.018,.004,.63,0x464444);
          metal.add(X(-.13),ROAD+.003,z+s*.30,.23,.004,.024,0x585656);
        }
        for(let j=-6;j<=6;j++)metal.add(X(-.13),ROAD+.003,z+j*.043,.215,.004,.013,0x515253);
        metal.add(X(-.13),ROAD+.003,z,.018,.004,.6,0x464444);
      }
    }
  }
  blocks.finish();
  metal.finish();
  ribs.finish();
}

export function buildRoad(root){
  const asphalt=new THREE.MeshStandardMaterial({color:0x47494b,roughness:1,normalScale:new THREE.Vector2(1.15,1.15)});
  const stone=new THREE.MeshStandardMaterial({color:0x959492,roughness:.82,normalScale:new THREE.Vector2(.74,.74)});
  const road=new THREE.PlaneGeometry(200,200).rotateX(-Math.PI/2);
  const coords=road.getAttribute('uv');
  for(let i=0;i<coords.count;i++) coords.setXY(i,coords.getX(i)*92,coords.getY(i)*92);
  addRoadShader(asphalt);
  surface('city-asphalt',road,asphalt,root).position.y=ROAD;
  addSidewalks(root,stone);

  const loader=new THREE.TextureLoader();
  async function maps(material,prefix,tint,names){
    const loaded=await Promise.all(names.map(async ([key,role])=>{
      const url='city-assets/road/'+prefix+'_'+role+'_1k.jpg';
      try{
        const map=await loader.loadAsync(url);
        map.wrapS=map.wrapT=THREE.RepeatWrapping;
        map.anisotropy=12;
        if(key==='map')map.colorSpace=THREE.SRGBColorSpace;
        return [key,map];
      }catch(error){
        console.warn('Unable to load street texture',url,error);
        return null;
      }
    }));
    for(const entry of loaded)if(entry)material[entry[0]]=entry[1];
    if(material.map)material.color.copy(tint);
    material.needsUpdate=true;
  }
  function setTime(time){
    const night=time==='night',sunset=time==='sunset';
    asphalt.roughness=night?.52:sunset?.82:1;
    asphalt.normalScale.setScalar(night?.66:1.15);
    stone.roughness=night?.63:.82;
  }
  const baseMaps=[['map','diff'],['normalMap','nor_gl']];
  setTime.ready=Promise.all([
    maps(asphalt,'clean_asphalt',new THREE.Color(.75,.78,.81),[...baseMaps,['roughnessMap','rough']]),
    maps(stone,'granite_tile_04',new THREE.Color(1.16,1.41,1.88),baseMaps)
  ]).then(()=>{});
  return setTime;
}
