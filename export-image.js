// Render the vehicle directly into the existing alpha-enabled framebuffer.
// Keep the vehicle's current lights/environment and articulation, but exclude
// all drawable objects outside the vehicle (floors, shadows, city and effects).
import * as THREE from 'three';

export function captureVehiclePng(renderer,scene,camera,car){
  const vehicle=new Set();
  car.traverse(node=>vehicle.add(node));
  const hidden=[];
  scene.traverse(node=>{
    if(!vehicle.has(node)&&node.visible&&(node.isMesh||node.isLine||node.isPoints||node.isSprite)){
      hidden.push(node);
    }
  });
  const previous={
    background:scene.background,
    fog:scene.fog,
    color:renderer.getClearColor(new THREE.Color()),
    alpha:renderer.getClearAlpha(),
    autoClear:renderer.autoClear,
    target:renderer.getRenderTarget(),
    needsShadowUpdate:renderer.shadowMap.needsUpdate
  };
  try{
    hidden.forEach(node=>node.visible=false);
    scene.background=null;
    scene.fog=null;
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000,0);
    renderer.autoClear=true;
    if(renderer.shadowMap.enabled)renderer.shadowMap.needsUpdate=true;
    renderer.render(scene,camera);
    return renderer.domElement.toDataURL('image/png');
  }finally{
    hidden.forEach(node=>node.visible=true);
    scene.background=previous.background;
    scene.fog=previous.fog;
    renderer.setRenderTarget(previous.target);
    renderer.setClearColor(previous.color,previous.alpha);
    renderer.autoClear=previous.autoClear;
    // A new visible-scene shadow pass must not reuse our isolated export map.
    renderer.shadowMap.needsUpdate=renderer.shadowMap.enabled||previous.needsShadowUpdate;
  }
}
