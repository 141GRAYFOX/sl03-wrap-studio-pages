import * as THREE from 'three';
import {captureVehiclePng} from './export-image.js';

// Fixed camera and pixel dimensions, independent of the current view or device.
// The studio top view points downward on-screen; rotate 180 degrees for App.
export async function captureTopView({renderer,scene,car,cameraSpec,orbit}){
  const size=renderer.getSize(new THREE.Vector2()),ratio=renderer.getPixelRatio();
  const top=new THREE.PerspectiveCamera(cameraSpec.fov,750/832,.005,500);
  const target=new THREE.Vector3().fromArray(cameraSpec.viewTarget);
  const offset=new THREE.Vector3().fromArray(cameraSpec.views.top).sub(target)
    .multiplyScalar(Math.max(1,cameraSpec.fitRatio/top.aspect))
    .clampLength(orbit.minDistance,orbit.maxDistance);
  const spherical=new THREE.Spherical().setFromVector3(offset);
  spherical.phi=Math.min(spherical.phi,cameraSpec.maxPolarAngle);
  top.position.setFromSpherical(spherical).add(target);
  top.lookAt(target);top.updateMatrixWorld(true);
  let url;
  try{
    renderer.setPixelRatio(1);renderer.setSize(750,832,false);
    url=captureVehiclePng(renderer,scene,top,car);
  }finally{
    renderer.setPixelRatio(ratio);renderer.setSize(size.x,size.y,false);
  }
  const image=new Image();image.src=url;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.translate(canvas.width,canvas.height);ctx.rotate(Math.PI);ctx.drawImage(image,0,0);
  const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  let x0=canvas.width,y0=canvas.height,x1=-1,y1=-1;
  for(let i=0;i<rgba.length;i+=4)if(rgba[i+3]>0){
    const x=(i/4)%canvas.width,y=Math.floor(i/4/canvas.width);
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  const w=x1-x0+1,h=y1-y0+1;
  if(x0<3||y0<3||x1>=canvas.width-3||y1>=canvas.height-3||w<50||h<100||w/h<.25||w/h>.75)
    throw Error('俯视图轮廓异常，未生成替换图。');
  const out=document.createElement('canvas');out.width=250;out.height=570;
  const dst=out.getContext('2d');dst.imageSmoothingQuality='high';
  const scale=Math.min(235/w,500/h),dw=Math.round(w*scale),dh=Math.round(h*scale);
  dst.drawImage(canvas,x0,y0,w,h,Math.round((250-dw)/2),Math.round(282-dh/2),dw,dh);
  return await new Promise((resolve,reject)=>out.toBlob(blob=>blob?resolve(blob):reject(Error('俯视图导出失败')), 'image/png'));
}
