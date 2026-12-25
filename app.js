import {CityScene,cityTimes} from './city-scene.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {models,modelFor,modelFromQuery,familyFor,yearsFor,selectorFor,variantsFor,setModelQuery,compatibleYearDesign} from './models/catalog.js';
import {createCameraGuard} from './camera-guard.js';
import {artworkInteractions,artworkModes,artworkSize,blankArtwork,isArtworkScale,makeArtworkTexture,renderArtwork} from './wrap-editor.js';
import {loadLocalDesign,saveLocalDesign} from './local-design.js';
import {COVERAGE_VERSION} from './mobile-local/coverage-audit.js';
import {captureVehiclePng} from './export-image.js';
import {captureTopView} from './topview-export.js';
import {topSupported} from './topview-models.js';

const template=document.body.cloneNode(true);
template.querySelectorAll('script').forEach(script=>script.remove());
const renderer = new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
const parked=new Map();
// Keep one warm scene, or two on larger desktops. Constrained devices reuse only the renderer.
const memory=navigator.deviceMemory??4;
const capacity=memory<=2?0:memory>=8&&!matchMedia('(pointer: coarse)').matches?2:1;
let activeQuery=location.search;
window.addEventListener('popstate',()=>{
  if(location.search!==activeQuery)location.reload();
});
await openStudio();

async function openStudio(){
const lifetime=new AbortController();
const {signal}=lifetime;
let mounted=true;
const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('.editor-tabs [role="tab"]')];
function selectTab(tab) {
  for (const item of tabs) {
    const selected = item === tab;
    item.setAttribute('aria-selected', String(selected));
    item.tabIndex = selected ? 0 : -1;
    $(item.getAttribute('aria-controls')).hidden = !selected;
  }
}
for (const [index, tab] of tabs.entries()) {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', event => {
    const target = {ArrowLeft:(index+tabs.length-1)%tabs.length, ArrowRight:(index+1)%tabs.length, Home:0, End:tabs.length-1}[event.key];
    if (target === undefined) return;
    event.preventDefault();
    selectTab(tabs[target]);
    tabs[target].focus();
  });
}
const modelEntry=modelFromQuery(new URL(location.href).searchParams);
$('loading-title').textContent=`正在加载 ${modelEntry.name}`;
const {default:model}=await modelEntry.load();
const {camera:cameraSpec,controls:modelControls}=model;
const isSL03=familyFor(modelEntry)==='sl03';
const screenTools=isSL03?await import('./models/sl03/screen-projection.js'):null;
const regions=isSL03?screenTools.screenRegions(model.regions):model.regions;
const modelSelector=$('vehicleModel'),yearSelector=$('vehicleYear'),variantSelector=$('vehicleVariant');
for(const entry of models.filter(entry=>!entry.internal&&(!entry.series||entry.id===entry.series)))modelSelector.add(new Option(entry.seriesName??entry.name,entry.id));
const variants=variantsFor(modelEntry);
for(const entry of variants)variantSelector.add(new Option(entry.label,entry.id));
variantSelector.hidden=$('vehicleVariantLabel').hidden=variants.length<2;
const years=yearsFor(modelEntry);
for(const entry of years)yearSelector.add(new Option(entry.year+' 款',String(entry.year)));
yearSelector.hidden=$('vehicleYearLabel').hidden=years.length<2;
function resetModelSelectors(){
  modelSelector.value=selectorFor(modelEntry);
  variantSelector.value=modelEntry.id;
  yearSelector.value=String(modelEntry.year??'');
}
resetModelSelectors();
$('paint').value=model.bodyColor;

if(model.drawings){
  const labels={zip:'下载完整文件包',png:'高清总图',pdf:'查看与打印'};
  for(const {ext,url,name} of model.drawings.files){
    const link=document.createElement('a'), format=document.createElement('span');
    link.className=ext==='zip'?'dimension-download-link primary':'dimension-download-link';
    link.href=url;
    link.download=name;
    format.textContent=ext.toUpperCase();
    link.append(labels[ext]??'下载尺寸图',format);
    $(ext==='zip'?'drawingPackage':'drawingFormats').append(link);
  }
  $('drawingNote').textContent=model.drawings.note;
  $('dimensionDownloads').hidden=false;
}

const viewer = $('viewer');
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.localClippingEnabled = true;
viewer.append(renderer.domElement);
const maxArtSize = Math.min(2048,renderer.capabilities.maxTextureSize);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#cccccc');
const camera = new THREE.PerspectiveCamera(cameraSpec.fov,1,.005,500);
const orbit = new OrbitControls(camera,renderer.domElement);
orbit.enableDamping = false;
orbit.maxPolarAngle=cameraSpec.maxPolarAngle;
orbit.minDistance=cameraSpec.minDistance;
orbit.maxDistance=cameraSpec.maxDistance;
orbit.enablePan = false;
orbit.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
orbit.mouseButtons.LEFT = null;
orbit.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
const floor = new THREE.Mesh(new THREE.CircleGeometry(100,80),new THREE.MeshBasicMaterial({color:0xcccccc,toneMapped:false}));
floor.rotation.x = -Math.PI/2;
floor.position.y = -.03;
scene.add(floor,new THREE.HemisphereLight(0xffffff,0xa8a8a8,.25));
for (const [power,pos] of [[.6,[4,8,5]],[.18,[-5,3,-5]]]) {
  const light = new THREE.DirectionalLight(0xffffff,power);
  light.position.fromArray(pos);
  scene.add(light);
}

const indoorLights=scene.children.filter(o=>o.isLight);
const timeButtons=[...document.querySelectorAll('#cityTimes [data-time]')];
let city,cityTime='day';
let guardCamera;
function renderView(){
  guardCamera?.(camera,orbit.target);
  if(city?.active){city.beforeRender();city.render();}
  else renderer.render(scene,camera);
}

const maxRearBleed=isSL03?240:modelEntry.id==='l06'?160:0;
$('rearBleed').max=maxRearBleed;
const newRegion=id=>({frontOverlap:0,layers:[],active:0,bleed:0,frontWindow:false,rearWindow:false,hideRearGlass:regions[id].glass==='rear'&&regions[id].defaultHideRearGlass!==false,
  mode:regions[id].defaultMode,color:null,finish:'inherit'});
const store=regions.map((_,id)=>newRegion(id));
const textures=regions.map(()=>makeArtworkTexture(model.previewAlpha===true));
const uniforms=model.createUniforms(textures);
const editFields = ['angle','x','y'];
const scaleSlider=$('scale');
const scaleNumber=$('scaleNumber');
const {doors=[],hatch,windows=[],foldMirrors,spinWheels,drive,lights}=modelControls;
const allDoors=doors.map(({id})=>id);
let active = 0, loadingProject = false, editGeneration = 0;
let vehicle,car,surfaces,motion,details,ready=false,driving=false,wheels=[];
let saveTimer,saveRevision=0,saveQueue=Promise.resolve(),syncing=false;
let demoSpinning=false;
let pendingArtwork=0;
const failedArtwork=new Map();
const effects=model.createEffects?.(scene);
const getLayer = id => store[id].layers[store[id].active];

function setShowroomView() {
  const scale=Math.max(1,cameraSpec.fitRatio/camera.aspect);
  orbit.target.fromArray(cameraSpec.home.target);
  camera.position.fromArray(cameraSpec.home.offset).multiplyScalar(scale)
    .clampLength(orbit.minDistance,orbit.maxDistance).add(orbit.target);
  orbit.update();
}
function resizeView(){
  if(!mounted)return;
  const {clientWidth:w,clientHeight:h} = viewer;
  if (!w || !h) return;
  renderer.setSize(w,h);
  camera.aspect = w/h;
  camera.updateProjectionMatrix();
}
const observer=new ResizeObserver(resizeView);
observer.observe(viewer);
setShowroomView();

regions.forEach(({label,hidden},id) => {
  const button = document.createElement('button');
  // Keep stable region numbers for saved designs and mobile projections.
  button.hidden=hidden;
  button.textContent = label;
  button.onclick = () => selectRegion(id);
  $('regions').append(button);
});
function selectRegion(id) {
  active = id;
  refreshArtwork();
}
function fitScaleSlider(scale) {
  scaleSlider.min=Math.min(1,scale/2||scale);
  scaleSlider.max=Math.max(300,Number.isFinite(scale*2)?scale*2:scale);
}
function refreshArtwork(rebuildLayers = true) {
  [...$('regions').children].forEach((button,index) => {
    button.classList.toggle('active',index===active);
    button.setAttribute('aria-pressed',String(index===active));
  });
  const layer = getLayer(active);
  const state=store[active];
  const {projection,glass}=regions[active];
  $('resetArtwork').disabled=!layer;
  const region = surfaces?.regions[active];
  const {canvas} = textures[active];
  let imageInfo = '';
  if (layer && region) {
    const {naturalWidth, naturalHeight} = layer.image;
    const placedWidth = artworkSize(region,layer).x;
    const ppi=naturalWidth/placedWidth*.0254;
    const sourcePpi=Number.isFinite(ppi)?ppi.toFixed(1):'—';
    imageInfo = `原图 ${naturalWidth} × ${naturalHeight} px · 当前摆放约 ${sourcePpi} PPI（按模型估算） · 分区预览 ${canvas.width} × ${canvas.height} px`;
  }
  $('imageInfo').textContent = imageInfo;
  $('frontControls').hidden=!isSL03||active!==2;
  $('frontOverlap').value=state.frontOverlap;
  $('frontValue').textContent=state.frontOverlap+' mm';
  $('bleedControls').hidden=!maxRearBleed||active!==3;
  $('rearBleed').value=state.bleed;
  $('bleedValue').textContent=state.bleed+' mm';
  $('sideControls').hidden=glass!=='side';
  $('frontWindow').checked=state.frontWindow;
  $('rearWindow').checked=state.rearWindow;
  $('glassPreviewScope').hidden=!(glass||regions[active].key==='glass-roof');
  $('glassPreviewScope').textContent='匹配的 App 缓存可在原玻璃上叠加图案。未覆盖处保留原玻璃。';
  $('tailgateControls').hidden=glass!=='rear';
  $('hideRearGlass').checked=state.hideRearGlass;
  $('projectionControls').hidden=!projection;
  if(projection){
    if($('projection').dataset.label!==projection.label){
      $('projectionLabel').textContent=projection.label;
      $('projection').dataset.label=projection.label;
      $('projection').replaceChildren(...Object.entries(projection.options).map(([mode,label])=>new Option(label,mode)));
    }
    $('projection').value=state.mode;
    $('projectionHint').hidden=!projection.options.screen;
    $('mirrorCloseup').hidden=!projection.closeup;
    if(projection.closeup)$('mirrorCloseup').textContent=projection.closeup;
  }
  $('regionColor').value=state.color||$('paint').value;
  $('regionFinish').value=state.finish;
  $('filename').textContent = layer?.name || '尚未选择图片';
  const scale=layer?.scale??100;
  if(rebuildLayers||scale<Number(scaleSlider.min)||scale>Number(scaleSlider.max))fitScaleSlider(scale);
  scaleSlider.value=scale;
  if(scaleNumber.valueAsNumber!==scale)scaleNumber.value=scale;
  scaleSlider.disabled=scaleNumber.disabled=!layer;
  for (const field of editFields) {
    const value = Math.round((layer || blankArtwork())[field]*10)/10;
    $(field).value = value;
    $(`${field}Val`).textContent = `${value}${field==='angle'?'°':''}`;
    $(field).disabled = !layer;
  }
  $('mapping').value = layer?.mapping || 'single';
  $('mapping').disabled = $('cover').disabled = $('clear').disabled = !layer;
  if (rebuildLayers) {
    $('layers').replaceChildren();
    store[active].layers.forEach(({name},index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.title = name;
      button.setAttribute('aria-pressed',String(store[active].active===index));
      button.onclick = () => {store[active].active = index; refreshArtwork();};
      $('layers').append(button);
    });
  }
  $('liftLayer').disabled = !layer || store[active].active === store[active].layers.length-1;
  $('lowerLayer').disabled = !layer || store[active].active === 0;
}
function redraw(id) {
  if(!surfaces)return;
  const region=surfaces.regions[id], state=store[id];
  if(isSL03)screenTools.prepareProjection(surfaces,id,state.mode,cameraSpec);
  model.updateRegion({region,id,state,uniforms,polished:$('polished').checked});
  if(isSL03&&id===2)uniforms.frontOverlap.value=state.frontOverlap/1000;
  if(id===3&&maxRearBleed){
    // Keep the fixed atlas layout unchanged. Only expand the artwork canvas.
    const margin=state.bleed/1000;
    // SL03 has a narrow painted seam below the hatch. Keep the image height close to the original.
    const down=isSL03?Math.min(margin,.012):margin;
    uniforms.rearBleed.value.set(margin,down);
    const box=region[state.mode];
    region.min=box.min.clone().sub(uniforms.rearBleed.value);
    region.max=box.max.clone();region.max.x+=margin;
    region.size=region.max.clone().sub(region.min);
    region.center=region.min.clone().lerp(region.max,.5);
  }
  renderArtwork(region,state.layers,textures[id],maxArtSize);
  scheduleSave();
}
function moveLayer(step) {
  const state = store[active];
  const next = state.active + step;
  if (next<0 || next>=state.layers.length) return;
  [state.layers[state.active],state.layers[next]] = [state.layers[next],state.layers[state.active]];
  state.active = next;
  redraw(active);
  refreshArtwork();
}
const overlay = artworkInteractions({signal,stage:viewer,canvas:renderer.domElement,camera,orbit,
  surfaceTools:model.surfaceTools,
  getSurfaces:()=>surfaces,getRegion:()=>active,getLayer,getState:id=>store[id],selectRegion,
  showFrame:id=>model.showFrame?.(id,motion,details)??true,
  canEdit:()=>mounted && ready && !driving && !loadingProject,
  onChange:id=>{redraw(id);refreshArtwork(false);}
});
refreshArtwork();

function decodeImage(dataURL) {
  if (typeof dataURL !== 'string' || !/^data:image\/(png|jpe?g|webp);base64,/i.test(dataURL)) throw Error('仅支持 PNG、JPG 和 WebP 图片');
  return new Promise((resolve,reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(Error('图片解码失败'));
    image.src = dataURL;
  });
}
function dataFromFile(file) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}
$('file').onchange = async event => {
  const files = [...event.target.files];
  event.target.value = '';
  if (!files.length || loadingProject) return;
  const id = active, generation = editGeneration;
  pendingArtwork++;
  refreshMobileGuard();
  try{
    const batch = await Promise.allSettled(files.map(async file => {
      if(file.size>200*1024*1024)throw Error('单图超过 200 MB');
      const dataURL = await dataFromFile(file);
      return {...blankArtwork(),name:file.name,dataURL,image:await decodeImage(dataURL)};
    }));
    if(generation!==editGeneration)return;
    const layers=[], failures=[];
    for(const [offset,item] of batch.entries()){
      const name=files[offset].name;
      const key=id+'\u0000'+name;
      if(item.status==='fulfilled'){
        layers.push(item.value);
        failedArtwork.delete(key);
      }else{
        const message=(regions[id].label??regions[id].key)+'：'+name+'（'+(item.reason?.message||'无法读取')+'）';
        failedArtwork.set(key,message);
        failures.push(message);
      }
    }
    if(layers.length){
      store[id].layers.push(...layers);
      store[id].active = store[id].layers.length-1;
      redraw(id);
      if(id===active)refreshArtwork();
    }
    if(failures.length)$('imageInfo').textContent='未加载：'+failures.join('；');
  }finally{
    pendingArtwork--;
    refreshMobileGuard();
  }
};
for (const field of editFields) $(field).oninput = event => {
  const layer = getLayer(active);
  if (!layer) return;
  layer[field] = Number(event.target.value);
  redraw(active);
  refreshArtwork(false);
};
function setArtworkScale(scale) {
  const layer=getLayer(active);
  if(!layer||!isArtworkScale(scale))return;
  layer.scale=scale;
  redraw(active);
  refreshArtwork(false);
}
scaleNumber.oninput=()=>{
  const scale=scaleNumber.valueAsNumber;
  if(!isArtworkScale(scale)){
    scaleNumber.setAttribute('aria-invalid','true');
    return;
  }
  scaleNumber.removeAttribute('aria-invalid');
  fitScaleSlider(scale);
  setArtworkScale(scale);
};
scaleNumber.onblur=()=>{
  scaleNumber.removeAttribute('aria-invalid');
  refreshArtwork(false);
};
scaleSlider.oninput=()=>setArtworkScale(scaleSlider.valueAsNumber);
scaleSlider.onchange=()=>{
  const scale=scaleSlider.valueAsNumber;
  if(scale===Number(scaleSlider.max)&&Number.isFinite(scale*2))scaleSlider.max=scale*2;
  if(scale===Number(scaleSlider.min)&&scale/2>0)scaleSlider.min=scale/2;
};
$('mapping').onchange = event => {
  const layer = getLayer(active);
  if (!layer) return;
  layer.mapping = event.target.value;
  redraw(active);
  refreshArtwork(false);
};
$('cover').onclick = () => {
  const layer = getLayer(active);
  if (!layer) return;
  Object.assign(layer,{mapping:'cover',scale:100,x:0,y:0});
  redraw(active);
  refreshArtwork();
};
$('clear').onclick = () => {
  const state = store[active];
  state.layers.splice(state.active,1);
  state.active = Math.max(0,Math.min(state.layers.length-1,state.active));
  redraw(active);
  refreshArtwork();
};
$('sample').onclick = async () => {
  if(loadingProject)return;
  const id=active,generation=editGeneration;
  const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=360;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#195ac2';ctx.fillRect(0,0,1200,360);
  ctx.fillStyle='#30d2c4';ctx.fillRect(0,0,1200,56);ctx.fillStyle='#fff';
  ctx.font='bold 110px sans-serif';ctx.fillText(modelEntry.label,115,238,390);ctx.fillRect(540,184,610,11);
  const dataURL=canvas.toDataURL();
  pendingArtwork++;
  refreshMobileGuard();
  try{
    const image=await decodeImage(dataURL);
    if(generation!==editGeneration)return;
    store[id].layers.push({...blankArtwork(),name:`${modelEntry.label} 示例图案`,image,dataURL});
    store[id].active=store[id].layers.length-1;redraw(id);refreshArtwork();
  }finally{pendingArtwork--;refreshMobileGuard();}
};
$('clearAll').onclick = () => {
  editGeneration++;
  failedArtwork.clear();refreshMobileGuard();
  store.forEach((state,id) => {state.layers=[];state.active=0;redraw(id);});
  refreshArtwork();
};
$('frontOverlap').oninput=event=>{
  store[2].frontOverlap=Number(event.target.value);
  uniforms.frontOverlap.value=store[2].frontOverlap/1000;
  $('frontValue').textContent=store[2].frontOverlap+' mm';
  scheduleSave();
};
$('rearBleed').oninput=event=>{
  store[3].bleed=Number(event.target.value);
  redraw(3);refreshArtwork(false);
};
$('frontWindow').onchange = event => {store[active].frontWindow=event.target.checked;redraw(active);};
$('rearWindow').onchange = event => {store[active].rearWindow=event.target.checked;redraw(active);};
$('hideRearGlass').onchange = event => {
  store[active].hideRearGlass=event.target.checked;
  redraw(active);
};
$('projection').onchange = event => {store[active].mode=event.target.value;redraw(active);refreshArtwork(false);};
$('mirrorCloseup').onclick = () => {
  if(!surfaces||!regions[active].projection?.closeup)return;
  const {target,offset}=model.closeup(surfaces.regions[active]);
  orbit.target.fromArray(target);
  camera.position.fromArray(offset).add(orbit.target);
  orbit.update();
};
$('regionColor').oninput = event => {store[active].color=event.target.value;redraw(active);};
$('resetRegionColor').onclick = () => {store[active].color=null;redraw(active);refreshArtwork();};
$('regionFinish').onchange = event => {store[active].finish=event.target.value;redraw(active);};
$('resetArtwork').onclick = () => {
  const layer=getLayer(active);
  if(!layer)return;
  Object.assign(layer,{x:0,y:0,angle:0,scale:100,mapping:'single'});
  redraw(active);refreshArtwork();
};
$('liftLayer').onclick = () => moveLayer(1);
$('lowerLayer').onclick = () => moveLayer(-1);

function applyPaint() {
  vehicle?.applyPaint?.({color:$('paint').value,finish:$('finish').value,polished:$('polished').checked});
}
$('paint').oninput = $('finish').onchange = () => {applyPaint();scheduleSave();};
$('polished').onchange = () => {applyPaint();store.forEach((_,id)=>redraw(id));};
function applyStudioSettings(){
  const quality={eco:.82,balanced:1.5,high:2}[$('quality').value];
  const pixelRatio=$('quality').value==='high'?Math.max(devicePixelRatio,1.5):devicePixelRatio;
  renderer.setPixelRatio(Math.min(pixelRatio,quality));
  renderer.setSize(viewer.clientWidth,viewer.clientHeight);
  renderer.toneMappingExposure=Number($('exposure').value);
  $('exposureValue').textContent=renderer.toneMappingExposure.toFixed(2);
  const diffuse=$('softLight').checked;
  if(city?.active)city.setSoftLight(diffuse);
  if(car){
    const seen=new Set();
    car.traverse(mesh=>{
      if(!mesh.isMesh)return;
      for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
        if(seen.has(material))continue;
        seen.add(material);
        material.userData.normalEnv??=material.envMapIntensity;
        const panel=material.userData.studioPanel;
        if(panel)panel.value=city?.active?0:1;
        if(Number.isFinite(material.userData.normalEnv)){
          const base=material.userData.normalEnv;
          const outside=panel ? .93 : Math.min(1.2,base*(modelEntry.id==='sl03'?.31:.56));
          material.envMapIntensity=(city?.active?outside:base)*(diffuse?.53:1);
        }
      }
    });
  }
  scheduleSave();
}
for(const id of ['quality','softLight','exposure'])$(id).oninput=applyStudioSettings;
$('studio').onchange = () => {
  const street=$('studio').value==='city';
  $('cityTimes').hidden=!street;
  for(const button of timeButtons)button.setAttribute('aria-pressed',String(button.dataset.time===cityTime));
  for(const obj of [floor,...indoorLights])obj.visible=!street;
  if(street){
    if(!city){
      // In these models the nose is -X. Rotate the whole street, including the sun.
      city=new CityScene(renderer,scene,camera,-Math.PI/2);
      // Vehicle-specific contact and door shadows sit at y=0.
      city.root.getObjectByName('city-asphalt').position.y=-.002;
      car.traverse(mesh=>{
        if(!mesh.isMesh)return;
        const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
        mesh.castShadow=materials.some(mat=>!mat.transparent);
        mesh.receiveShadow=true;
      });
    }
    city.activate(cityTime,$('softLight').checked);
  }else{
    city?.deactivate();
    const dark=$('studio').value==='dark';
    scene.background.set(dark?'#111923':'#cccccc');
    floor.material.color.set(dark?'#1c2838':'#cccccc');
  }
  applyStudioSettings();
};
const streetHeight=cameraSpec.home.target[1]+.24;
$('cityFront').onclick=()=>city.streetView(orbit,'front',streetHeight);
$('cityRear').onclick=()=>city.streetView(orbit,'rear',streetHeight);
$('cityWide').onclick=()=>city.streetView(orbit,'wide',streetHeight);
for(const button of timeButtons)button.onclick=()=>{
  cityTime=button.dataset.time;
  $('studio').onchange();
};
$('resetCamera').onclick = setShowroomView;
$('save').onclick = () => {
  if($('saveNoScene').checked){
    guardCamera?.(camera,orbit.target);
    let png;
    try{
      png=captureVehiclePng(renderer,scene,camera,car);
    }finally{
      // The transparent render is a one-frame export, not a scene setting.
      renderView();
    }
    download(png,`${modelEntry.label}-透明效果图.png`);
    return;
  }
  renderView();
  download(renderer.domElement.toDataURL('image/png'),`${modelEntry.label}-车衣效果图.png`);
};
function download(url, name) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}
function serializeDesign() {
  return {format:'deepal-wrap-studio',version:1,modelId:modelEntry.id,paint:$('paint').value,finish:$('finish').value,studio:$('studio').value,
    settings:{cityTime,quality:$('quality').value,exposure:Number($('exposure').value),softLight:$('softLight').checked,polished:$('polished').checked},
    regions:Object.fromEntries(store.map(({layers,active,frontWindow,rearWindow,hideRearGlass,mode,color,finish},id)=>[
      regions[id].key,{active,...(id===2&&isSL03?{frontOverlap:store[id].frontOverlap}:{}),...(id===3&&maxRearBleed?{bleed:store[id].bleed}:{}),frontWindow,rearWindow,hideRearGlass,mode,color,finish,
        layers:layers.map(({name,scale,angle,x,y,mapping,dataURL})=>({name,scale,angle,x,y,mapping,dataURL}))}
    ]))};
}
$('saveProject').onclick = () => {
  const data=serializeDesign();
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  download(url,`${modelEntry.label}-车衣设计.json`);
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
const qqNumber=$('qqNumber').textContent, copyQQ=$('copyQQ');
if(/Android|iPhone|iPad/i.test(navigator.userAgent)){
  $('addQQ').href='mqqapi://card/show_pslcard?src_type=internal&version=1&source=sharecard&card_type=person&uin='+qqNumber;
}
let copyReset;
copyQQ.onclick=async()=>{
  try{
    await navigator.clipboard.writeText(qqNumber);
    copyQQ.textContent='已复制';
  }catch{
    copyQQ.textContent='请手动复制';
  }
  clearTimeout(copyReset);
  copyReset=setTimeout(()=>{copyQQ.textContent='复制';},2200);
};
const mobileLink=$('mobileEntry'), mobileReport=$('localS7Status');
const mobileEditorParams=new URL(location.href).searchParams;
const handoffId=modelEntry.id==='sl03-app'?mobileEditorParams.get('fromSl03'):null;
const prepareInFrame=Boolean(handoffId&&window.parent!==window&&mobileEditorParams.get('prepareSl03')==='1');
const replyToWrapPage=error=>window.parent.postMessage({kind:'sl03-wrap-prepared',id:handoffId,error},location.origin);
let handoffRecord,prepareSL03;
const finishPreviewOnly=()=>isSL03&&($('polished').checked||store.some(r=>(r.finish==='inherit'?$('finish').value:r.finish)!=='gloss'));
const customPaint=()=>handoffRecord?.customPaint??($('paint').value.toLowerCase()!==model.bodyColor.toLowerCase());
const handoffModule=()=>import('./sl03-app-handoff.js');

let mobileBusy=false,mobilePreset,lastInputNotice='';
function mobileInputBlock(){
  if(loadingProject)return '正在读取设计文件，完成后才可替换。';
  if(pendingArtwork)return '正在读取图片，全部加载完成后才可替换。';
  if(failedArtwork.size)return '这些图片未加载：'+[...failedArtwork.values()].join('；')+'。请重新上传，或明确忽略后再替换。';
  return '';
}
function refreshMobileGuard(){
  const message=mobileInputBlock();
  mobileLink.setAttribute('aria-disabled',String(Boolean(message)||mobileBusy));
  $('skipFailedArtwork').hidden=!failedArtwork.size||pendingArtwork>0||loadingProject;
  if(message)mobileReport.textContent=message;
  else if(lastInputNotice&&mobileReport.textContent===lastInputNotice)mobileReport.textContent='图片已处理完成，可以替换 App 车衣。';
  lastInputNotice=message;
  return message;
}
$('skipFailedArtwork').onclick=()=>{
  if(!failedArtwork.size||pendingArtwork||loadingProject||mobileBusy)return;
  if(!confirm('以下图片将不参与替换：\n'+[...failedArtwork.values()].join('\n')+'\n确认忽略这些图片？'))return;
  failedArtwork.clear();
  refreshMobileGuard();
};
function beginMobileBuild(){
  const main=document.querySelector('main'), previous=main.inert;
  mobileBusy=true;main.inert=true;mobileLink.setAttribute('aria-busy','true');refreshMobileGuard();
  return ()=>{
    mobileBusy=false;main.inert=previous;mobileLink.removeAttribute('aria-busy');refreshMobileGuard();
  };
}
function expectedMobileCoverage(){
  return store.flatMap((r,id)=>{
    const artwork=r.layers.length>0,color=!!r.color;
    return artwork||color?[{id,label:regions[id].label??regions[id].key,artwork,color}]:[];
  });
}
document.getElementById("usbRecovery").href="./mobile-usb.html?model="+encodeURIComponent(modelEntry.id==='sl03'?'sl03-app':modelEntry.id);
const mobileSupported=['s7','l06','g318','s05','sl03-app','l07','s07'].includes(modelEntry.id);
if(mobileSupported){
  const deps=Promise.all([import('./mobile-local/render-atlas.js'),import('./mobile-storage.js'),
    fetch('./models/mobile-profiles.json').then(r=>{if(!r.ok)throw Error('车型配置加载失败');return r.json();})]);
  deps.catch(()=>{});
  if(modelEntry.id==='sl03-app'&&!prepareInFrame)mobileReport.textContent='可替换已适配的 2023 款 App 模型缓存；支持玻璃图案，支持左右镜壳图案和底色。';
  const showMobileStatus=message=>{
    mobileReport.textContent=message;
    if($('tab-files').getAttribute('aria-selected')!=='true')selectTab($('tab-files'));
    $('panel-files').scrollTop=0;
  };
  const offerUSB=async event=>{
    event?.preventDefault();
    if(mobileBusy)return;
    const blocked=refreshMobileGuard();
    if(blocked){showMobileStatus(blocked);return;}
    if(!ready&&!prepareInFrame)return;
    const endBuild=beginMobileBuild();
    try{
      if(handoffId&&!handoffRecord)throw Error('接力已失效，请回展厅版 SL03 重新带入。');
      const hasFilm=r=>r.layers.length||r.color;
      const glassFilm=regions.some(({glass,key},i)=>hasFilm(store[i])&&(
        key==='glass-roof'||key==='roof'||glass==='rear-only'||
        (glass==='side'&&(store[i].frontWindow||store[i].rearWindow))||
        (glass==='rear'&&!store[i].hideRearGlass)));
      const previewFinish=finishPreviewOnly();
      if(!store.some(hasFilm)&&!customPaint())throw Error(previewFinish?
        'SL03 的质感设置只用于网页预览；如需替换，请先添加图案或底色。':'请先添加图案或分区底色。仅恢复原版可使用下方链接。');
      showMobileStatus('正在处理当前设计，请保持网页打开。');
      await new Promise(resolve=>setTimeout(resolve,0));
      const [{renderMobileAtlas},{saveMobile},profiles]=await deps;
      const id=modelEntry.id,profile=profiles[id];
      if(id==='l07'&&glassFilm&&!profile?.glassStructureSha256)throw Error('这版 L07 玻璃适配暂不可用，请先关闭玻璃图案后再替换。');
      const lateBlock=mobileInputBlock();
      if(lateBlock)throw Error(lateBlock);
      const expectedCoverage=expectedMobileCoverage();
      if(!profile?.localLayout)throw Error('此车型没有手机替换适配。');
      const {atlas,coverage,fallback,layout,projection}=renderMobileAtlas({THREE,renderer,surfaces,store,uniforms},
        {modelId:id,profile,paintHex:document.getElementById('paint').value,fixedOpaque:true,captureProjection:true,glassFilm,expectedCoverage});
      let topView=null;
      if(topSupported(id)){
        // Temporarily close the preview vehicle; never touch the user's design or camera.
        const ids=hatch?[...allDoors,hatch.id]:allDoors;
        const opened=ids.filter(i=>motion?.isOpen(i)),folded=details?.folded;
        const windowValues=[...windowControls].map(([i,{slider}])=>[i,Number(slider.value)]);
        try{
          motion?.set(ids,false);motion?.update(1);
          details?.fold?.(false);details?.windows?.(windowValues.map(([i])=>i),0);details?.update(1);
          topView=await captureTopView({renderer,scene,car,cameraSpec,orbit});
        }catch(error){console.warn('Vehicle top view:',error);}
        finally{
          motion?.set(opened,true);motion?.update(1);
          details?.fold?.(folded??false);
          for(const [i,value] of windowValues)details?.windows?.([i],value/100);
          details?.update(1);renderView();
        }
      }
      await saveMobile('local-usb:'+id+(prepareInFrame?':'+handoffId:''),{modelId:id,finishPreviewOnly:previewFinish,customPaint:customPaint(),atlas,coverage,fallback,layout,projection,glassFilm,coverageVersion:COVERAGE_VERSION,expectedCoverage,topView});
      if(prepareInFrame){replyToWrapPage();return;}
      const query=new URLSearchParams({model:id,offline:id});
      if(Number.isInteger(mobilePreset?.brightness)){
        query.set('film',mobilePreset.brightness);
        query.set('paint',mobilePreset.paintBrightness??mobilePreset.brightness);
      }
      location.href='./mobile-usb.html?'+query;
    }catch(error){
      if(prepareInFrame)replyToWrapPage(error.message);
      else showMobileStatus(error.message);
    }
    finally{endBuild();}
  };
  if(prepareInFrame)prepareSL03=offerUSB;
  mobileLink.addEventListener('click',event=>{
    if(!mobileInputBlock()&&(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey))return;
    offerUSB(event);
  });
}else if(modelEntry.id==='sl03'){
  mobileLink.textContent='替换 App 车衣';
  mobileLink.href='#sl03-replace';
  mobileReport.textContent='可用 2022 款设计；手机替换按已适配的 2023 款 App 模型分区打包。';
  mobileLink.addEventListener('click',async event=>{
    event.preventDefault();
    if(!ready||mobileBusy||refreshMobileGuard())return;
    const endBuild=beginMobileBuild();
    try{
      const [{createAppDesign,HANDOFF_KEY},{saveMobile}]=await Promise.all([handoffModule(),import('./mobile-storage.js')]);
      const lateBlock=mobileInputBlock();
      if(lateBlock)throw Error(lateBlock);
      const {design,notes}=createAppDesign(serializeDesign(),customPaint());
      if(notes.length&&!window.confirm(`替换 App 车衣时不会带入：${notes.join('、')}。原设计不变，继续？`))return;
      if(!await saveToDevice())throw Error('未能保存展厅版设计，请先导出设计文件。');
      const id=crypto.randomUUID();
      await saveMobile(HANDOFF_KEY,{id,createdAt:Date.now(),design,customPaint:customPaint()});
      const params=new URLSearchParams({model:'sl03-app',fromSl03:id});
      location.href='./mobile-usb.html?'+params;
    }catch(error){
      mobileReport.textContent=error.message;
      if($('tab-files').getAttribute('aria-selected')!=='true')selectTab($('tab-files'));
    }finally{endBuild();}
  });
}else{
  mobileReport.textContent='此车型尚未接入手机替换。';
}
$('openProjectButton').onclick = () => $('openProject').click();
function limit(value, min, max, fallback) {
  return Number.isFinite(value) ? THREE.MathUtils.clamp(value,min,max) : fallback;
}
async function readArtwork(item) {
  return {name:String(item.name||''),scale:isArtworkScale(item.scale)?item.scale:100,angle:limit(item.angle,-180,180,0),
    x:limit(item.x,-150,150,0),y:limit(item.y,-150,150,0),mapping:artworkModes.includes(item.mapping)?item.mapping:'single',
    dataURL:item.dataURL,image:await decodeImage(item.dataURL)};
}
async function restoreDesign(data) {
  data=compatibleYearDesign(data,modelEntry)??data;
  let sections;
  if(data?.format==='deepal-wrap-studio'&&data.version===1){
    if(data.modelId!==modelEntry.id){
      const other=modelFor(data.modelId);
      throw Error(other?`请先切换到 ${other.name} 再打开此设计文件`:'此设计文件对应的车型尚未接入');
    }
    sections=model.restoreSections?model.restoreSections(data.regions):data.regions;
  }else{
    const owner=models.find(entry=>entry.legacyFormat&&entry.legacyFormat===data?.format);
    if(owner&&owner.id!==modelEntry.id)throw Error(`请先切换到 ${owner.name} 再打开此设计文件`);
    sections=owner?model.migrateDesign?.(data):null;
  }
  if(!sections||typeof sections!=='object'||Array.isArray(sections))throw Error('格式不正确');
  const generation = ++editGeneration;
  syncing=true;
  try {
    const restored = await Promise.all(regions.map(async ({key,projection,defaultMode,glass},id) => {
      if(!Object.prototype.hasOwnProperty.call(sections,key))return newRegion(id);
      const section=sections[key];
      if(!Array.isArray(section?.layers))throw Error('图层格式不正确');
      const layers=await Promise.all(section.layers.map(readArtwork));
      const mode=projection&&Object.prototype.hasOwnProperty.call(projection.options,section.mode)?section.mode:defaultMode;
      return {...newRegion(id),layers,mode,frontOverlap:limit(section.frontOverlap,-200,200,0),bleed:limit(section.bleed,0,maxRearBleed,0),frontWindow:!!section.frontWindow,rearWindow:!!section.rearWindow,color:/^#[0-9a-f]{6}$/i.test(section.color)?section.color:null,
        hideRearGlass:glass==='rear'&&(typeof section.hideRearGlass==='boolean'?section.hideRearGlass:newRegion(id).hideRearGlass),
        finish:model.finishes.includes(section.finish)?section.finish:'inherit',
        active:Math.trunc(limit(section.active,0,Math.max(0,layers.length-1),0))};
    }));
    if (generation !== editGeneration) return;
    store.forEach((_,id)=>{store[id]=restored[id]||newRegion(id);});
    if (/^#[0-9a-f]{6}$/i.test(data.paint)) $('paint').value=data.paint;
    if (model.finishes.includes(data.finish)) $('finish').value=data.finish;
    cityTime=cityTimes.includes(data.settings?.cityTime)?data.settings.cityTime:'day';
    if (['dark','light','city'].includes(data.studio)) $('studio').value=data.studio;
    if(data.settings){
      if(['eco','balanced','high'].includes(data.settings.quality))$('quality').value=data.settings.quality;
      $('exposure').value=limit(data.settings.exposure,.6,1.5,1.04);
      $('softLight').checked=!!data.settings.softLight;
      $('polished').checked=!!data.settings.polished;
    }
    store.forEach((_,id)=>redraw(id));
    artworkReady=true;
    applyPaint();
    $('studio').onchange();
    refreshArtwork();
  }finally{syncing=false;}
}
$('openProject').onchange=async event=>{
  const file=event.target.files[0];event.target.value='';
  if(!file||loadingProject)return;
  loadingProject=true;refreshMobileGuard();
  $('sample').disabled=true;
  let restored=false;
  try{await restoreDesign(JSON.parse(await file.text()));failedArtwork.clear();restored=true;}
  catch(error){alert(`无法打开设计文件：${error.message}`);}
  finally{loadingProject=false;$('sample').disabled=false;refreshMobileGuard();}
  if(restored)scheduleSave();
};
function scheduleSave(){
  if(!ready||syncing||loadingProject)return;
  clearTimeout(saveTimer);
  saveTimer=setTimeout(saveToDevice,500);
}
function saveToDevice(){
  clearTimeout(saveTimer);
  const revision=++saveRevision;
  const data=serializeDesign();
  $('cacheStatus').textContent='正在保存到此浏览器…';
  saveQueue=saveQueue.then(async()=>{
    if(!handoffId)return saveLocalDesign(modelEntry.id,data);
    if(!handoffRecord)throw Error('接力已失效。');
    const [{HANDOFF_KEY,validHandoff},{readMobile,saveMobile}]=await Promise.all([handoffModule(),import('./mobile-storage.js')]);
    if(!validHandoff(await readMobile(HANDOFF_KEY),handoffId))throw Error('接力已失效。');
    return saveMobile(HANDOFF_KEY,{...handoffRecord,design:data});
  }).then(()=>{
    if(revision===saveRevision)$('cacheStatus').textContent='整车设计已保存到此浏览器';
    return true;
  }).catch(()=>{
    if(revision===saveRevision)$('cacheStatus').textContent='本机保存失败，请导出设计文件。';
    return false;
  });
  return saveQueue;
}
function disposeStudio(){
  lifetime.abort();
  orbit.dispose();
  city?.environment?.dispose();
  city?.pavement.dispose();
  city?.render.dispose();
  const resources=new Set();
  for(const {texture,previewTexture} of textures){
    resources.add(texture);
    resources.add(previewTexture);
  }
  for(const root of [scene,city?.root])root?.traverse(node=>{
    resources.add(node.geometry);
    resources.add(node.shadow);
    if(node.isInstancedMesh)resources.add(node);
    for(const material of [node.material].flat()){
      if(!material||resources.has(material))continue;
      resources.add(material);
      for(const value of Object.values(material)){
        if(value?.isTexture&&!value.userData.sharedShowroom)resources.add(value);
      }
    }
  });
  for(const resource of resources)resource?.dispose?.();
}

function parkStudio(){
  mounted=false;
  renderer.setAnimationLoop(null);
  observer.disconnect();
  orbit.enabled=false;
  const street=city?.active;
  if(street)city.deactivate();
  const nodes=[...document.body.children].filter(node=>node.tagName!=='SCRIPT');
  renderer.domElement.remove();
  document.body.replaceChildren();
  return {
    dispose:disposeStudio,
    resume(){
      document.body.replaceChildren(...nodes);
      viewer.prepend(renderer.domElement);
      mounted=true;
      orbit.enabled=true;
      resetModelSelectors();
      $('modelStatus').textContent='';
      if(street)city.activate(cityTime,$('softLight').checked);
      applyStudioSettings();
      resizeView();
      observer.observe(viewer);
      clock.start();
      drawFrame();
      renderer.setAnimationLoop(drawFrame);
      document.querySelector('main').inert=false;
      document.querySelector('header').inert=false;
    }
  };
}

async function selectModel(requested){
  if(!requested||requested.id===modelEntry.id)return;
  if(!ready||loadingProject||pendingArtwork||mobileBusy){
    resetModelSelectors();
    $('modelStatus').textContent='请等当前文件处理完成后再切换车型、年款或车身版本。';
    return;
  }
  const main=document.querySelector('main');
  $('modelStatus').textContent='正在保存当前车型的设计…';
  main.inert=true;
  document.querySelector('header').inert=true;
  if(!handoffId&&!parked.has(requested.id)){
    // Start the selected GLB and its module graph while IndexedDB commits the design.
    requested.load().catch(()=>{});
    const preload=document.createElement('link');
    Object.assign(preload,{rel:'preload',as:'fetch',crossOrigin:'anonymous',
      href:new URL(`./assets/${requested.id}.glb`,import.meta.url).href});
    preload.onload=preload.onerror=()=>preload.remove();
    document.head.append(preload);
  }
  if(await saveToDevice()){
    const url=new URL(location.href);
    setModelQuery(url.searchParams,requested);
    for(const key of ['fromSl03','prepareSl03','preset'])url.searchParams.delete(key);
    if(url.searchParams.has('scene')){
      if(city?.active)url.searchParams.set('time',cityTime);
      else for(const key of ['scene','time','view'])url.searchParams.delete(key);
    }
    if(handoffId){location.assign(url);return;}
    const cached=parked.get(requested.id);
    parked.delete(requested.id);
    parked.set(modelEntry.id,parkStudio());
    while(parked.size>capacity){
      const oldest=parked.keys().next().value;
      parked.get(oldest).dispose();
      parked.delete(oldest);
    }
    history.pushState(null,'',url);
    activeQuery=location.search;
    try{
      if(cached)cached.resume();
      else{
        document.body.replaceChildren(...template.cloneNode(true).children);
        await openStudio();
      }
    }catch(error){
      console.error(error);
      location.reload();
    }
  }else{
    resetModelSelectors();
    $('modelStatus').textContent='当前设计未能保存，请导出设计文件后再切换。';
    main.inert=false;
    document.querySelector('header').inert=false;
  }
}
modelSelector.onchange=e=>selectModel(modelFor(e.target.value));
variantSelector.onchange=e=>selectModel(variants.find(entry=>entry.id===e.target.value));
yearSelector.onchange=e=>selectModel(years.find(entry=>String(entry.year)===e.target.value));
window.addEventListener('pageshow',event=>{
  if(!mounted||!event.persisted||!ready)return;
  resetModelSelectors();
  $('modelStatus').textContent='';
  document.querySelector('main').inert=false;
  document.querySelector('header').inert=false;
},{signal});
$('saveLocal').onclick=saveToDevice;
$('resetPositions').onclick=()=>{
  for(const [id,state] of store.entries()){
    for(const layer of state.layers)Object.assign(layer,{x:0,y:0,angle:0,scale:100,mapping:'single'});
    redraw(id);
  }
  refreshArtwork();
};


const doorControls=doors.map(({id,label})=>{
  const button=document.createElement('button');
  button.type='button';
  button.dataset.door=id;
  $('mirrorFold').before(button);
  return {button,ids:[id],label};
});
if(hatch)doorControls.unshift({button:$('tail'),ids:[hatch.id],label:hatch.label});
if(allDoors.length)doorControls.unshift({button:$('doors'),ids:allDoors,label:modelControls.doorGroupLabel??'所有车门'});
$('tail').hidden=!hatch;
$('doors').hidden=!allDoors.length;
$('mirrorFold').hidden=!foldMirrors;
$('wheelSpin').hidden=!spinWheels;
$('drive').hidden=$('driveControls').hidden=!drive;
$('lightControls').hidden=!lights;
$('vehicleWindows').hidden=!windows.length;
const openModelParts=ids=>!!motion&&ids.every(id=>motion.isOpen(id));
function syncVehicleUI(){
  for(const {button,ids,label} of doorControls){
    const open=openModelParts(ids);
    button.textContent=`${open?'关闭':'打开'}${label}`;
    button.setAttribute('aria-pressed',String(open));
    button.disabled=!ready||driving;
  }
}
for(const {button,ids} of doorControls)button.onclick=()=>{
  motion?.set(ids,!openModelParts(ids));
  syncVehicleUI();
};
function updateLights(){
  const low=$('lowBeam').checked;
  vehicle?.setLights?.($('lights').checked,low);
  effects?.beams(low);
}
$('lights').onchange=$('lowBeam').onchange=updateLights;
$('mirrorFold').onclick=()=>{
  if(!details?.fold)return;
  details.fold(!details.folded);
  $('mirrorFold').textContent=details.folded?'展开后视镜':'折叠后视镜';
};
const windowControls=new Map(windows.map(({id,label})=>{
  const field=document.createElement('label');
  const slider=document.createElement('input'),output=document.createElement('output');
  slider.type='range';
  slider.id=`window${id}`;
  slider.dataset.window=id;
  slider.min=0;slider.max=100;slider.value=0;
  output.value='0%';
  output.dataset.windowValue=id;
  field.htmlFor=slider.id;
  field.append(label,output,slider);
  $('windowControls').append(field);
  slider.oninput=()=>setWindow(id,Number(slider.value));
  return [id,{slider,output}];
}));
function setWindow(index,amount){
  details?.windows?.([index],amount/100);
  const {slider,output}=windowControls.get(index);
  slider.value=amount;
  output.value=`${amount}%`;
}
$('windowsUp').onclick=()=>windowControls.forEach((_,index)=>setWindow(index,0));
$('windowsDown').onclick=()=>windowControls.forEach((_,index)=>setWindow(index,100));
$('wheelSpin').onclick=()=>{
  demoSpinning=!demoSpinning;
  if(!demoSpinning&&!driving)wheels.forEach(wheel=>wheel.rotation.y=0);
  $('wheelSpin').textContent=demoSpinning?'停止轮圈演示':'轮圈转动演示';
};
$('driveSpeed').oninput=()=>{$('driveSpeedValue').textContent=`${$('driveSpeed').value} km/h`;};
$('drive').onclick = () => {
  if (!ready||!drive) return;
  driving = !driving;
  if (driving) {
    motion?.set(hatch?[...allDoors,hatch.id]:allDoors,false);
    details?.fold?.(false);
    $('mirrorFold').textContent='折叠后视镜';
  } else if(!demoSpinning) wheels.forEach(wheel=>wheel.rotation.y=0);
  orbit.mouseButtons.LEFT = driving ? THREE.MOUSE.ROTATE : null;
  $('drive').textContent = driving?'停止行驶预览':'开始行驶预览';
  syncVehicleUI();
};
for(const button of document.querySelectorAll('[data-view]')){
  const position=cameraSpec.views[button.dataset.view];
  button.hidden=!position;
  if(!position)continue;
  button.onclick=()=>{
    const zoom=Math.max(1,cameraSpec.fitRatio/camera.aspect);
    orbit.target.fromArray(cameraSpec.viewTarget);
    camera.position.fromArray(position).sub(orbit.target).multiplyScalar(zoom)
      .clampLength(orbit.minDistance,orbit.maxDistance).add(orbit.target);
    orbit.update();
  };
}
syncVehicleUI();

const loading = $('loading');
const downloadProgress = {model:0,showroom:0,modelBytes:0,modelReceived:false};
let artworkReady=false;
function updateLoadProgress(value, message) {
  const progress = $('loading-progress');
  progress.value = Math.max(progress.value,Math.floor(value));
  const caption = `${progress.value}%`;
  $('loading-percent').textContent=caption;
  loading.style.setProperty('--loaded',caption);
  $('loading-status').textContent=message;
}
function updateDownloads() {
  const {model,showroom,modelBytes,modelReceived} = downloadProgress;
  let message = '正在下载车型与展厅材质…';
  if(modelReceived)message=showroom===1?'正在读取车辆与材质…':'正在加载展厅材质与光照…';
  else if(modelBytes)message=`正在下载车型 · ${(modelBytes/1048576).toFixed(1)} MB`;
  updateLoadProgress(68*model+19*showroom,message);
}
updateDownloads();

model.load({
  renderer,scene,uniforms,paintColor:$('paint').value,
  onModelProgress(event){
    if(event){
      downloadProgress.modelBytes=event.loaded;
      if(event.lengthComputable&&event.total>0)downloadProgress.model=Math.min(1,event.loaded/event.total);
    }else{
      downloadProgress.model=1;
    }
    downloadProgress.modelReceived=downloadProgress.model===1;
    updateDownloads();
  },
  onShowroomProgress(loaded,total){
    downloadProgress.showroom=loaded/total;
    updateDownloads();
  },
  onAssemble(){
    updateLoadProgress(89,'正在组装车辆与车衣表面…');

  }
}).then(async result=>{
  vehicle=result;
  ({car,surfaces,motion,details,wheels=[]}=vehicle);
  guardCamera=createCameraGuard(car);
  applyPaint();
  applyStudioSettings();
  updateLights();
  setShowroomView();
  updateLoadProgress(95,'正在恢复设计并绘制首帧…');
  try{
    if(handoffId){
      const [{HANDOFF_KEY,validHandoff},{readMobile}]=await Promise.all([handoffModule(),import('./mobile-storage.js')]);
      const record=await readMobile(HANDOFF_KEY);
      if(!validHandoff(record,handoffId))throw Error('展厅设计接力已失效。');
      await restoreDesign(record.design);
      handoffRecord=record;
      const status=$('modelStatus');
      status.textContent='这是手机模型预览副本。图层、缩放、位置、角度已带入；不同网格的边缘可能不同，确认后再替换 App 车衣。 ';
      const link=document.createElement('a');
      link.href='./?model=sl03';link.textContent='返回展厅版 SL03';
      status.append(link);
    }else{
      let cached=await loadLocalDesign(modelEntry.id), otherYear;
      if(!cached)for(const entry of years){
        if(entry.id===modelEntry.id)continue;
        cached=compatibleYearDesign(await loadLocalDesign(entry.id),modelEntry);
        if(cached){otherYear=entry.year;break;}
      }
      if(cached && editGeneration===0)await restoreDesign(cached);
      if(cached)$('cacheStatus').textContent=otherYear?'已带入 '+otherYear+' 款设计，两款可分别保存':'已读取此浏览器保存的设计';
    }
    if(!handoffId&&mobileEditorParams.has('preset')){
      const {readMobile}=await import('./mobile-storage.js');
      const choices=await readMobile('vehicles')??[];
      const preset=choices.find(record=>record.id===mobileEditorParams.get('preset')&&record.modelId===modelEntry.id);
      const legacy=mobileEditorParams.get('preset')==='legacy-draft'&&await readMobile('draft:'+modelEntry.id);
      if(preset||legacy){
        await restoreDesign(preset?.design??legacy);
        mobilePreset=preset;
        $('cacheStatus').textContent=preset?'已打开车辆配置：'+preset.name:'已打开以前带入的设计';
      }
    }
  }catch{
    $('cacheStatus').textContent=handoffId?'未能带入副本，请回展厅版重新带入。':'未能读取本机设计。';
    if(handoffId)$('modelStatus').textContent='展厅设计接力已失效，请返回展厅版重新带入。';
  }
  if(!artworkReady)store.forEach((_,id)=>redraw(id));
  if(mobileEditorParams.get('scene')==='city'){
    $('studio').value='city';
    const time=mobileEditorParams.get('time');
    cityTime=cityTimes.includes(time)?time:'day';
    $('studio').onchange();
    selectTab($('tab-studio'));
    city.streetView(orbit,mobileEditorParams.get('view'),streetHeight);
  }
  if(city?.active)await city.ready;
  if(prepareInFrame){await prepareSL03();return;}
  renderView();
  ready = true;
  syncVehicleUI();
  renderer.setAnimationLoop(drawFrame);
  updateLoadProgress(100,'车辆已就绪');

  loading.remove();
  document.querySelector('header').inert=false;
  const main=document.querySelector('main');
  main.inert=false;
  main.removeAttribute('aria-busy');
}).catch(error => {
  if(prepareInFrame){replyToWrapPage(error.message);return;}
  loading.classList.add('load-failed');
  $('loading-title').textContent='车辆加载失败';
  $('loading-status').textContent='请检查网络后重新加载。';
  $('loading-retry').hidden=false;
  console.error(error);
});
const clock = new THREE.Clock();
function drawFrame() {
  const elapsed = clock.getDelta();
  const delta = Math.min(elapsed,.05);
  motion?.update(Math.min(elapsed,.25));
  details?.update(Math.min(elapsed,.25));
  const speed=Number($('driveSpeed').value);
  effects?.drive(driving,speed,delta);
  if (driving||demoSpinning) wheels.forEach(wheel=>wheel.rotation.y+=(driving?Math.min(3.5,.55+speed*.038):2)*delta);
  orbit.update();
  renderView();
  overlay.update();
}
}
