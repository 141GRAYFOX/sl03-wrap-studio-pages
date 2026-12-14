import {mobileSideGlassTile,mobileRoofGlassTile,mobileRearGlassTile} from './atlas-tiles.js';
import {wrapMaterialPatch,FRONT_SIDE_GLASS,sideRearTurnFor} from '../models/sl03/wrap-surfaces.js';

import {requireRegionCoverage} from './coverage-audit.js';

// Sample in the editor projection, but always write into the native recipe's UV chart.
// SL03 keeps the original curved bumper tile even for a planar editor layer.
const fixedBumper=(modelId,id)=>modelId==='sl03-app'&&id===2;
const mirrorTile=id=>id===8||id===9;
export function mobileAtlasLayout(uniforms,modelId,surfaces,fixedSides){
  const round=n=>Math.round(n*1e6)/1e6;
  return modelId+'-opaque-v1:'+JSON.stringify(uniforms.wrapBounds.value.map((v,i)=>{
    const curved=mirrorTile(i)?modelId==="sl03-app":fixedBumper(modelId,i)||(fixedSides&&i<2)||uniforms.wrapOptions.value[i].x>.5;
    const side=i<2&&curved&&surfaces?.regions[i].curved;
    const box=mirrorTile(i)||fixedBumper(modelId,i)||(i>=3&&uniforms.wrapOptions.value[i].x<0)?surfaces?.regions[i]?.[curved?"curved":"planar"]:side&&(side.atlasBounds||(fixedSides&&side));
    const values=box?[box.min.x,box.min.y,box.size.x,box.size.y]:[v.x,v.y,v.z,v.w];
    return [curved,...values.map(round)];
  }));
}

export function renderMobileAtlas({THREE,renderer,surfaces,store,uniforms},{modelId,profile,paintHex,buildMapping=false,fixedOpaque=false,captureProjection=false,glassFilm=false,expectedCoverage=null}){
    const TILE=1024,N=4,SIZE=TILE*N,padding=10;
    const chartId=(id,kind)=>{
      if(kind===3)return mobileRoofGlassTile(modelId);
      if(kind===1||kind===FRONT_SIDE_GLASS)return mobileSideGlassTile(modelId,id);
      return kind===2?mobileRearGlassTile:kind===4?13+id:id;
    };
    // Sample artwork in the selected mode while packing into the verified stock UV layout.
    const fixedSides=fixedOpaque&&modelId!=='l06';
    const cfg=uniforms.wrapOptions.value;
    const active=id=>store[id].layers.length>0||!!store[id].color;
    const need=(id,kind)=>{
      if(id<0||(kind===FRONT_SIDE_GLASS&&!glassFilm))return false;
      if(fixedOpaque)return glassFilm||kind===0||kind>3;
      if((kind===1||kind===2)&&cfg[id].y%2<.5)return false;
      return active(id)||((kind===3||kind===4)&&active(5))||((id===2||kind===5)&&(active(0)||active(1)));
    };
    const atlasScene=new THREE.Scene();
    const geometry=new THREE.BufferGeometry();
    const values={position:[],r:[],p:[],s:[],m:[],base:[],audit:[]};
    const byPart=[], projection=captureProjection?[]:null;
    const paint=profile.paintLinear&&paintHex.toLowerCase()===profile.paintDefault
      ?new THREE.Color().setRGB(...profile.paintLinear):new THREE.Color(paintHex);
    const glassSurface={};
    for(const part of surfaces.targets){
      const attrs=part.geometry.attributes;
      if(buildMapping&&!part.userData.bakeSource)throw Error(`Missing original source for ${part.name}`);
      const partValues=[];
      let isGlass=false;
      for(let i=0;i<attrs.position.count;i+=3){
        const id=attrs.wrapMark.getX(i),kind=attrs.wrapMark.getY(i);
        if(!need(id,kind))continue;
        const slot=chartId(id,kind);
        // The roof and roof glass share one coordinate chart. Other glass is kept in separate tiles.
        const glass=(kind>=1&&kind<=3)||kind===FRONT_SIDE_GLASS;
        const tint=glass&&glassFilm?new THREE.Color(0):glass?new THREE.Color().setRGB(.025,.034,.048):paint;
        if(glass){isGlass=true;glassSurface[slot]=(glassSurface[slot]||0)+1;}
        const editorBox=uniforms.wrapBounds.value[id];
        // Spoiler atlas covers the whole part; only the central area is
        // editable as separate artwork. The same shader paints both end caps.
        const curved=fixedOpaque&&mirrorTile(id)?modelId==="sl03-app":(fixedOpaque&&fixedBumper(modelId,id))||(fixedSides&&id<2)||cfg[id].x>.5;
        const chart=surfaces.regions[id]?.[curved?'curved':'planar'];
        const extent=chart?.atlasBounds||((fixedSides&&id<2||fixedOpaque&&(mirrorTile(id)||fixedBumper(modelId,id)||cfg[id].x<0))&&chart);
        const box=extent?{x:extent.min.x,y:extent.min.y,z:extent.size.x,w:extent.size.y}:editorBox;
        for(let j=0;j<3;j++){
          const n=i+j;
          const [x,y,z,w]=Array.from(attrs.wrapCoords.array.subarray(n*4,n*4+4));
          const front=Array.from(attrs.wrapFrontSides.array.subarray(n*4,n*4+4));
          const mirror=mirrorTile(id)&&!curved;
          const scale=mirror?1.8/(1.8-front[0]):1;
          const stock=id<2&&curved&&part.geometry.userData.stockSideUV;
          const [u,v]=stock?[stock[n*2],stock[n*2+1]]:curved?[z,w]:[x*scale,y*scale];
          let nearU=(u-box.x)/box.z,nearV=(v-box.y)/box.w;
          // The S05 panorama extends beyond the editable area at its leading edge.
          if(modelId==='s05'&&kind===3){
            nearU=(nearU+.02)/1.04;
            nearV=(nearV+.11)/1.12;
          }
          const px=((slot%N)*TILE+padding+nearU*(TILE-2*padding))/SIZE;
          const py=(Math.floor(slot/N)*TILE+padding+nearV*(TILE-2*padding))/SIZE;
          values.position.push(px*2-1,py*2-1,0);
          values.r.push(...attrs.wrapRest.array.subarray(n*3,n*3+3));
          values.p.push(x,y,z,w);values.s.push(...front);values.m.push(id,kind);values.audit.push(slot===15?0:1);
          values.base.push(tint.r,tint.g,tint.b,glass && !glassFilm ? .74 : 1);
          if(projection)projection.push(px,py);
          if(buildMapping)partValues.push(...attrs.position.array.subarray(n*3,n*3+3),px,py);
        }
      }
      if(partValues.length)byPart.push({source:part.userData.bakeSource,glass:isGlass,faces:partValues});
    }
    const make=(array,size)=>new THREE.Float32BufferAttribute(array,size);
    for(const [name,size] of Object.entries({position:3,r:3,p:4,s:4,m:2,base:4,audit:1}))geometry.setAttribute(name,make(values[name],size));
    const fragment=`#include <common>
in vec4 surfaceBase;
flat in float auditSurface;
out vec4 resultColor;
void main(){
  vec4 diffuseColor=surfaceBase;
  #include <color_fragment>
  vec3 c=clamp(diffuseColor.rgb,0.0,1.0);
  vec3 encoded=mix(12.92*c,1.055*pow(c,vec3(1.0/2.4))-.055,step(vec3(.0031308),c));
  resultColor=vec4(encoded,diffuseColor.a);
}`;
    const generated={uniforms:{},vertexShader:'',fragmentShader:fragment};
    const hook={};wrapMaterialPatch(uniforms,{frontCenter:0,sl03Front:modelId==="sl03-app",roofGlassStart:modelId==='s05'?-.14:-3,displayPlate:false,s05RearTurn:sideRearTurnFor(modelId),spoilerSideCaps:modelId!=='l07',regionCount:store.length})(hook);hook.onBeforeCompile(generated);
    const material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:generated.uniforms,
      side:THREE.DoubleSide,depthTest:false,depthWrite:false,
      vertexShader:`in vec3 r;in vec4 p;in vec4 s;in vec2 m;in vec4 base;in float audit;
out vec3 vWrapRest;out vec4 vWrapCoords;out vec4 vWrapFrontSides;flat out vec2 vWrapMark;out vec4 surfaceBase;flat out float auditSurface;
void main(){vWrapRest=r;vWrapCoords=p;vWrapFrontSides=s;vWrapMark=m;surfaceBase=base;auditSurface=audit;gl_Position=vec4(position,1.0);}`,
      fragmentShader:generated.fragmentShader.replace('(!glass || gl_FrontFacing)','true')});
    const sheet=new THREE.Mesh(geometry,material);sheet.frustumCulled=false;atlasScene.add(sheet);
    const target=new THREE.WebGLRenderTarget(SIZE,SIZE,{depthBuffer:false});
    function renderAtlas(check=false){
      renderer.setRenderTarget(target);renderer.setClearColor(0,0);renderer.clear();renderer.render(atlasScene,new THREE.Camera());
      const pixels=new Uint8Array(SIZE*SIZE*4);renderer.readRenderTargetPixels(target,0,0,SIZE,SIZE,pixels);
      renderer.setRenderTarget(null);
      if(check)requireRegionCoverage(expectedCoverage,pixels);
      const canvas=document.createElement('canvas');canvas.width=SIZE;canvas.height=SIZE;
      const ctx=canvas.getContext('2d');const raster=ctx.createImageData(SIZE,SIZE);
      for(let row=0;row<SIZE;row++){
        const index=row*SIZE*4;
        raster.data.set(pixels.subarray(index,index+SIZE*4),(SIZE-1-row)*SIZE*4);
      }
      ctx.putImageData(raster,0,0);
      return canvas.toDataURL();
    }
    const priorTarget=renderer.getRenderTarget(), priorColor=renderer.getClearColor(new THREE.Color()).clone(),priorAlpha=renderer.getClearAlpha();
    try{
    const atlas=renderAtlas();
    // Preserve true film opacity independently of RGB, notably for faded edges and same-color artwork.
    let coverage;
    if(modelId==='s7'||fixedOpaque){
      material.fragmentShader=material.fragmentShader.replace(
        'resultColor=vec4(encoded,diffuseColor.a);',expectedCoverage?
        'float mark = auditSurface < 0.5 ? 0.0 : float(region+1)+(regionInkAlpha>0.00196?16.0:0.0)+(regionTintAlpha>0.00196?32.0:0.0)+(roofInkAlpha>0.00196?64.0:0.0)+(roofTintAlpha>0.00196?128.0:0.0);resultColor=vec4(filmAlpha,glass?1.0:0.0,mark/255.0,1.0);':
        'resultColor=vec4(filmAlpha,glass?1.0:0.0,1.0,1.0);');
      material.needsUpdate=true;
      coverage=renderAtlas(expectedCoverage!==null);
    }
    const fallback=[paint.r,paint.g,paint.b].map(v=>Math.round(255*(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055)));
    return {parts:byPart,atlas,coverage,fallback,glassSurface,projection:projection&&new Float32Array(projection),layout:fixedOpaque?mobileAtlasLayout(uniforms,modelId,surfaces,fixedSides):null};
    }finally{
      renderer.setRenderTarget(priorTarget);renderer.setClearColor(priorColor,priorAlpha);
      target.dispose();geometry.dispose();material.dispose();
    }
}
