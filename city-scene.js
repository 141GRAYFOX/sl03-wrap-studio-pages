import {buildTraffic} from './city-traffic.js';
import {cityLens} from './city-lens.js';
import * as THREE from 'three';
import {buildRoad} from './city-road.js';
import {buildBuildings} from './city-buildings.js';
import {buildSidewalk} from './city-sidewalk.js';
import {roadReflection} from './city-reflection.js';

// Linear radiance for the sky, sRGB for lights and aerial perspective.
const times = {
  day: {
    zenith:[.18,.49,1.05], horizon:[1.9,2.15,2.4], glow:[3.6,3.05,2.4],
    sun:[12,13,5], key:0xfff1dd, power:3.45, sky:0xc8ddff, ambient:.84,
    haze:0xb5d2eb, density:.0055, street:0, water:0, bounce:.28, env:.72
  },
  sunset: {
    zenith:[.13,.24,.58], horizon:[2.14,1.06,.6], glow:[6,2.46,.81],
    sun:[3,3.65,-14], key:0xffb173, power:3.15, sky:0xc9dcff, ambient:.9,
    haze:0xffc291, density:.0072, street:47, water:.38, bounce:.31, env:.69
  },
  night: {
    zenith:[.003,.009,.035], horizon:[.045,.094,.23], glow:[.085,.13,.3],
    sun:[14,6,-6], key:0xb0ccff, power:.74, sky:0xaccaff, ambient:.42,
    haze:0x223863, density:.009, street:147, water:1, bounce:.46, env:.83
  }
};
export const cityTimes = Object.keys(times);

function atmosphere() {
  const uniforms = Object.fromEntries(['zenith','horizon','glow','sun'].map(k=>[k,{value:new THREE.Vector3()}]));
  const sky = new THREE.Mesh(new THREE.SphereGeometry(290,48,24), new THREE.ShaderMaterial({
    uniforms, side:THREE.BackSide, depthWrite:false, fog:false,
    vertexShader:`
      varying vec3 ray;
      void main() {
        ray = position;
        vec4 clip = projectionMatrix * vec4(mat3(modelViewMatrix)*position,1.);
        gl_Position = clip.xyww;
      }`,
    fragmentShader:`
      varying vec3 ray;
      uniform vec3 zenith, horizon, glow, sun;
      float hash21(vec2 p) {
        vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
        a+=dot(a,a.yzx+33.33);
        return fract((a.x+a.y)*a.z);
      }
      float cloudNoise(vec2 p) {
        vec2 f=fract(p), i=floor(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),
          mix(hash21(i+vec2(0,1)),hash21(i+vec2(1)),f.x),f.y);
      }
      void main() {
        vec3 dir = normalize(ray);
        float elevation=max(0.,dir.y);
        vec3 color=mix(horizon,zenith,1.-exp(-4.4*elevation));
        float alignment=max(0.,dot(dir,normalize(sun)));
        vec2 uv=dir.xz*vec2(2.5,4.5)/(elevation+.09);
        float clouds=0.;
        float weight=.52;
        for(int i=0;i<5;++i){
          clouds+=cloudNoise(uv)*weight;
          uv=mat2(1.75,1.05,-1.05,1.75)*uv;
          weight*=.5;
        }
        color=mix(color,horizon,smoothstep(.43,.78,clouds)*.64*smoothstep(.025,.24,elevation));
        color+=glow*(.4*pow(alignment,8.)+.9*pow(alignment,230.)+8.*smoothstep(.99986,.99999,alignment));
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  sky.frustumCulled=false;
  sky.renderOrder=-1000;
  return {sky, set(p) {for(const key in uniforms) uniforms[key].value.fromArray(p[key]);}};
}

function captureEnvironment(renderer, root, fog) {
  // The car and its contact shadow must never appear in its own clear coat.
  // A first sky-only probe also gives the storefront glazing something to reflect.
  const stage = new THREE.Scene(), parent = root.parent;
  const shadow = renderer.shadowMap;
  const enabled = shadow.enabled, needsUpdate = shadow.needsUpdate;
  const generator = new THREE.PMREMGenerator(renderer);
  const cube = new THREE.WebGLCubeRenderTarget(512,{type:THREE.HalfFloatType});
  const probe = new THREE.CubeCamera(.1,350,cube);
  probe.position.y = 1.05;
  let skyMap;
  try {
    shadow.enabled=false;
    stage.add(root);
    const hidden=root.children.filter(obj=>obj.visible && !obj.isLight && obj.name!=='city-sky');
    try {
      for(const obj of hidden) obj.visible=false;
      probe.update(renderer, stage);
      skyMap=generator.fromCubemap(cube.texture);
    } finally {
      for(const obj of hidden) obj.visible=true;
    }
    stage.environment=skyMap.texture;
    stage.environmentIntensity=.62;
    stage.fog=fog;
    probe.update(renderer,stage);
    return generator.fromCubemap(cube.texture);
  } finally {
    root.removeFromParent();
    parent?.add(root);
    shadow.enabled=enabled;
    shadow.needsUpdate=needsUpdate;
    skyMap?.dispose();
    generator.dispose();
    cube.dispose();
  }
}

export class CityScene {
  constructor(renderer, scene, camera, rotation = 0, invalidate = ()=>{}) {
    Object.assign(this,{renderer,scene,camera});
    const root=this.root=new THREE.Group();
    root.name='City · curbside parking';
    root.rotation.y=rotation;
    this.render=cityLens(renderer,scene,camera);
    this.sky=atmosphere();
    this.sky.sky.name='city-sky';
    root.add(this.sky.sky);
    const streetscape=new THREE.Group();
    root.add(streetscape);
    const road=buildRoad(root);
    this.schedules=[road, buildBuildings(streetscape), buildSidewalk(streetscape), buildTraffic(streetscape)];
    this.pavement=roadReflection(root.getObjectByName('city-asphalt'));
    this.fog=new THREE.FogExp2(0,0);
    this.cutaway=new THREE.Plane(new THREE.Vector3(0,1,0),500);
    // Only trim objects between the orbit camera and the parking bay.
    // Leave the road in the foreground, including in long-lens side views.
    streetscape.traverse(obj=>{
      if(obj.material) obj.material.clippingPlanes=[this.cutaway];
    });
    this.hemi=new THREE.HemisphereLight(0xffffff,0xa29c99);
    this.key=new THREE.DirectionalLight();
    const s=this.key.shadow;
    Object.assign(s.camera,{left:-17,right:17,top:17,bottom:-17,near:.25,far:62});
    s.camera.updateProjectionMatrix();
    s.mapSize.set(4096,4096);
    s.bias=-.00008;
    s.normalBias=.012;
    this.fill=new THREE.DirectionalLight(0xf0f5ff);
    this.fill.position.set(-4,4,-6);
    root.add(this.hemi,this.key,this.key.target,this.fill,this.fill.target);
    this.lamps=[];
    for (const [x,z,gain] of [[-.75,6.25,1],[-.75,-9.75,1.15],[13,6.25,.94],[13,-9.75,.94]]) {
      const spot=new THREE.SpotLight(x<0?0xffe5bf:0xc0ddff,0,22,1.04,.76,2);
      spot.position.set(x,6.4,z);
      spot.target.position.set(x<0?.75:12,0,z*.57);
      spot.shadow.mapSize.set(2048,2048);
      spot.shadow.bias=-.00023;
      spot.shadow.normalBias=.012;
      spot.shadow.camera.near=.3;
      this.lamps.push({spot,gain});
      root.add(spot,spot.target);
    }
    this.ready=Promise.resolve(road.ready).then(()=>{
      this.probeDirty=true;
      if(this.active) {this.updateEnvironment(); invalidate();}
    });
  }

  activate(time, soft=false) {
    const {renderer,scene,camera}=this;
    if(!this.active){
      this.previous={
        environment:scene.environment, env:scene.environmentIntensity, background:scene.background, fog:scene.fog,
        near:camera.near, far:camera.far, clipping:renderer.localClippingEnabled,
        shadows:{enabled:renderer.shadowMap.enabled, type:renderer.shadowMap.type, autoUpdate:renderer.shadowMap.autoUpdate}
      };
      this.active=true;
      scene.add(this.root);
      scene.fog=this.fog;
      renderer.localClippingEnabled=true;
      Object.assign(renderer.shadowMap,{enabled:true, type:THREE.PCFSoftShadowMap,autoUpdate:false});
      camera.near=.065;
      camera.far=350;
      camera.updateProjectionMatrix();
    }
    if(this.time!==time) {
      this.time=cityTimes.includes(time)?time:'day';
      this.probeDirty=true;
      const p=times[this.time];
      this.sky.set(p);
      this.fog.color.setHex(p.haze);
      this.fog.density=p.density;
      for(const change of this.schedules) change(this.time);
      this.key.position.fromArray(p.sun).setLength(31);
      this.key.color.setHex(p.key);
      this.key.castShadow=this.time!=='night';
      this.hemi.color.setHex(p.sky);
      this.hemi.groundColor.setHex(this.time==='night'?0x987c67:0x9b9793);
      for(const [i,{spot,gain}] of this.lamps.entries()){
        spot.intensity=p.street*gain;
        spot.castShadow=this.time==='night' && i===0;
      }
    }
    this.soft=soft;
    this.updateEnvironment();
  }

  updateEnvironment() {
    const p=times[this.time], {scene,renderer}=this;
    if(this.probeDirty){
      this.cutaway.constant=500;
      this.key.intensity=p.power;
      this.hemi.intensity=p.ambient;
      this.fill.intensity=p.bounce;
      // A view-dependent reflection from the last frame must not be baked
      // into the next time of day's clear-coat light probe.
      this.pavement.setWetness(0);
      const probe=captureEnvironment(renderer,this.root,this.fog);
      this.pavement.setWetness(p.water);
      this.environment?.dispose();
      this.environment=probe;
      this.probeDirty=false;
    }
    scene.background=this.fog.color;
    scene.environment=this.environment.texture;
    this.setSoftLight(this.soft);
    renderer.shadowMap.needsUpdate=true;
  }

  setSoftLight(soft) {
    this.soft=soft;
    const p=times[this.time];
    this.scene.environmentIntensity=p.env*(soft?.46:1);
    this.key.intensity=p.power*(soft?.28:1);
    this.hemi.intensity=p.ambient*(soft?1.55:1);
    this.fill.intensity=p.bounce+(soft?.36:0);
  }

  streetView(orbit, view='front', height=.87) {
    const rear=view==='rear', wide=view==='wide';
    const sign=rear?-1:1;
    const {camera,root}=this;
    const distance=Math.max(1,1.16/camera.aspect);
    const aim=new THREE.Vector3((wide?-.16:-.32)*sign,height+(wide?.43:0),.18*sign).applyQuaternion(root.quaternion);
    const position=new THREE.Vector3(wide?2.28:rear?4.3:3.55,height+(wide?-.07:.16),sign*(wide?7.55:6.7)).applyQuaternion(root.quaternion);
    orbit.target.copy(aim);
    camera.position.subVectors(position,aim).multiplyScalar(distance).clampLength(0,orbit.maxDistance).add(aim);
    camera.fov=wide?34:30;
    camera.updateProjectionMatrix();
    orbit.update();
  }

  beforeRender() {
    if(!this.active)return;
    const {renderer,scene,camera}=this;
    camera.getWorldDirection(this.cutaway.normal);
    this.cutaway.constant=5.2;
    // Doors, windows and wheel positions may have changed since the last frame.
    renderer.shadowMap.needsUpdate=true;
    this.pavement.capture(renderer,scene,camera);
  }

  deactivate() {
    if(!this.active)return;
    this.active=false;
    this.root.removeFromParent();
    const {previous:p,scene,renderer,camera}=this;
    scene.environment=p.environment;
    scene.environmentIntensity=p.env;
    scene.background=p.background;
    scene.fog=p.fog;
    camera.near=p.near;
    camera.far=p.far;
    camera.updateProjectionMatrix();
    renderer.localClippingEnabled=p.clipping;
    Object.assign(renderer.shadowMap,p.shadows,{needsUpdate:true});
  }
}
