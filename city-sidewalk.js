import * as THREE from 'three';

// Both studios use the same local frame. The road runs along Z and the
// sidewalks start at x = -1.7 and x = 14, fifteen centimetres above grade.
const up = new THREE.Vector3(0, 1, 0);
const point = (x, y, z) => new THREE.Vector3(x, y, z);

function texture(size, draw, srgb = true) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'), size);
  const map = new THREE.CanvasTexture(canvas);
  if (srgb) map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function falloff(stops) {
  return texture(128, (ctx, n) => {
    const r = n / 2, gradient = ctx.createRadialGradient(r, r, 0, r, r, r);
    stops.forEach(([t, alpha]) => gradient.addColorStop(t, 'rgba(255,255,255,' + alpha + ')'));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, n, n);
  }, false);
}

function sprig(random) {
  // Each card contains an entire branching shoot. The tree silhouette comes
  // from hundreds of shoots oriented along individual 3D branches.
  return texture(512, ctx => {
    function twig(x, y, angle, length, width) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.strokeStyle = '#887a44';
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(8, -length * .6, 0, -length);
      ctx.stroke();
      if (width > 3) {
        for (let i = 0; i < 9; i++) {
          twig(3, -length * (.18 + .085 * i), (i % 2 ? 1 : -1) * (1.2 - .065 * i),
            (184 - i * 8) * (.86 + random() * .24), 2.5);
        }
      } else {
        for (let i = 0; i < 8; i++) {
          ctx.save();
          ctx.translate(2, -length * (.22 + .11 * i));
          ctx.rotate((i % 2 ? 1 : -1) * (.55 + .98 * random()));
          const h = 36 + random() * 28, w = h * (.29 + random() * .18);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.bezierCurveTo(-w, -h * .18, -w * .58, -h * .62, 0, -h);
          ctx.bezierCurveTo(w * .43, -h * .6, w, -h * .31, 0, 0);
          ctx.fillStyle = ['#93ad5b', '#b9c971', '#788f44', '#cddb81', '#899c45'][Math.floor(random() * 5)];
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.bezierCurveTo(-w, -h * .18, -w * .58, -h * .62, 0, -h);
          ctx.fillStyle = 'rgba(40,68,16,.21)';
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(0, -h * .84);
          ctx.lineWidth = 1.7;
          ctx.strokeStyle = 'rgba(237,244,167,.58)';
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
    }
    twig(255, 511, -.05, 380, 5);
  });
}

function barkMap(random) {
  return texture(256, (ctx, n) => {
    ctx.fillStyle = '#827363';
    ctx.fillRect(0, 0, n, n);
    for (let i = 0; i < 5500; i++) {
      ctx.fillStyle = random() > .52 ? 'rgba(40,36,30,.28)' : 'rgba(186,172,143,.35)';
      ctx.fillRect(random() * n, random() * n, 1 + random() * 4, 1 + random() * 14);
    }
  });
}

function grassTuft(random) {
  const xyz = [], rgb = [], indices = [];
  const base = new THREE.Color(0x273522), tip = new THREE.Color(0xb6bd69);
  for (let i = 0; i < 52; i++) {
    const angle = random() * Math.PI * 2;
    const x = Math.sin(angle), z = Math.cos(angle), offset = random() * .11;
    const reach = .12 + random() * .18, h = .27 + random() * .25;
    const shade = .44 + .5 * random(), start = xyz.length / 3;
    for (let j = 0; j < 4; j++) {
      const t = j / 3, radius = offset + t * t * reach, width = .016 * (1 - .95 * t);
      const y = h * (1.85 * t - t * t) - .36 * radius * t;
      const color = base.clone().lerp(tip, t * t).multiplyScalar(shade);
      for (const side of [-1, 1]) {
        xyz.push(x * radius + side * width * z, y, z * radius - side * width * x);
        rgb.push(color.r, color.g, color.b);
      }
      const a = start + j * 2;
      if (j) indices.push(a-2, a-1, a, a, a-1, a+1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function parkingMap() {
  return texture(512, ctx => {
    ctx.fillStyle = '#edece5';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#1856a0';
    ctx.fillRect(12, 10, 488, 363);
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center';
    ctx.font = 'bold 396px Arial, sans-serif';
    ctx.fillText('P', 255, 332);
    ctx.fillStyle = '#252c33';
    ctx.font = 'bold 64px Arial, sans-serif';
    ctx.fillText('08:00 – 22:00', 256, 462);
  });
}

export function buildSidewalk(root) {
  let seed = 84395;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const group = new THREE.Group();
  group.name = 'Street trees and furniture';
  root.add(group);

  const boxGeo = new THREE.BoxGeometry(), plane = new THREE.PlaneGeometry();
  const tube = new THREE.CylinderGeometry(1, 1, 1, 12);
  const twig = new THREE.CylinderGeometry(.63, 1, 1, 6, 1, true);
  const trunk = new THREE.CylinderGeometry(.76, 1, 1, 12);
  const tuft = grassTuft(random);
  const batch = new Map();
  const dummy = new THREE.Object3D();
  const white = new THREE.Color(0xffffff);
  const ground = new THREE.Quaternion().setFromAxisAngle(point(1, 0, 0), -Math.PI / 2);
  function place(geometry, material, pos, scale, rotation, color = white) {
    const key = geometry.id + '-' + material.id;
    if (!batch.has(key)) batch.set(key, {geometry, material, entries: []});
    dummy.position.copy(pos);
    dummy.scale.copy(scale);
    if (rotation?.isQuaternion) dummy.quaternion.copy(rotation);
    else dummy.rotation.set(0, rotation || 0, 0);
    dummy.updateMatrix();
    batch.get(key).entries.push([dummy.matrix.clone(), color]);
  }
  function box(mat, x, y, z, w, h, d, color) {
    place(boxGeo, mat, point(x, y, z), point(w, h, d), 0, color);
  }
  function branch(mat, a, b, r, geometry = tube, color) {
    const dir = b.clone().sub(a), scale = point(r, dir.length(), r);
    const rot = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
    place(geometry, mat, a.clone().lerp(b, .5), scale, rot, color);
  }

  const steel = new THREE.MeshStandardMaterial({color: 0x424851, metalness: .65, roughness: .36});
  const brushed = new THREE.MeshStandardMaterial({color: 0xc1c4be, metalness: .75, roughness: .34});
  const masonry = new THREE.MeshStandardMaterial({color: 0x787874, roughness: .83});
  const teak = new THREE.MeshStandardMaterial({color: 0xa3714c, roughness: .52});
  const bark = new THREE.MeshLambertMaterial({map: barkMap(random)});
  const leaf = new THREE.MeshLambertMaterial({
    map: sprig(random), alphaTest: .34, side: THREE.DoubleSide
  });
  const grass = new THREE.MeshLambertMaterial({side: THREE.DoubleSide, vertexColors: true});
  const dirt = new THREE.MeshLambertMaterial({color: 0x302d26});
  const vignette = new THREE.MeshBasicMaterial({
    map: falloff([[0, .68], [.42, .42], [.72, .16], [1, 0]]),
    color: 0x090706, transparent: true, depthWrite: false
  });
  function contact(x, z, w, d) {
    place(plane, vignette, point(x, .156, z), point(w, d, 1), ground);
  }

  function canopy(a, b, vigor, detail) {
    const count = detail ? 10 : 6;
    for (let j = 0; j < count; j++) {
      const angle = j * 2.4 + random(), dy = random() * 1.52 - .58;
      const dir = point(Math.cos(angle), dy, Math.sin(angle)).normalize();
      const rot = new THREE.Quaternion().setFromUnitVectors(up, dir);
      rot.multiply(new THREE.Quaternion().setFromAxisAngle(up, random() * Math.PI));
      const length = (.76 + .66 * random()) * (detail ? 1 : 1.28);
      const center = a.clone().lerp(b, j / count).addScaledVector(dir, length * .44);
      const brightness = vigor * (.5 + .36 * random() + dy * .22);
      const color = new THREE.Color(.74 + random() * .26, 1, .8 + random() * .2).multiplyScalar(brightness);
      place(plane, leaf, center, point(length, length, 1), rot, color);
    }
  }

  function tree(x, z) {
    const near = Math.abs(z) < 26, k = .92 + random() * .22;
    const base = point(x, .37, z);
    const middle = point(x + .15 * random(), 1.68 * k, z + .18 * random());
    const fork = point(x + .38 * random() - .19, 2.31 * k, z + .36 * random() - .18);
    const leader = fork.clone().add(point((random() - .5) * .46, 1.6 * k, (random() - .5) * .52));
    branch(bark, base, middle, .205 * k, trunk);
    branch(bark, middle.clone().addScaledVector(up, -.08), fork, .16 * k, trunk);
    branch(bark, fork.clone().addScaledVector(up, -.1), leader, .126 * k, twig);
    const limbs = near ? 12 : 9;
    for (let i = 0; i < limbs; i++) {
      const angle = i * 2.4 + random() * .55, rise = i / limbs, radius = (1.9 - rise) * k;
      const start = fork.clone().lerp(leader, rise * .91 + random() * .08);
      const elbow = fork.clone().add(point(Math.cos(angle) * radius * .44,
        (.47 + 1.98 * rise + random() * .36) * k, Math.sin(angle) * radius * .44));
      const end = fork.clone().add(point(Math.cos(angle) * radius,
        (1.15 + 2.72 * rise + random() * .52) * k, Math.sin(angle) * radius));
      branch(bark, start, elbow, (.078 - .023 * rise) * k, twig);
      branch(bark, elbow, end, (.054 - .013 * rise) * k, twig);
      const shoots = near ? 6 : 4;
      for (let j = 0; j < shoots; j++) {
        const t = j / shoots, shoot = elbow.clone().lerp(end, t);
        const phi = angle + (j % 2 ? 1 : -1) * (random() * 1.42 + .2);
        const reach = (.53 + random() * .54) * k;
        const tip = shoot.clone().add(point(reach * Math.cos(phi), random() * .95 + .18, reach * Math.sin(phi)));
        branch(bark, shoot, tip, .019, twig);
        canopy(shoot, tip, .48 + t * .46 + .35 * rise, near);
      }
    }
    // Stone planter with a recessed black plinth and tufts of fountain grass.
    contact(x, z, 2.85, 5.4);
    box(steel, x, .205, z, 1.38, .11, 2.95);
    box(masonry, x, .35, z, 1.54, .22, 3.12);
    box(dirt, x, .465, z, 1.31, .025, 2.89);
    for (let i = 0; i < (near ? 24 : 13); i++) {
      const scale = .71 + .6 * random();
      const px = x + ((i % 3) - 1) * .4 + .16 * (random() - .5);
      const pz = z + (random() - .5) * .2 + 2.55 * (i / (near ? 23 : 12) - .5);
      place(tuft, grass, point(px, .455, pz), point(scale, scale, scale), random() * 6.28);
    }
  }

  function bench(x, z, side) {
    contact(x, z, 1.62, 3.3);
    for (const end of [-.76, .76]) {
      const edge = z + end;
      box(steel, x, .354, edge, .46, .4, .075);
      box(steel, x, .542, edge, .6, .055, .085);
      box(steel, x - side * .28, .741, edge, .038, .57, .053);
      box(steel, x, .768, edge, .47, .036, .05);
      box(steel, x + side * .215, .655, edge, .04, .23, .05);
    }
    for (let j = 0; j < 7; j++) {
      const shade = white.clone().multiplyScalar(.69 + random() * .36);
      box(teak, x - .235 + j * .078, .59, z, .069, .04, 1.95, shade);
      if (j < 4) box(teak, x - side * .242, .73 + j * .084, z, .036, .073, 1.95, shade);
    }
  }

  const sign = new THREE.MeshStandardMaterial({map: parkingMap(), roughness: .38});
  const led = new THREE.MeshStandardMaterial({color: 0xdeddd3, emissive: 0xffc67d});
  const bloom = new THREE.SpriteMaterial({
    map: falloff([[0, 1], [.035, .91], [.12, .33], [.25, .1], [.52, .032], [1, 0]]),
    color: 0xffbd6c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
  });
  function lamp(x, z, side, parking) {
    const lightX = side === 1 ? -.75 : 13;
    const midpoint = (lightX + x) / 2;
    contact(x, z, .98, .98);
    branch(steel, point(x, .15, z), point(x, 6.54, z), .076);
    branch(steel, point(x, .15, z), point(x, .94, z), .118);
    branch(brushed, point(x, .936, z), point(x, .968, z), .122);
    branch(steel, point(x, .154, z), point(x, .217, z), .185);
    branch(steel, point(x, 6.1, z), point(midpoint, 6.49, z), .041);
    box(steel, midpoint, 6.495, z, Math.abs(lightX - x), .098, .14);
    box(steel, lightX, 6.477, z, .84, .13, .34);
    box(led, lightX, 6.398, z, .73, .031, .255);
    const halo = new THREE.Sprite(bloom);
    halo.position.set(lightX, 6.362, z);
    halo.scale.set(3.85, 3.85, 1);
    halo.renderOrder = 3;
    group.add(halo);
    if (parking) {
      for (const s of [-1, 1]) {
        box(brushed, x, 2.77, z + s * .087, .58, .73, .024);
        place(plane, sign, point(x, 2.77, z + s * .101), point(.575, .726, 1), s > 0 ? 0 : Math.PI);
      }
    }
  }

  const signalHousing = new THREE.MeshStandardMaterial({color: 0x222527});
  const signalGo = new THREE.MeshStandardMaterial({color: 0x16b28b, emissive: 0x18ff9f, emissiveIntensity: 1.65});
  function signals(z) {
    const side = Math.sign(z);
    const x = side > 0 ? 14.66 : -2.36;
    branch(steel, point(x, .15, z), point(x, 6.4, z), .12);
    branch(steel, point(x, 6.27, z), point(x - side * 9.2, 6.27, z), .086);
    branch(steel, point(x, 5.25, z), point(x - side * 3.5, 6.27, z), .054);
    for (const d of [4.7, 8.3]) {
      const center = x - side * d;
      box(signalHousing, center, 5.89, z, .48, 1.28, .26);
      for (let i = 0; i < 3; i++) {
        const y = 6.29 - i * .404;
        branch(i === 2 ? signalGo : steel, point(center, y, z), point(center, y, z - side * .151), .148);
        box(signalHousing, center, y + .158, z - side * .202, .31, .027, .17);
      }
    }
  }
  for (const side of [1, -1]) {
    const pole = side === 1 ? -2.3 : 14.6;
    const row = side === 1 ? -4.24 : 16.54;
    for (const z of [-73.75, -57.75, -25.75, -9.75, 6.25, 22.25, 54.25, 70.25]) {
      lamp(pole, z, side, side === 1 && (z === 6.25 || z === -25.75));
    }
    for (const z of [-78, -70, -62, -54, -32, -24, -17, -11.9, 9.8, 17, 25, 33, 57.5, 65.5, 73.5]) {
      tree(row + random() * .18, z);
    }
    if (side === -1) tree(row, 0);
    for (const z of [-66, -28, -7.7, 13, 29, 61.5]) bench(row + side * .32, z, side);
  }
  signals(-53.5);
  signals(53.5);

  for (const {geometry, material, entries} of batch.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, entries.length);
    entries.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      if (color !== white) mesh.setColorAt(i, color);
    });
    mesh.castShadow = material !== vignette && material !== grass;
    mesh.receiveShadow = material !== vignette;
    group.add(mesh);
  }
  return time => {
    led.emissiveIntensity = time === 'night' ? 9 : time === 'sunset' ? 4.8 : 0;
    bloom.opacity = time === 'night' ? .86 : time === 'sunset' ? .5 : 0;
    bloom.visible = time !== 'day';
  };
}
