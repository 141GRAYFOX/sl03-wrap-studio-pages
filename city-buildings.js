import * as THREE from 'three';

// The local +Z axis of a shop faces out into the street. Keep this independent
// of the car orientation: the street's parent is rotated once by the host.
export function buildBuildings(root) {
  let seed = 214283;
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const choose = items => items[Math.floor(random() * items.length)];
  const group = new THREE.Group();
  group.name = 'City · commercial district';
  root.add(group);
  const schedules = [];
  function lit(material, day, sunset, night) {
    schedules.push([material, {day, sunset, night}]);
    return material;
  }
  function setTime(time) {
    for (const [material, schedule] of schedules) material.emissiveIntensity = schedule[time];
  }
  function texture(w, h, draw, repeat = false) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext('2d'), w, h);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping;
    return map;
  }
  function slab(c, w, h) {
    // Honed limestone with horizontal bedding and a narrow recessed joint.
    const image = c.createImageData(w, h);
    const {data} = image;
    for (let y = 0; y < h; ++y) {
      const grain = 229 + (random() - .5) * 10 + 6 * Math.sin(y * .11);
      for (let x = 0; x < w; ++x) {
        const p = (y * w + x) * 4;
        const value = grain + (random() - .5) * 23 + 5 * Math.cos(x * .031 + y * .42)
          - (random() < .035 ? random() * 60 : 0);
        data[p] = data[p + 1] = data[p + 2] = value;
        data[p + 3] = 255;
      }
    }
    c.putImageData(image, 0, 0);
    c.strokeStyle = '#595753';
    c.strokeRect(.5, .5, w - 1, h - 1);
    c.strokeStyle = '#ffffff44';
    c.strokeRect(1.5, 1.5, w - 3, h - 3);
  }
  const standard = params => new THREE.MeshStandardMaterial(params);
  const stoneMap = texture(384, 256, slab);
  const stone = standard({map: stoneMap, roughness: .76});
  const metal = standard({metalness: .47, roughness: .38});
  const matte = standard({roughness: .86});
  const glazing = standard({color: 0x54697a, metalness: .57, roughness: .075,
    transparent: true, opacity: .37, depthWrite: false, envMapIntensity: 1.4});
  const LED = lit(standard({emissive: 0xffd59c}), 1.4, 2.2, 3.8);
  const coolLED = lit(standard({emissive: 0xe3f4ff}), .8, 1.5, 2.15);
  const wood = lit(standard({map: stoneMap, emissive: 0x582a13, roughness: .64}), .1, .36, .58);
  const stock = lit(standard({emissive: 0x704427, roughness: .45}), .06, .19, .32);
  const backMap = texture(512, 512, (c, w, h) => {
    const wash = c.createLinearGradient(0, 0, 0, h);
    wash.addColorStop(0, '#29211c');
    wash.addColorStop(.3, '#8f7150');
    wash.addColorStop(1, '#2b2119');
    c.fillStyle = wash;
    c.fillRect(0, 0, w, h);
    for (const x of [128, 384]) {
      c.save();
      c.translate(x, 94);
      c.scale(.55, 1.12);
      const pool = c.createRadialGradient(0, -10, 1, 0, 30, 262);
      pool.addColorStop(0, '#fffbee');
      pool.addColorStop(.26, '#ffe1aecc');
      pool.addColorStop(1, '#ffd08c00');
      c.fillStyle = pool;
      c.fillRect(-280, -94, 560, 480);
      c.restore();
    }
  });
  const wall = lit(standard({emissiveMap: backMap, emissive: 0xffdfb3, map: backMap}), .22, .58, 1.12);
  const spillMap = texture(256, 128, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(.4, '#777777');
    g.addColorStop(1, '#000000');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });
  const spill = lit(standard({color: 0, emissive: 0xffaf64, emissiveMap: spillMap, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending}), .015, .075, .13);

  // One batch per finish, even for tiny hardware such as glazing beads.
  const batches = new Map();
  const transform = new THREE.Matrix4(), tint = new THREE.Color();
  const box = new THREE.BoxGeometry();
  const cylinder = new THREE.CylinderGeometry(.5, .5, 1, 12);
  const sign = new THREE.PlaneGeometry();
  const horizontal = new THREE.PlaneGeometry().rotateX(-Math.PI / 2);
  const face = (x, z, angle) => new THREE.Matrix4().makeRotationY(angle).setPosition(x, 0, z);
  function put(frame, mat, color, x, y, z, w, h, d, geom = box) {
    const key = mat.id + ':' + geom.id;
    if (!batches.has(key)) batches.set(key, {mat, geom, matrices: [], colors: []});
    const batch = batches.get(key);
    transform.makeScale(w, h, d).setPosition(x, y, z).premultiply(frame);
    transform.toArray(batch.matrices, batch.matrices.length);
    tint.set(color).toArray(batch.colors, batch.colors.length);
  }
  const labels = new Map();
  function nameplate(frame, title, y, z) {
    if (!labels.has(title)) {
      const map = texture(1024, 128, (c, w, h) => {
        c.font = '500 82px "Segoe UI", Arial, sans-serif';
        c.fillStyle = '#fff8ec';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(title, w / 2, h / 2, w - 48);
      });
      labels.set(title, lit(standard({map, alphaTest: .37, emissive: 0xffe6c7,
        emissiveMap: map, metalness: .27, roughness: .4}), .28, .65, 1.32));
    }
    put(frame, labels.get(title), 0xffffff, 0, y, z, 3.68, .46, 1, sign);
  }
  function shelves(frame, x, width, z) {
    put(frame, wood, 0x55382b, x, 1.34, z, width, 2.46, .28);
    for (let row = 0; row < 4; row++) {
      const y = .68 + row * .46;
      put(frame, metal, 0x916f48, x, y, z + .25, width, .037, .35);
      put(frame, LED, 0x765130, x, y + .365, z + .2, width - .12, .016, .035);
      for (let i = -width / 2 + .18; i < width / 2 - .12; i += .23 + random() * .13) {
        const h = .11 + random() * .21;
        put(frame, stock, choose([0x884626, 0xc6aa8c, 0x3f3832, 0x92664b, 0xd1d2bd]),
          x + i, y + h / 2 + .02, z + .27, .09 + random() * .09, h, .12);
      }
    }
  }
  function fitOut(frame, width, kind) {
    // Full-depth returns, soffit, display bays and partitions inside the glass.
    put(frame, matte, 0x594939, 0, .184, -1.75, width, .08, 3.9);
    put(frame, wood, 0x8c6a50, 0, 3.53, -1.68, width, .09, 3.7);
    const bays = Math.round(width / 3.5);
    for (let i = 0; i < bays; i++) {
      const x = (i - (bays - 1) / 2) * width / bays;
      put(frame, wall, 0x705c4a, x, 1.88, -3.61, width / bays, 3.38, .09);
      put(frame, wood, 0x654834, x - width / bays / 2, 1.88, -3.37, .09, 3.38, .49);
      put(frame, LED, 0x604628, x, 3.465, -1.04, width / bays - .56, .02, .052);
    }
    for (const side of [-1, 1]) {
      put(frame, wood, 0x694d3f, side * (width / 2 - .085), 1.88, -1.86, .17, 3.4, 3.84);
      const x = side * width * .293;
      if (kind === 'cafe' || kind === 'store') {
        shelves(frame, x, width * .29, -3.3);
        put(frame, wood, 0xb48d69, x, .669, -1.83, width * .316, .88, .95);
        put(frame, stone, 0xefe3d7, x, 1.143, -1.83, width * .33, .073, 1.06);
        put(frame, LED, 0x6b4727, x, 1.08, -1.339, width * .3, .024, .03);
        if (kind === 'cafe') {
          for (let n = -1; n <= 1; n++) {
            const pos = x + n * 1.02;
            put(frame, metal, 0x423f38, pos, 2.98, -1.68, .014, 1, .014);
            put(frame, LED, 0x975533, pos, 2.38, -1.68, .23, .31, .23, cylinder);
            put(frame, metal, 0x9f815d, pos, 2.56, -1.68, .25, .113, .25, cylinder);
            put(frame, metal, 0x342f2a, pos, .533, -.75, .045, .62, .045, cylinder);
            put(frame, wood, 0xa06844, pos, .845, -.75, .38, .074, .38, cylinder);
          }
        }
      } else {
        for (let n = -6; n <= 6; n++) {
          put(frame, wood, 0xb58a5e, x + n * .135, 1.855, -2.76, .063, 3.31, .164);
        }
        put(frame, stone, 0xbba28d, x, .635, -1.56, width * .22, .8, .81);
        put(frame, LED, 0x7d5835, x, .32, -1.139, width * .21, .034, .03);
        put(frame, metal, 0x937859, x, 1.72, -1.5, .031, 1.4, .031, cylinder);
        put(frame, LED, 0xba9475, x, 2.42, -1.5, .56, .32, .56, cylinder);
      }
    }
    if (kind === 'lobby') {
      put(frame, stone, 0xdbbda0, 0, .68, -2.21, 3.2, .91, .72);
      put(frame, LED, 0xb39471, 0, 1.19, -2.21, 3.22, .037, .75);
    }
  }

  function shop(frame, width, title, kind, cladding) {
    const trim = kind === 'lobby' ? 0x9b825d : 0x343332;
    const height = 4.85;
    const awning = kind === 'cafe' || kind === 'lobby';
    const canopy = kind === 'lobby' ? 2.42 : awning ? 1.23 : .62;
    put(frame, matte, 0x302b28, 0, height / 2, -8.65, width, height, 10);
    fitOut(frame, width, kind);
    // The recessed door leaves are offset from the curtain wall; the remaining
    // panels share a transom but have individual stiles and edge gaskets.
    for (const side of [-1, 1]) {
      const span = width / 2 - 1.38;
      const panels = Math.ceil(span / 1.91);
      const w = span / panels;
      for (let i = 0; i < panels; ++i) {
        const x = side * (1.06 + i * w);
        put(frame, glazing, 0xffffff, x + side * w / 2, 1.86, -.12, w - .03, 3.26, .012);
        put(frame, metal, trim, x, 1.86, -.08, .064, 3.3, .19);
        put(frame, metal, 0x161616, x + side * .048, 1.86, -.093, .03, 3.3, .108);
        put(frame, stone, cladding, x + side * w / 2, .216, -.028, w, .135, .32);
      }
      put(frame, metal, trim, side * .525, .278, -.103, 1.05, .109, .088);
      put(frame, glazing, 0xffffff, side * .525, 1.86, -.157, 1.05, 3.25, .012);
      put(frame, metal, trim, side * .021, 1.53, -.076, .039, 2.62, .12);
      put(frame, metal, 0xb4996e, side * .147, 1.39, .058, .035, 1.33, .039);
      for (const y of [.91, 1.86]) put(frame, metal, trim, side * .147, y, -.064, .04, .025, .216);
      // Floor-to-floor piers clad with stepped stone returns.
      const end = side * (width / 2 - .223);
      put(frame, metal, 0x231f1c, end, 2.47, .01, .448, 4.64, .44);
      put(frame, metal, trim, end - side * .255, 1.84, .008, .063, 3.41, .56);
      for (let k = 0; k < 5; ++k) {
        put(frame, stone, cladding, end, .743 + k * .91, .164, .425, .903, .436);
      }
      put(frame, metal, trim, end, .224, .17, .452, .16, .463);
      if (kind === 'lobby') put(frame, LED, 0x65543d, end - side * .224, 1.882, .292, .026, 3.13, .032);
    }
    put(frame, metal, trim, 0, 2.78, -.055, width - .7, .058, .195);
    put(frame, metal, trim, 0, 3.49, 0, width - .66, .138, .46);
    put(frame, metal, 0x191a1c, 0, 4.111, -.05, width - .8, 1.14, .42);
    const plates = Math.ceil(width / 2);
    const pw = (width - .911) / plates;
    for (let i = 0; i < plates; i++) {
      put(frame, kind === 'store' ? metal : stone, cladding, (i - (plates - 1) / 2) * pw, 4.096, .171,
        pw - .012, 1.018, .176);
    }
    put(frame, metal, trim, 0, 3.53, canopy / 2, width - .54, .127, canopy + .13);
    put(frame, LED, 0x5f472e, 0, 3.446, canopy - .065, width - 1.04, .022, .038);
    put(frame, metal, 0x25282b, 0, 4.752, .03, width, .187, .72);
    if (title) nameplate(frame, title, 4.061, .267);
    put(frame, spill, 0xffffff, 0, .154, 1.187, width - .83, 1, 2.42, horizontal);
  }

  // Continuous office facades with non-uniform blinds, spandrels, mullions,
  // fluorescent strips and individually lit suites. The atlas is repeated in
  // architectural units, so floor heights stay consistent around each corner.
  const nx = 16, ny = 12, tw = 64, th = 96;
  function offices(emission) {
    const state = seed;
    const map = texture(nx * tw, ny * th, (c, w, h) => {
      c.fillStyle = emission ? 'black' : '#212931';
      c.fillRect(0, 0, w, h);
      const rect = (color, x, y, w, h) => {
        c.fillStyle = color;
        c.fillRect(x, y, w, h);
      };
      for (let y = 0; y < h; y += th) {
        let light = null;
        for (let x = 0; x < w; x += tw) {
          if (random() < .39 || x === 0) light = choose([null, null, null, '#a79783', '#54657b', '#8a8577', '#62635f']);
          const blind = random() < .42 ? 5 + Math.floor(random() * 49) : 0;
          const glass = choose(['#485969', '#43515c', '#415260', '#363f49', '#3c4955']);
          const warm = random() < .19;
          const strip = random() < .41;
          if (emission) {
            if (!light) continue;
            rect(light, x + 3, y + 10 + blind, 58, 67 - blind);
            if (strip && blind < 10) rect(warm ? '#ffe3b9' : '#edfcff', x + 7, y + 24, 49, 4);
            if (blind > 0) rect('#433c32', x + 3, y + 10, 58, blind);
            rect('#2a2c32', x + 6, y + 64, 9, 13);
            rect('#110e0a', x + 26, y + 70, 19, 8);
            rect('#242524', x + 1, y + 38, 62, 2);
          } else {
            rect('#38444d', x + 1, y + 1, 62, 94);
            rect(glass, x + 2, y + 8, 60, 70);
            if (strip) rect('#909ca0', x + 7, y + 24, 49, 2);
            if (blind) {
              rect('#61707a', x + 3, y + 10, 58, blind);
              for (let k = 2; k < blind; k += 4) rect('#546470', x + 3, y + 10 + k, 58, 1);
            }
            rect('#222931', x + 1, y + 38, 62, 2);
            rect('#76828d', x + 2, y + 8, 1, 70);
            rect('#788591', x, y + 79, 64, 1);
          }
        }
      }
    }, true);
    if (!emission) seed = state;
    return map;
  }
  const towerMaterial = lit(standard({map: offices(false), emissiveMap: offices(true), emissive: 0xfff7ee,
    metalness: .43, roughness: .205, envMapIntensity: .64, vertexColors: true}), .025, .29, .82);
  const positions = [], normals = [], colors = [], uvs = [], indices = [];
  const vertex = new THREE.Vector3(), normal = new THREE.Vector3();
  function curtain(frame, width, depth, bottom, floors, color, curve = false) {
    const height = floors * 3.63;
    const corners = [];
    if (curve) {
      for (let i = 0; i < 28; ++i) {
        const a = i * Math.PI * 2 / 28;
        corners.push([Math.sin(a) * width / 2, Math.cos(a) * depth / 2]);
      }
    } else {
      corners.push([-width / 2, depth / 2], [width / 2, depth / 2], [width / 2, -depth / 2], [-width / 2, -depth / 2]);
    }
    const v = Math.floor(random() * ny) / ny;
    let u = Math.floor(random() * nx) / nx;
    for (let i = 0; i < corners.length; i++) {
      const [x0, z0] = corners[i], [x1, z1] = corners[(i + 1) % corners.length];
      normal.set(z0 - z1, 0, x1 - x0).transformDirection(frame);
      const du = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 1.62)) / nx;
      const start = positions.length / 3;
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        vertex.set(a ? x1 : x0, bottom + height * b, a ? z1 : z0).applyMatrix4(frame);
        vertex.toArray(positions, positions.length);
        normal.toArray(normals, normals.length);
        tint.set(color).multiplyScalar(b ? 1 : .64).toArray(colors, colors.length);
        uvs.push(u + a * du, v + b * floors / ny);
      }
      indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
      u += du;
    }
    put(frame, metal, 0x555d64, 0, bottom + height, 0, width + .12, .53, depth + .12, curve ? cylinder : box);
    return bottom + height;
  }

  function streetBlock(side, start, end, kind, title, cladding, floors) {
    const direction = side * Math.PI / 2;
    const x = side > 0 ? -11.7 : 23.7, z = (start + end) / 2;
    const width = end - start;
    const frame = face(x, z, direction);
    shop(frame, width, title, kind, cladding);
    const setback = kind === 'lobby' ? 1.37 : .19;
    const level = 4.82;
    const roof = curtain(face(x - side * (setback + 9), z, direction), width - .04, 18, level, floors,
      choose([0xfafcfc, 0xc3deed, 0xd7d4cc, 0xf4ebd9]));
    const piers = Math.max(4, Math.round(width / 2.22));
    const banded = kind === 'cafe' || kind === 'gallery';
    const finColor = banded ? cladding : kind === 'lobby' ? 0x876b4c : 0x66737d;
    for (let i = 0; i <= piers; ++i) {
      const px = (width - .45) * (i / piers - .5);
      put(frame, banded ? stone : metal, finColor, px, (roof + level) / 2,
        .025 - setback, banded ? .35 : .12, roof - level, .54);
      if (!banded) put(frame, metal, 0x3d4245, px + .09, (roof + level) / 2,
        -.049 - setback, .054, roof - level, .41);
    }
    for (let i = 0; i <= floors; i++) {
      const y = level + i * 3.63;
      put(frame, banded ? stone : metal, finColor, 0, y, .057 - setback, width, banded ? .57 : .185, .665);
      if (i < floors && banded) put(frame, metal, 0x3f4141, 0, y + .29, .044 - setback, width, .068, .753);
    }
    put(frame, matte, 0x5a6367, 0, roof + .87, -7.7, width * .6, 1.69, 4.81);
    if (floors > 7) {
      put(frame, metal, 0x7c8181, 0, roof + 2.94, -7.7, .073, 4.6, .073);
      put(frame, coolLED, 0xc1d1db, 0, roof - .28, .17 - setback, width - .55, .083, .12);
    }
  }
  streetBlock(1, -36, -23, 'store', 'U  N  I  T', 0x5b605f, 10);
  streetBlock(1, -23, -7, 'cafe', 'F O L D     C O F F E E', 0x584a3f, 5);
  streetBlock(1, -7, 7, 'lobby', 'H  A  V  E  N', 0x353637, 14);
  streetBlock(1, 7, 26, 'gallery', 'A  R  C  H  I  V  E', 0xc2b5a0, 4);
  streetBlock(1, 26, 36, 'store', '', 0x525654, 7);
  streetBlock(-1, -36, -16, 'lobby', '', 0x706951, 16);
  streetBlock(-1, -16, 1, 'gallery', 'U  N  I  T', 0xd3cbc1, 7);
  streetBlock(-1, 1, 19, 'store', '', 0x414f58, 12);
  streetBlock(-1, 19, 36, 'cafe', '', 0x685d50, 6);

  const palette = [0xb0cae5, 0xe3e6f1, 0xd0dae3, 0xc5c1bb, 0xa3afc1, 0xf3e5d7];
  function highrise(x, z, w, d, floors, round = false) {
    const frame = face(x, z, 0);
    const roof = curtain(frame, w, d, 0, floors, choose(palette), round);
    const shape = round ? cylinder : box;
    put(frame, matte, 0x525d66, 0, roof + 1.4, 0, w * .6, 2.67, d * .6, shape);
    if (floors > 12) {
      for (let i = 7; i < floors; i += 8) {
        put(frame, metal, 0x6a7883, 0, i * 3.63, 0, w + .49, 1.05, d + .49, shape);
      }
      put(frame, choose([coolLED, LED]), 0x8d9392, 0, roof - .36, 0, w + .31, .118, d + .31, shape);
    }
  }
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const x = 6 + side * (28 + random() * 4);
        const z = end * (61.4 + i * 19);
        highrise(x, z, 20, 18.8, 5 + Math.floor(random() * 13));
      }
      highrise(6 + side * 14, end * (119 + random() * 8), 29, 21, 10 + Math.floor(random() * 14), end === side);
    }
    for (let i = -4; i <= 4; i++) {
      highrise(6 + side * (61 + random() * 9), 27 * i, 23, 23, 9 + Math.floor(random() * 14));
    }
  }
  for (let i = 0; i < 32; ++i) {
    const a = i * Math.PI * 2 / 32;
    const radius = 155 + random() * 29;
    highrise(Math.cos(a) * radius, Math.sin(a) * radius, 22 + random() * 7, 22 + random() * 7,
      12 + Math.floor(random() * 30), random() > .74);
  }
  const facade = new THREE.BufferGeometry();
  facade.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  facade.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  facade.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  facade.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  facade.setIndex(indices);
  group.add(new THREE.Mesh(facade, towerMaterial));
  for (const {mat, geom, matrices, colors} of batches.values()) {
    const mesh = new THREE.InstancedMesh(geom, mat, matrices.length / 16);
    mesh.instanceMatrix.array.set(matrices);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(colors), 3);
    mesh.receiveShadow = !mat.transparent;
    mesh.castShadow = (mat === stone || mat === metal) && geom === box;
    group.add(mesh);
  }
  setTime('day');
  return setTime;
}
