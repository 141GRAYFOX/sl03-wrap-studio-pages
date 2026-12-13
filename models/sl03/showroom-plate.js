import * as THREE from 'three';

// The front bumper's original atlas reserves this UV island for the display plate.
export function makeDisplayPlate() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1c1e1f';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#92908a';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, 506, 122);
  for (let y = 9; y < 123; y += 6) {
    ctx.fillStyle = '#393938';
    ctx.fillRect(10, y, 492, 2);
  }
  ctx.fillStyle = '#9c9a91';
  ctx.fillRect(193, 33, 237, 66);
  ctx.fillStyle = '#252623';
  ctx.font = 'bold 59px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SL03', 311, 67);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
