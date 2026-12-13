import * as THREE from 'three';

// Resolve the multisampled city in linear light before the studio's output
// transform. Keep the full car in focus, even from the end of the parking bay.
export function cityLens(renderer, scene, camera) {
  const depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
  const frame=new THREE.WebGLRenderTarget(1,1,{
    type:THREE.HalfFloatType, samples:4, depthTexture
  });
  const size=new THREE.Vector2(), center=new THREE.Vector3(0,.86,0);
  const uniforms={
    image:{value:frame.texture}, depthMap:{value:frame.depthTexture},
    clipRange:{value:new THREE.Vector2()}, pixelSize:{value:new THREE.Vector2()},
    focus:{value:8}, radius:{value:4}
  };
  const lens=new THREE.ShaderMaterial({
    uniforms, depthTest:false, depthWrite:false, dithering:true,
    vertexShader:`
      varying vec2 screen;
      void main(){screen=uv;gl_Position=vec4(position.xy,0.,1.);}
    `,
    fragmentShader:`
      varying vec2 screen;
      #include <common>
      #include <dithering_pars_fragment>
      uniform sampler2D image, depthMap;
      uniform vec2 clipRange, pixelSize;
      uniform float focus, radius;
      float distanceAt(vec2 uv){
        return clipRange.x*clipRange.y/mix(clipRange.y,clipRange.x,texture2D(depthMap,uv).x);
      }
      void main(){
        vec3 rgb=texture2D(image,screen).rgb;
        float z=distanceAt(screen);
        float blur=radius*smoothstep(focus+2.7,focus+22.,z);
        if(blur>.32){
          vec3 sum=rgb;
          float weights=1.;
          vec2 ray=vec2(1.,0.);
          // Sample a circular aperture. Ignore foreground colours at the silhouette.
          for(int i=0;i<52;i++){
            ray=mat2(-.73737,.67549,-.67549,-.73737)*ray;
            vec2 tap=screen+pixelSize*ray*blur*sqrt((float(i)+.5)/52.);
            float w=smoothstep(focus+2.4,focus+3.3,distanceAt(tap));
            vec3 sampleColor=texture2D(image,tap).rgb;
            w*=1.+min(1.7,dot(sampleColor,vec3(.22,.68,.1))*.6);
            sum+=w*sampleColor;
            weights+=w;
          }
          rgb=sum/weights;
        }
        vec2 v=screen-.5;
        rgb*=1.-.27*dot(v,v);
        gl_FragColor=vec4(rgb,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <dithering_fragment>
      }`
  });
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),lens);
  quad.frustumCulled=false;
  const ortho=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const render=(output=null)=>{
    renderer.getDrawingBufferSize(size);
    frame.setSize(size.x,size.y);
    uniforms.clipRange.value.set(camera.near,camera.far);
    uniforms.pixelSize.value.set(1/size.x,1/size.y);
    uniforms.focus.value=camera.position.distanceTo(center);
    uniforms.radius.value=size.y*.005;
    renderer.setRenderTarget(frame);
    renderer.render(scene,camera);
    renderer.setRenderTarget(output);
    renderer.render(quad,ortho);
  };
  render.dispose=()=>{frame.dispose();quad.geometry.dispose();lens.dispose();};
  return render;
}
