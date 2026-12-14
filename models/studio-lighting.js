import * as THREE from 'three';

// Metallic response, clear coat and broad studio reflections calibrated separately.
const rigs={
  // Native SL03 paint uses metallic .724 and clear-coat ratio .186.
  // The studio has its own environment; tune reflectance here, not the USB atlas.
  'sl03-app':{metal:.62,gloss:.30,coat:.19,band:.30,sky:2.25,tint:0xe2f1ff,glass:{metal:.19,sky:3.15},sharedFilmLighting:true},
  s05:{metal:.65,gloss:.22,coat:.67,band:.65,sky:1.36,tint:0xe1ecfa,glass:{metal:.26,sky:1.92}},
  l06:{metal:.69,gloss:.21,coat:.78,band:.91,sky:1.44,tint:0xffe3f7},
  // L07 native paint: metallic .94, smoothness .203, coat ratio .697.
  l07:{metal:.94,gloss:.203,coat:.697,coatRoughness:.36,band:.60,sky:1.48,tint:0xe5efff,glass:{metal:.276,sky:2.15}},
  // Exact S07 shader (.236 spread, .584 clear coat); neutral studio lighting.
  s07:{metal:1,gloss:.236,coat:.584,coatRoughness:.50,band:.56,sky:1.38,tint:0xe4ecfa},
  s7:{metal:.61,gloss:.25,coat:.52,band:.55,sky:1.19,tint:0xe2f1ff},
  g318:{metal:.14,gloss:.33,coat:.32,band:.16,sky:1.37,tint:0xfff4e7}
};


// Estimate concavity from the original indexed shell before the editor
// expands it into triangles. Shared vertices keep continuous shading.
export function shadeRecesses(car,paint){
  car.traverse(mesh=>{
    if(!mesh.isMesh||mesh.material!==paint)return;
    const g=mesh.geometry,{position:p,normal:n}=g.attributes;
    const indices=g.index.array,shade=new Float32Array(p.count);
    const a=new THREE.Vector3(),b=a.clone(),normal=a.clone();
    for(let i=0;i<indices.length;i+=3){
      for(let j=0;j<3;j++){
        const v=indices[i+j];
        a.fromBufferAttribute(p,v);
        normal.fromBufferAttribute(n,v).normalize();
        for(const k of [1,2]){
          b.fromBufferAttribute(p,indices[i+(j+k)%3]).sub(a);
          const len=b.length();
          if(len<.0001||len>.12)continue;
          const occlusion=Math.max(0,normal.dot(b)/len-.06);
          shade[v]=Math.max(shade[v],occlusion*(1-len/.12));
        }
      }
    }
    g.setAttribute('recess',new THREE.BufferAttribute(shade,1));
  });
}

export function tuneShowroom(key,car,paint){
  const rig=rigs[key];
  const materials=new Set();
  car.traverse(mesh=>{if(mesh.isMesh)materials.add(mesh.material);});
  for(const m of materials){
    if(!m.isMeshStandardMaterial||m===paint)continue;
    if(m.name==='windows_m'&&rig.glass){
      m.metalness=rig.glass.metal;
      m.envMapIntensity=rig.glass.sky;
    }else if(m.name==='windows_m'){
      m.color.set('#393a47');
      m.opacity=Math.max(.4,m.opacity-(key==='g318' ? .09 : .18));
      m.metalness=.16;
      m.envMapIntensity=key==='s7'?2.15:1.75;
      m.color.set(key==='s7'?'#585263':'#424251');
    }else if(/Leather|Cloth|车内/.test(m.name)){
      m.envMapIntensity=key==='s7'?1.5:.92;
    }else if(/轮毂|轮面|Sliver|Metal/.test(m.name)){
      m.envMapIntensity=1.65;
      m.roughness=Math.min(m.roughness,.39);
    }else if(/Tire|轮胎/.test(m.name)){
      m.envMapIntensity=1.55;
    }else if(/PlasticBlack|黑色塑料/.test(m.name)){
      m.roughness=.54;m.envMapIntensity=1.22;
    }
  }
  paint.metalness=rig.metal;
  paint.clearcoat=rig.coat;
  paint.clearcoatRoughness=rig.coatRoughness??.16;
  paint.envMapIntensity=rig.sky;
  paint.userData.studioPanel={value:1};
  const wrap=paint.onBeforeCompile,cacheKey=paint.customProgramCacheKey();
  paint.customProgramCacheKey=()=>cacheKey+'-studio-'+key;
  paint.onBeforeCompile=(shader,renderer)=>{
    wrap(shader,renderer);
    shader.vertexShader='attribute float recess; varying float vRecess;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvRecess=recess;');
    shader.uniforms.studioPanel=paint.userData.studioPanel;
    shader.uniforms.bandColor={value:new THREE.Color(rig.tint).multiplyScalar(rig.band)};
    // SL03 App preview treats matching paint and image colors consistently.
    // Explicit region finish still changes roughness in the wrap shader.
    const fragment=rig.sharedFilmLighting?shader.fragmentShader:shader.fragmentShader.replace(
      '#include <metalnessmap_fragment>',
      '#include <metalnessmap_fragment>\nmetalnessFactor=mix(metalnessFactor,.29,filmAlpha);'
    );
    shader.fragmentShader='varying float vRecess; uniform vec3 bandColor; uniform float studioPanel;\n'+fragment.replace('#include <opaque_fragment>',`
      // Reflect ceiling and side panels in world space, fading out on printed film.
      vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
      float horizon=ray.y+.11*abs(ray.x);
      float strip=exp(-pow(abs((horizon-.39)/.17),2.0));
      float low=exp(-pow(abs((horizon+.55)/.21),2.0));
      float shine=studioPanel*${rig.sharedFilmLighting?"1.0":"(1.-filmAlpha)"}*(1.-smoothstep(.23,.72,roughnessFactor));
      float facing=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
      vec3 lacquer=diffuseColor.rgb*(.13+.18*smoothstep(-.04,.53,horizon));
      lacquer+=bandColor*(strip+.65*low)*(.09+.22*diffuseColor.rgb);
      outgoingLight=mix(outgoingLight,outgoingLight*.73+lacquer*(.55+.45*facing)*envMapIntensity,shine);
      if (${key==='s7'?'true':'false'}) {
        float luma=dot(outgoingLight,vec3(.2126,.7152,.0722));
        outgoingLight=mix(outgoingLight,vec3(luma)*vec3(.92,1.,1.12),.50*shine);
      }
      outgoingLight*=1.-.8*clamp(vRecess,0.,1.);
      #include <opaque_fragment>`);
  };
  return rig.gloss;
}
