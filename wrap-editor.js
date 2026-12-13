import * as THREE from 'three';
import {createArtworkTransform} from './artwork-transform.js';

export const blankArtwork = () => ({image:null, name:'', scale:100, angle:0, x:0, y:0, mapping:'single'});
export const artworkModes = ['single','cover','repeat','mirror'];
export const isArtworkScale = value => Number.isFinite(value) && value > 0;
const {clamp, degToRad, radToDeg, euclideanModulo} = THREE.MathUtils;

export function makeArtworkTexture(premultipliedPreview=false) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  if(!premultipliedPreview)return {canvas,texture};
  const previewTexture=new THREE.DataTexture(new Uint8Array(4),1,1);
  previewTexture.colorSpace=THREE.LinearSRGBColorSpace;
  previewTexture.magFilter=THREE.LinearFilter;
  previewTexture.minFilter=THREE.LinearMipmapLinearFilter;
  previewTexture.generateMipmaps=true;
  return {canvas,texture,previewTexture,previewCanvas:document.createElement('canvas')};
}

export function artworkSize(region, layer) {
  const aspect = layer.image.naturalWidth / layer.image.naturalHeight;
  let width = 0.78 * Math.min(region.size.x, region.size.y * aspect);
  if (layer.mapping === 'cover') {
    const cos = Math.abs(Math.cos(degToRad(layer.angle)));
    const sin = Math.abs(Math.sin(degToRad(layer.angle)));
    width = Math.max(region.size.x * cos + region.size.y * sin,
      (region.size.x * sin + region.size.y * cos) * aspect);
  }
  width *= layer.scale / 100;
  return new THREE.Vector2(width, width / aspect);
}

function artworkCenter(region, layer) {
  return region.center.clone().add(new THREE.Vector2(layer.x, layer.y).multiply(region.size).divideScalar(100));
}

function patternTile(layer) {
  if (layer.mapping !== 'mirror') return layer.image;
  if (layer.mirroredTile) return layer.mirroredTile;
  const tile = document.createElement('canvas');
  const image = layer.image;
  const ratio = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
  const w = Math.max(1, Math.round(image.naturalWidth * ratio));
  const h = Math.max(1, Math.round(image.naturalHeight * ratio));
  tile.width = 2 * w;
  tile.height = 2 * h;
  const context = tile.getContext('2d');
  for (const x of [0,1]) for (const y of [0,1]) {
    context.setTransform(x ? -1 : 1, 0, 0, y ? -1 : 1, 2*w*x, 2*h*y);
    context.drawImage(image, 0, 0, w, h);
  }
  layer.mirroredTile = tile;
  return tile;
}

const linearByte=Float32Array.from({length:256},(_,n)=>{
  const x=n/255;
  return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
});
function updatePreviewTexture(canvas,previewCanvas,texture,width,height){
  if(previewCanvas.width!==width||previewCanvas.height!==height){
    previewCanvas.width=width;previewCanvas.height=height;
  }
  const ctx=previewCanvas.getContext('2d',{willReadFrequently:true});
  ctx.clearRect(0,0,width,height);
  ctx.drawImage(canvas,0,0);
  const straight=ctx.getImageData(0,0,width,height).data;
  let {data,width:oldWidth,height:oldHeight}=texture.image;
  if(oldWidth!==width||oldHeight!==height){
    texture.dispose();
    data=new Uint8Array(straight.length);
    texture.image={data,width,height};
  }
  // DataTextures use a bottom-up origin. Premultiply linear RGB before
  // filtering so transparent canvas texels cannot darken opaque artwork.
  for(let y=0;y<height;y++){
    const start=y*width*4;
    let to=(height-y-1)*width*4;
    for(let i=start;i<start+width*4;i+=4,to+=4){
      const a=straight[i+3];
      data[to]=Math.round(linearByte[straight[i]]*a);
      data[to+1]=Math.round(linearByte[straight[i+1]]*a);
      data[to+2]=Math.round(linearByte[straight[i+2]]*a);
      data[to+3]=a;
    }
  }
  texture.needsUpdate=true;
}

export function renderArtwork(region, layers, {canvas,texture,previewTexture,previewCanvas}, maxSize) {
  const longest = Math.max(region.size.x, region.size.y);
  const pixels = layers.some(layer => layer.image) ? maxSize : 1;
  const width = Math.max(1,Math.round(pixels * region.size.x / longest));
  const height = Math.max(1,Math.round(pixels * region.size.y / longest));
  if (canvas.width !== width || canvas.height !== height) {
    // Three allocates immutable GPU texture storage on the first upload.
    texture.dispose();
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  ctx.resetTransform();
  ctx.clearRect(0,0,width,height);
  ctx.imageSmoothingQuality = 'high';
  for (const layer of layers) {
    if (!layer.image) continue;
    const center = artworkCenter(region,layer);
    const size = artworkSize(region,layer);
    if(!isArtworkScale(size.x)||!isArtworkScale(size.y))continue;
    ctx.setTransform(width / region.size.x, 0, 0, -height / region.size.y, 0, height);
    ctx.translate(center.x-region.min.x,center.y-region.min.y);
    ctx.rotate(degToRad(layer.angle));
    ctx.scale(1,-1);
    if (layer.mapping === 'repeat' || layer.mapping === 'mirror') {
      const tile = patternTile(layer);
      const pattern = ctx.createPattern(tile,'repeat');
      const factor = layer.mapping === 'mirror' ? 2 : 1;
      pattern.setTransform(new DOMMatrix().translate(-size.x/2,-size.y/2)
        .scale(size.x*factor/tile.width,size.y*factor/tile.height));
      ctx.fillStyle = pattern;
      const radius = longest * 5;
      ctx.fillRect(-radius,-radius,2*radius,2*radius);
    } else {
      ctx.drawImage(layer.image,-size.x/2,-size.y/2,size.x,size.y);
    }
  }
  ctx.resetTransform();
  texture.needsUpdate = true;
  if(previewTexture)updatePreviewTexture(canvas,previewCanvas,previewTexture,width,height);
}

const limitOffset = value => clamp(Math.round(value*10)/10,-150,150);

export function artworkInteractions({signal, stage, canvas, camera, orbit, surfaceTools, getSurfaces, getRegion, getLayer, getState, selectRegion, onChange, canEdit, showFrame}) {
  const {projectPoint,regionPoint}=surfaceTools;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let drag;
  function setRay(event) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height);
    raycaster.setFromCamera(ndc,camera);
  }
  function surfaceHit() {
    const surfaces=getSurfaces();
    const hit=raycaster.intersectObjects(surfaces.targets,false).find(candidate=>
      candidate.object.visible && !candidate.object.material.clippingPlanes?.some(plane=>plane.distanceToPoint(candidate.point)<0));
    const selected=drag?.id??getRegion();
    const selectedRegion=getRegion();
    const wrapped=surfaceTools.hit(hit,{getState,surfaces,selectedRegion,selectedLayer:getLayer(selectedRegion),
      preferredRegion:getLayer(selected)?.image?selected:undefined});
    if(wrapped && surfaces.regions[wrapped.id]?.projectionPlane)wrapped.uv=projectPoint(surfaces.regions[wrapped.id],wrapped.rest);
    if(selected===3 && getState(3).bleed>0 && getLayer(3)?.image && wrapped?.id<2 &&
       !wrapped.glass && wrapped.rest.x>2.09){
      const rear=surfaces.regions[3],uv=surfaceTools.projectPoint(rear,wrapped.rest);
      if(uv.x>=rear.min.x && uv.x<=rear.max.x && uv.y>=rear.min.y && uv.y<=rear.max.y)
        return {...wrapped,id:3,uv};
    }
    return wrapped;
  }
  function readFrame() {
    if (!canEdit()) return null;
    const id = getRegion();
    const layer = getLayer(id);
    if (!showFrame(id)) return null;
    if (!layer?.image) return null;
    const region = getSurfaces().regions[id];
    const center = artworkCenter(region,layer);
    const size = artworkSize(region,layer);
    if(!isArtworkScale(size.x)||!isArtworkScale(size.y))return null;
    const corners = [[-1,1],[1,1],[1,-1],[-1,-1]].map(([x,y]) =>
      new THREE.Vector2(x*size.x/2,y*size.y/2).rotateAround(new THREE.Vector2(),degToRad(layer.angle)).add(center));
    const normal = region.axis.clone();
    if (normal.dot(camera.position.clone().sub(regionPoint(region,center))) <= 0.05) return null;
    return {id, region, layer, center, corners, normal};
  }
  function planePoint(event, gesture) {
    setRay(event);
    const world = raycaster.ray.intersectPlane(gesture.plane,new THREE.Vector3());
    return world ? projectPoint(gesture.region,world) : null;
  }
  function updateOffsets(gesture,delta) {
    const {layer, region} = gesture;
    layer.x = limitOffset(gesture.x+delta.x/region.size.x*100);
    layer.y = limitOffset(gesture.y+delta.y/region.size.y*100);
  }
  function finish() {
    drag = null;
    orbit.enabled = true;
    stage.classList.remove('dragging');
  }
  const overlay = createArtworkTransform(stage,{signal,
    getFrame() {
      const frame = readFrame();
      if (!frame) return null;
      const corners=frame.corners.map(point => {
        const p = regionPoint(frame.region,point).project(camera);
        return {x:(p.x+1)*stage.clientWidth/2,y:(1-p.y)*stage.clientHeight/2};
      });
      return corners.every(({x,y})=>Number.isFinite(x)&&Number.isFinite(y))?{corners}:null;
    },
    begin(event, kind, corner) {
      const frame = readFrame();
      if (!frame) return null;
      const {layer, region, center, normal} = frame;
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal,regionPoint(region,center));
      const gesture = {...frame, kind, corner, plane, x:layer.x, y:layer.y, scale:layer.scale, angle:layer.angle};
      gesture.start = planePoint(event,gesture);
      if (!gesture.start) return null;
      orbit.enabled = false;
      return gesture;
    },
    change(event, gesture) {
      const {layer, region, center, corners, corner, start, id} = gesture;
      if (getLayer(id) !== layer) return;
      const point = planePoint(event,gesture);
      if (!point) return;
      if (gesture.kind === 'move') updateOffsets(gesture,point.sub(start));
      if (gesture.kind === 'rotate') {
        const from = start.clone().sub(center), to = point.sub(center);
        const change = radToDeg(Math.atan2(to.y,to.x)-Math.atan2(from.y,from.x));
        layer.angle = euclideanModulo(gesture.angle+change+180,360)-180;
      }
      if (gesture.kind === 'scale') {
        const anchor = corners[(corner+2)%4];
        const diagonal = corners[corner].clone().sub(anchor);
        const moved = corners[corner].clone().add(point.sub(start)).sub(anchor);
        const ratio=moved.dot(diagonal)/diagonal.lengthSq();
        const scale=gesture.scale*ratio;
        if(!isArtworkScale(scale))return;
        layer.scale=scale;
        const next=anchor.clone().addScaledVector(diagonal,ratio/2).sub(region.center);
        layer.x = limitOffset(next.x/region.size.x*100);
        layer.y = limitOffset(next.y/region.size.y*100);
      }
      onChange(id);
    },
    end:finish,
    keyboard(event,kind) {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      const frame = readFrame();
      if (!frame) return;
      event.preventDefault();
      const step = ['ArrowLeft','ArrowDown'].includes(event.key) ? -5 : 5;
      if (kind === 'scale') {
        const scale=frame.layer.scale+Math.sign(step)*Math.min(5,frame.layer.scale*.2);
        if(!isArtworkScale(scale))return;
        frame.layer.scale=scale;
      }
      else frame.layer.angle = euclideanModulo(frame.layer.angle+step+180,360)-180;
      onChange(frame.id);
    }
  });

  canvas.addEventListener('pointerdown',event => {
    if (event.button !== 0 || !event.isPrimary || !canEdit()) return;
    setRay(event);
    const hit = surfaceHit();
    if (!hit) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    selectRegion(hit.id);
    const layer = getLayer(hit.id);
    if (!layer?.image) return;
    const region = getSurfaces().regions[hit.id];
    const normal = region.axis.clone();
    if (Math.abs(normal.dot(raycaster.ray.direction)) < .08) camera.getWorldDirection(normal);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal,hit.world);
    drag = {id:hit.id,region,layer,plane, x:layer.x, y:layer.y, pointer:event.pointerId,
      surfaceStart:hit.uv, planeStart:projectPoint(region,hit.world)};
    orbit.enabled = false;
    stage.classList.add('dragging');
    canvas.setPointerCapture(event.pointerId);
  },{capture:true,signal});
  canvas.addEventListener('pointermove',event => {
    if (drag?.pointer !== event.pointerId) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    setRay(event);
    const hit = surfaceHit();
    let delta;
    if (hit?.id === drag.id) delta = hit.uv.sub(drag.surfaceStart);
    else if (surfaceTools.allowPlaneDrag(drag.id)) {
      const point = raycaster.ray.intersectPlane(drag.plane,new THREE.Vector3());
      if (point) delta = projectPoint(drag.region,point).sub(drag.planeStart);
    }
    if (delta) {
      updateOffsets(drag,delta);
      onChange(drag.id);
    }
  },{capture:true,signal});
  function endDrag(event) {
    if (drag?.pointer !== event.pointerId) return;
    event.stopImmediatePropagation();
    finish();
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type,endDrag,{capture:true,signal});
  window.addEventListener('blur',finish,{signal});
  return overlay;
}
