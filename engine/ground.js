import * as THREE from 'three';
import { seeded } from './monsters.js';

const textureCache = new Map();

// Draws a shape at every wrapped position it touches, so the texture tiles without seams.
function wrapped(size, x, y, reach, draw) {
  for (const dx of [-size, 0, size])
    for (const dy of [-size, 0, size])
      if (x + dx > -reach && x + dx < size + reach && y + dy > -reach && y + dy < size + reach) draw(x + dx, y + dy);
}

// Turns a grey height canvas into a tangent-space normal map.
function normalsFrom(height, size, strength) {
  const src = height.getContext('2d').getImageData(0, 0, size, size).data;
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const g = out.getContext('2d');
  const image = g.createImageData(size, size);
  const h = (x, y) => src[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const nx = (h(x - 1, y) - h(x + 1, y)) * strength;
      const ny = (h(x, y - 1) - h(x, y + 1)) * strength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      image.data[i] = (nx / len * 0.5 + 0.5) * 255;
      image.data[i + 1] = (ny / len * 0.5 + 0.5) * 255;
      image.data[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      image.data[i + 3] = 255;
    }
  g.putImageData(image, 0, 0);
  return out;
}

function canvasPair(size) {
  const make = () => Object.assign(document.createElement('canvas'), { width: size, height: size });
  const color = make();
  const height = make();
  return [color, height, color.getContext('2d'), height.getContext('2d')];
}

function paintDirt(size, rng, base) {
  const [color, height, c, h] = canvasPair(size);
  const k = size / 512;
  c.fillStyle = base;
  c.fillRect(0, 0, size, size);
  h.fillStyle = '#808080';
  h.fillRect(0, 0, size, size);
  for (let i = 0; i < 140; i++) {
    const x = rng() * size, y = rng() * size, r = (20 + rng() * 70) * k;
    const light = rng() < 0.5;
    wrapped(size, x, y, r, (px, py) => {
      const grad = c.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, light ? 'rgba(150,120,90,.16)' : 'rgba(20,12,6,.2)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = grad;
      c.fillRect(px - r, py - r, r * 2, r * 2);
      const hg = h.createRadialGradient(px, py, 0, px, py, r);
      hg.addColorStop(0, light ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.12)');
      hg.addColorStop(1, 'rgba(128,128,128,0)');
      h.fillStyle = hg;
      h.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  for (let i = 0; i < 900; i++) {
    const x = rng() * size, y = rng() * size, r = (1 + rng() * rng() * 7) * k;
    const tone = 70 + rng() * 80;
    const rot = rng() * Math.PI;
    wrapped(size, x, y, r * 2, (px, py) => {
      c.fillStyle = `rgb(${tone + 10},${tone},${tone - 12})`;
      c.beginPath(); c.ellipse(px, py, r, r * 0.7, rot, 0, 7); c.fill();
      c.fillStyle = 'rgba(0,0,0,.35)';
      c.beginPath(); c.ellipse(px + r * 0.3, py + r * 0.35, r, r * 0.6, rot, 0, 7); c.fill();
      h.fillStyle = '#e8e8e8';
      h.beginPath(); h.ellipse(px, py, r, r * 0.7, rot, 0, 7); h.fill();
    });
  }
  const speck = c.getImageData(0, 0, size, size);
  for (let i = 0; i < speck.data.length; i += 4) {
    const n = (rng() - 0.5) * 22;
    speck.data[i] += n; speck.data[i + 1] += n; speck.data[i + 2] += n;
  }
  c.putImageData(speck, 0, 0);
  return [color, normalsFrom(height, size, 2.2)];
}

function paintGrass(size, rng, base) {
  const [color, height, c, h] = canvasPair(size);
  const k = size / 512;
  c.fillStyle = base;
  c.fillRect(0, 0, size, size);
  h.fillStyle = '#404040';
  h.fillRect(0, 0, size, size);
  c.lineCap = h.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = rng() * size, y = rng() * size, len = (5 + rng() * 14) * k;
    const a = rng() * Math.PI * 2;
    const g = 50 + rng() * 70;
    const ex = Math.cos(a) * len, ey = Math.sin(a) * len;
    wrapped(size, x, y, len, (px, py) => {
      c.strokeStyle = `rgba(${g * 0.55},${g},${g * 0.35},.8)`;
      c.lineWidth = (1 + rng()) * k;
      c.beginPath(); c.moveTo(px, py); c.lineTo(px + ex, py + ey); c.stroke();
      const v = Math.round(150 + rng() * 100);
      h.strokeStyle = `rgb(${v},${v},${v})`;
      h.lineWidth = 1.5 * k;
      h.beginPath(); h.moveTo(px, py); h.lineTo(px + ex, py + ey); h.stroke();
    });
  }
  for (let i = 0; i < 220; i++) {
    const x = rng() * size, y = rng() * size, r = (4 + rng() * 6) * k, rot = rng() * Math.PI;
    const hue = [[96, 52, 22], [120, 70, 25], [70, 45, 25], [110, 90, 35]][Math.floor(rng() * 4)];
    wrapped(size, x, y, r * 2, (px, py) => {
      c.fillStyle = `rgb(${hue.join(',')})`;
      c.beginPath(); c.ellipse(px, py, r, r * 0.45, rot, 0, 7); c.fill();
      c.strokeStyle = 'rgba(30,18,8,.6)';
      c.lineWidth = k;
      c.beginPath(); c.moveTo(px - Math.cos(rot) * r, py - Math.sin(rot) * r); c.lineTo(px + Math.cos(rot) * r, py + Math.sin(rot) * r); c.stroke();
      h.fillStyle = '#c0c0c0';
      h.beginPath(); h.ellipse(px, py, r, r * 0.45, rot, 0, 7); h.fill();
    });
  }
  return [color, normalsFrom(height, size, 1.6)];
}

function groundTextures(size, ground) {
  const key = JSON.stringify([size, ground.dirtColor, ground.grassColor, ground.seed]);
  if (!textureCache.has(key)) {
    const rng = seeded(ground.seed ?? 9);
    const make = (canvas, srgb) => {
      const t = new THREE.CanvasTexture(canvas);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const [dirt, dirtN] = paintDirt(size, rng, ground.dirtColor ?? '#4a3a2a');
    const [grass, grassN] = paintGrass(size, rng, ground.grassColor ?? '#24321c');
    textureCache.set(key, [make(dirt, true), make(dirtN), make(grass, true), make(grassN)]);
  }
  return textureCache.get(key);
}

// One pixel group per maze cell area: red is grass (near hedges), green is damp, blue is large-scale variation.
function groundMask(maze, ground) {
  const per = Math.max(4, Math.min(16, Math.floor(1024 / Math.max(maze.width, maze.height))));
  const w = maze.width * per, h = maze.height * per;
  const rng = seeded((ground.seed ?? 9) * 7 + 1);
  const data = new Uint8Array(w * h * 4);
  const edge = ground.grassWidth ?? 0.3;
  const wobble = new Float32Array((maze.width + 1) * (maze.height + 1) * 4).map(() => rng());
  const damp = Array.from({ length: Math.ceil(maze.width * maze.height * (ground.damp ?? 0.25)) }, () => [rng() * maze.width, rng() * maze.height, 0.3 + rng() * 0.6]);
  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++) {
      const fx = (px + 0.5) / per, fz = (py + 0.5) / per;
      const cx = Math.floor(fx), cz = Math.floor(fz);
      let near = 2;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!maze.isWall(cx + dx, cz + dz)) continue;
          const ox = Math.max(cx + dx - fx, 0, fx - (cx + dx + 1));
          const oz = Math.max(cz + dz - fz, 0, fz - (cz + dz + 1));
          near = Math.min(near, Math.hypot(ox, oz));
        }
      const wob = wobble[(Math.floor(fx * 2) + Math.floor(fz * 2) * (maze.width * 2 + 1)) % wobble.length] * 0.08;
      const grass = maze.isWall(cx, cz) ? 1 : 1 - Math.min(1, Math.max(0, (near - edge - wob) / 0.12));
      let wet = 0;
      for (const [x, z, r] of damp) wet = Math.max(wet, 1 - Math.hypot(fx - x, (fz - z) * 1.4) / r);
      const i = (py * w + px) * 4;
      data[i] = grass * 255;
      data[i + 1] = Math.max(0, wet) * (1 - grass * 0.7) * 255;
      data[i + 2] = wobble[(cx * 7 + cz * 13) % wobble.length] * 255;
      data[i + 3] = 255;
    }
  const blurred = new Uint8Array(data.length);
  const pass = (from, to, sx, sy) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let ch = 0; ch < 3; ch++) {
          let sum = 0;
          for (let k = -2; k <= 2; k++) {
            const xx = Math.min(w - 1, Math.max(0, x + k * sx)), yy = Math.min(h - 1, Math.max(0, y + k * sy));
            sum += from[(yy * w + xx) * 4 + ch];
          }
          to[(y * w + x) * 4 + ch] = sum / 5;
          to[(y * w + x) * 4 + 3] = 255;
        }
  };
  pass(data, blurred, 1, 0);
  pass(blurred, data, 0, 1);
  const texture = new THREE.DataTexture(data, w, h);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// A worn dirt path down the corridors, grass and leaves along the hedges, darker damp patches.
export function buildGround(maze, cell, ground, graphics) {
  const [dirt, dirtN, grass, grassN] = groundTextures(graphics.ground, ground);
  const mask = groundMask(maze, ground);
  const width = maze.width * cell, depth = maze.height * cell;
  const uniforms = {
    gDirt: { value: dirt }, gDirtN: { value: dirtN }, gGrass: { value: grass }, gGrassN: { value: grassN }, gMask: { value: mask },
    gSize: { value: new THREE.Vector2(width, depth) },
    gScale: { value: new THREE.Vector2(1 / (ground.dirtScale ?? 2.6), 1 / (ground.grassScale ?? 1.8)) },
    gBump: { value: ground.bump ?? 1 },
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vGround;
        uniform sampler2D gDirt, gDirtN, gGrass, gGrassN, gMask; uniform vec2 gSize, gScale; uniform float gBump;
        float gGrassAmount; float gWet; vec2 gDirtUv; vec2 gGrassUv;`)
      .replace('#include <map_fragment>', `
        vec4 gm = texture2D(gMask, vGround / gSize);
        gDirtUv = vGround * gScale.x;
        gGrassUv = vGround * gScale.y;
        vec3 gd = texture2D(gDirt, gDirtUv).rgb;
        vec3 gg = texture2D(gGrass, gGrassUv).rgb;
        float gn = texture2D(gGrass, vGround * 0.11).g;
        gGrassAmount = smoothstep(0.3, 0.7, gm.r + (gn - 0.15) * 0.5);
        gWet = gm.g;
        diffuseColor.rgb = mix(gd, gg, gGrassAmount) * mix(0.75, 1.15, gm.b) * (1.0 - 0.45 * gWet);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.45, gWet * (1.0 - gGrassAmount));')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 gt = mix(texture2D(gDirtN, gDirtUv).xyz, texture2D(gGrassN, gGrassUv).xyz, gGrassAmount) * 2.0 - 1.0;
        gt.xy *= gBump * (1.0 - 0.6 * gWet);
        normal = normalize((viewMatrix * vec4(normalize(vec3(gt.x, gt.z, gt.y)), 0.0)).xyz);`);
  };
  const geometry = new THREE.PlaneGeometry(width, depth);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(width / 2, 0, depth / 2);
  mesh.receiveShadow = true;
  return { mesh, dispose: () => { geometry.dispose(); material.dispose(); mask.dispose(); } };
}

function mistTexture() {
  const size = 128;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const g = canvas.getContext('2d');
  const rng = seeded(21);
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 60; i++) {
    const x = rng() * size, y = rng() * size, r = 10 + rng() * 30;
    wrapped(size, x, y, r, (px, py) => {
      const grad = g.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, `rgba(255,255,255,${0.12 + rng() * 0.15})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Soft sheets of low mist; thicker in dead ends and far away, thin right around the player.
export function buildMist(maze, cell, amount, color = '#8d97bf', brightness = 0.25) {
  const floor = [];
  for (let z = 0; z < maze.height; z++)
    for (let x = 0; x < maze.width; x++) {
      if (maze.isWall(x, z)) continue;
      const walls = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => maze.isWall(x + dx, z + dz)).length;
      floor.push({ x, z, thick: walls >= 3 ? 1.8 : walls === 2 ? 1.1 : 0.8 });
    }
  const layers = [0.25, 0.75];
  const geometry = new THREE.PlaneGeometry(cell * 1.7, cell * 1.7).rotateX(-Math.PI / 2);
  const texture = mistTexture();
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      time: { value: 0 }, map: { value: null }, color: { value: new THREE.Color(color).multiplyScalar(brightness) }, amount: { value: amount },
    }]),
    vertexShader: `
      attribute float thick; varying float vThick; varying vec2 vLocal; varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorld = world.xyz; vThick = thick; vLocal = position.xz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float time, amount; uniform sampler2D map; uniform vec3 color;
      varying float vThick; varying vec2 vLocal; varying vec3 vWorld;
      #include <fog_pars_fragment>
      void main() {
        float n = texture2D(map, vWorld.xz * 0.06 + vec2(time * 0.008, time * 0.005)).r + texture2D(map, vWorld.xz * 0.11 - vec2(time * 0.006, 0.0)).r;
        float edge = 1.0 - smoothstep(0.25, 1.0, length(vLocal) / ${(cell * 0.85).toFixed(2)});
        float dist = distance(vWorld, cameraPosition);
        float a = n * edge * vThick * amount * 0.6 * mix(0.05, 1.0, smoothstep(2.5, 18.0, dist));
        gl_FragColor = vec4(color, clamp(a, 0.0, 0.6));
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  material.uniforms.map.value = texture;
  const count = floor.length * layers.length;
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const thick = new Float32Array(count);
  const m = new THREE.Matrix4();
  const rng = seeded(4);
  let i = 0;
  for (const [layer, y] of layers.entries())
    for (const f of floor) {
      m.makeRotationY(rng() * Math.PI * 2).setPosition((f.x + 0.5) * cell, y, (f.z + 0.5) * cell);
      mesh.setMatrixAt(i, m);
      thick[i++] = f.thick * (layer ? 0.6 : 1);
    }
  geometry.setAttribute('thick', new THREE.InstancedBufferAttribute(thick, 1));
  mesh.renderOrder = 5;
  mesh.frustumCulled = false;
  return {
    mesh,
    update(dt) { material.uniforms.time.value += dt; },
    dispose() { geometry.dispose(); material.dispose(); texture.dispose(); },
  };
}
