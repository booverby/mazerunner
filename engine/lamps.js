import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from './monsters.js';

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const STYLES = {
  torch: { color: '#ff9a3c', intensity: 9, distance: 11, height: 1.75, spacing: 3, glowSize: 1.3, glowAmount: 0.28, glowRadius: 0.85, scale: 1 },
  crystal: { color: '#4ff2d8', intensity: 3, distance: 9, height: 0, spacing: 3, glowSize: 1.1, glowAmount: 0.3, glowRadius: 1.9, scale: 1 },
};
const warned = new Set();

// Where lamps go: torches on wall faces at head height, crystals on the floor against a wall. Same every time for one seed.
export function placeLamps(maze, { cell }, lamps) {
  const s = { ...STYLES[lamps.style] ?? STYLES.torch, ...lamps };
  const rng = seeded((s.seed ?? 1) * 977 + 3);
  const holes = new Set((maze.holes ?? []).map((h) => `${h.x},${h.z}`));
  const windows = new Set((maze.holes ?? []).flatMap(({ x, z, axis }) => (axis === 'x' ? [[x - 1, z], [x + 1, z]] : [[x, z - 1], [x, z + 1]]).map(([a, b]) => `${a},${b}`)));
  const keep = [maze.start, maze.exit, ...maze.keys, ...maze.doors, ...maze.movers, ...maze.hides].map((c) => `${c.x},${c.z}`);
  const solid = (x, z) => maze.isWall(x, z) && !maze.isLow?.(x, z) && !holes.has(`${x},${z}`);
  const spots = [];
  for (let z = 0; z < maze.height; z++)
    for (let x = 0; x < maze.width; x++) {
      if (maze.isWall(x, z) || windows.has(`${x},${z}`) || (s.style === 'crystal' && keep.includes(`${x},${z}`))) continue;
      for (const [dx, dz] of SIDES) if (solid(x + dx, z + dz)) spots.push({ x, z, dx, dz });
    }
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  const chosen = [];
  const limit = s.count ?? Infinity;
  for (const spot of spots) {
    if (chosen.length >= limit) break;
    if (chosen.some((c) => Math.max(Math.abs(c.x - spot.x), Math.abs(c.z - spot.z)) < s.spacing)) continue;
    chosen.push(spot);
  }
  const crystal = s.style === 'crystal';
  return chosen.map((spot) => {
    const along = crystal ? (rng() - 0.5) * 0.5 : 0;
    const out = crystal ? 0.36 : 0.5;
    const base = new THREE.Vector3((spot.x + 0.5 + spot.dx * out + spot.dz * along) * cell, s.height, (spot.z + 0.5 + spot.dz * out + spot.dx * along) * cell);
    return { cell: spot, base, normal: new THREE.Vector3(-spot.dx, 0, -spot.dz), phase: rng() * 100, size: crystal ? 0.75 + rng() * 0.6 : 1 };
  });
}

function builtInTorch() {
  const iron = mergeGeometries([
    new THREE.BoxGeometry(0.16, 0.34, 0.04).translate(0, 0.02, 0.02),
    new THREE.BoxGeometry(0.04, 0.04, 0.22).translate(0, -0.06, 0.13),
    new THREE.CylinderGeometry(0.075, 0.045, 0.1, 8, 1, true).translate(0, 0.2, 0.24),
    new THREE.TorusGeometry(0.075, 0.012, 5, 10).rotateX(Math.PI / 2).translate(0, 0.25, 0.24),
    new THREE.BoxGeometry(0.03, 0.26, 0.03).rotateX(-0.55).translate(0, 0.06, 0.18),
  ]);
  const wood = new THREE.CylinderGeometry(0.035, 0.028, 0.5, 7).rotateX(0.18).translate(0, 0.08, 0.235);
  const tip = new THREE.CylinderGeometry(0.055, 0.04, 0.1, 7).translate(0, 0.3, 0.24);
  return [
    [iron, new THREE.MeshStandardMaterial({ color: '#2a2522', metalness: 0.7, roughness: 0.5 })],
    [wood, new THREE.MeshStandardMaterial({ color: '#4a3020', roughness: 0.9 })],
    [tip, new THREE.MeshStandardMaterial({ color: '#2a1408', emissive: '#ff6a1a', emissiveIntensity: 0.8, roughness: 1 })],
  ];
}

function builtInCrystal(color) {
  const rng = seeded(41);
  const parts = [];
  for (let i = 0; i < 7; i++) {
    const h = i === 0 ? 0.9 : 0.3 + rng() * 0.5, r = i === 0 ? 0.12 : 0.05 + rng() * 0.06;
    const g = mergeGeometries([new THREE.CylinderGeometry(r, r * 1.1, h, 6).translate(0, h / 2, 0), new THREE.ConeGeometry(r, r * 2.2, 6).translate(0, h + r * 1.1, 0)]);
    const a = rng() * Math.PI * 2, tilt = i === 0 ? 0.05 : 0.35 + rng() * 0.4;
    g.rotateZ(tilt).rotateY(a).translate(i ? Math.cos(a) * 0.1 : 0, 0, i ? Math.sin(a) * 0.1 : 0);
    parts.push(g.toNonIndexed());
  }
  parts.push(new THREE.DodecahedronGeometry(0.22, 0).scale(1.3, 0.45, 1.1).toNonIndexed());
  const glow = new THREE.Color(color);
  return [[mergeGeometries(parts), new THREE.MeshStandardMaterial({
    name: 'CrystalGlow', color: glow.clone().lerp(new THREE.Color('#ffffff'), 0.5), emissive: glow, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.1,
  })]];
}

// Glowing flames or crystal halos as one cloud of points, with a flicker or a slow pulse.
function glowPoints(spots, s, own) {
  const positions = [], extra = [];
  for (const spot of spots) {
    positions.push(spot.glow.x, spot.glow.y, spot.glow.z);
    extra.push(spot.phase, spot.size);
  }
  const geometry = own(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('extra', new THREE.Float32BufferAttribute(extra, 2));
  const material = own(new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      time: { value: 0 }, pxScale: { value: 500 }, size: { value: s.glowSize }, color: { value: new THREE.Color(s.color) }, flame: { value: s.style === 'crystal' ? 0 : 1 },
    }]),
    vertexShader: `
      attribute vec2 extra; uniform float time, pxScale, size, flame; varying float vLight; varying float vPhase;
      #include <fog_pars_vertex>
      void main() {
        float t = time + extra.x;
        vLight = flame > 0.5 ? 0.85 + 0.1 * sin(t * 8.1) + 0.05 * sin(t * 19.7) : 0.7 + 0.3 * sin(t * 1.3);
        vPhase = extra.x;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = pxScale * size * extra.y / max(0.5, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 color; uniform float time, flame; varying float vLight; varying float vPhase;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = gl_PointCoord - 0.5; p.y = -p.y;
        float halo = smoothstep(0.5, 0.0, length(p)); halo *= halo * 0.45;
        float core = 0.0;
        if (flame > 0.5) {
          float sway = sin(time * 6.0 + vPhase + p.y * 9.0) * 0.025 * (p.y + 0.1);
          vec2 q = vec2((p.x - sway) / (0.11 * (1.0 - smoothstep(-0.1, 0.22, p.y)) + 0.012), (p.y + 0.02) / 0.2);
          core = smoothstep(1.0, 0.4, length(q)) * step(-0.12, p.y);
        } else { core = 0.0; halo *= 0.6; }
        vec3 c = color * halo * vLight + mix(color, vec3(1.0, 0.95, 0.8), 0.6) * core * 1.6;
        gl_FragColor = vec4(c, 1.0);
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
  }));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}

// A small map of the maze: red is soot right above a torch, green is the faint glow each lamp spreads on floor and ceiling.
function glowMap(maze, cell, spots, s) {
  const per = 8, w = maze.width * per, h = maze.height * per;
  const data = new Uint8Array(w * h * 4);
  const radius = s.glowRadius * cell * 0.5;
  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++) {
      const x = (px + 0.5) / per * cell, z = (py + 0.5) / per * cell;
      let glow = 0, soot = 0;
      for (const spot of spots) {
        const vx = x - spot.base.x, vz = z - spot.base.z;
        const d2 = vx * vx + vz * vz;
        if (d2 > radius * radius * 9) continue;
        soot = Math.max(soot, Math.exp(-d2 / 0.5));
        if (vx * spot.normal.x + vz * spot.normal.z > -0.15) glow += Math.exp(-d2 / (radius * radius));
      }
      const i = (py * w + px) * 4;
      data[i] = Math.min(1, soot) * 255;
      data[i + 1] = Math.min(1, glow) * 255;
      data[i + 3] = 255;
    }
  const texture = new THREE.DataTexture(data, w, h);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Shader pieces for surfaces that pick up the faint lamp glow: call inside onBeforeCompile with a vec2 world-xz expression.
export function glowUniforms(lamps) {
  return {
    lGlowMap: { value: lamps.map }, lGlowSize: { value: lamps.size }, lGlowColor: { value: lamps.color }, lGlowLevel: lamps.level,
  };
}
export const GLOW_PARS = 'uniform sampler2D lGlowMap; uniform vec2 lGlowSize; uniform vec3 lGlowColor; uniform float lGlowLevel;';
export const glowFragment = (xz, amount = '1.0') => `totalEmissiveRadiance += lGlowColor * texture2D(lGlowMap, ${xz} / lGlowSize).g * lGlowLevel * ${amount};`;

// Makes the glTF one instanced mesh per part, so dozens of copies cost a handful of draw calls.
function instanced(parts, matrices, own) {
  return parts.map(([geometry, material, local]) => {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    const m = new THREE.Matrix4();
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, local ? m.multiplyMatrices(matrix, local) : matrix));
    mesh.computeBoundingSphere();
    return own(mesh);
  });
}

// Wall torches or glowing crystals from look.lamps. A few real lights jump to the lamps nearest the player;
// the others glow with sprites and a baked glow on floor and ceiling.
export async function createLamps(maze, config, { load = null, graphics }) {
  const lamps = config.look?.lamps;
  if (!lamps || typeof lamps !== 'object') return null;
  const s = { ...STYLES[lamps.style] ?? STYLES.torch, style: lamps.style === 'crystal' ? 'crystal' : 'torch', ...lamps };
  const { cell } = config.size;
  const spots = placeLamps(maze, config.size, s);
  if (!spots.length) return null;
  const group = new THREE.Group();
  const owned = [];
  const own = (thing) => { owned.push(thing); return thing; };
  const crystal = s.style === 'crystal';

  let model = null;
  if (s.model && load) {
    model = await load(s.model).catch((error) => {
      if (!warned.has(s.model)) console.warn(`Lamp model "${s.model}" is missing, so a built-in one is used.`, error?.message ?? error);
      warned.add(s.model);
      return null;
    });
  }
  const glowName = crystal ? 'CrystalGlow' : 'TorchGlow';
  let parts, flameAt;
  if (model) {
    // A sconce's flat back goes against the wall.
    if (!crystal) model.position.z -= new THREE.Box3().setFromObject(model).min.z;
    model.updateMatrixWorld(true);
    parts = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      const glows = [o.material].flat().some((m) => m?.name === glowName || /Glow$/.test(m?.name ?? ''));
      const material = glows ? own([o.material].flat()[0].clone()) : o.material;
      parts.push([o.geometry, material, o.matrixWorld.clone()]);
      if (glows && !flameAt) flameAt = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
    });
    if (!flameAt) {
      const box = new THREE.Box3().setFromObject(model);
      flameAt = crystal ? box.getCenter(new THREE.Vector3()) : box.getCenter(new THREE.Vector3()).setY(box.max.y + 0.08);
    }
    flameAt.multiplyScalar(s.scale);
  } else {
    parts = (crystal ? builtInCrystal(s.color) : builtInTorch()).map(([g, m]) => [own(g), own(m)]);
    flameAt = crystal ? new THREE.Vector3(0, 0.5, 0) : new THREE.Vector3(0, 0.42, 0.24);
  }
  const glowMaterials = parts.map((p) => p[1]).filter((m) => m.emissive && (m.name === glowName || /Glow$/.test(m.name) || !model));
  const matrices = spots.map((spot) => {
    const turn = crystal ? spot.phase : Math.atan2(spot.normal.x, spot.normal.z);
    const scale = s.scale * spot.size;
    const matrix = new THREE.Matrix4().compose(spot.base, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(scale, scale, scale));
    spot.glow = flameAt.clone().multiplyScalar(spot.size).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn).add(spot.base);
    spot.light = crystal ? spot.glow.clone().addScaledVector(spot.normal, 0.7).setY(spot.glow.y + 0.4) : spot.glow.clone().addScaledVector(spot.normal, 0.55).setY(spot.glow.y + 0.1);
    return matrix;
  });
  for (const mesh of instanced(parts, matrices, own)) group.add(mesh);
  const points = glowPoints(spots, s, own);
  group.add(points);

  const map = own(glowMap(maze, cell, spots, s));
  const level = { value: s.glowAmount };
  const color = new THREE.Color(s.color);
  const lights = [];
  let shown = 0;
  let time = 0;
  const flicker = (spot) => {
    const t = time + spot.phase;
    return crystal ? 0.78 + 0.22 * Math.sin(t * 1.3) : 0.84 + 0.08 * Math.sin(t * 7.3) + 0.05 * Math.sin(t * 17.9) + 0.03 * Math.sin(t * 31.1);
  };
  const byDistance = spots.map((spot) => ({ spot, d: 0 }));
  return {
    group,
    spots,
    map,
    size: new THREE.Vector2(maze.width * cell, maze.height * cell),
    color,
    level,
    lights,
    setGraphics(preset) {
      shown = Math.min(spots.length, preset.lamps ?? 2);
      while (lights.length < shown) {
        const light = new THREE.PointLight(color, 0, s.distance, 2);
        light.shadow.bias = -0.004;
        light.shadow.normalBias = 0.05;
        light.shadow.camera.near = 0.1;
        light.shadow.camera.far = s.distance;
        lights.push(light);
        group.add(light);
      }
      lights.forEach((light, i) => { light.visible = i < shown; });
      const shadow = preset.lampShadows ?? 0;
      lights[0].castShadow = shadow > 0;
      if (shadow > 0 && lights[0].shadow.mapSize.x !== shadow) {
        lights[0].shadow.mapSize.set(shadow, shadow);
        lights[0].shadow.map?.dispose();
        lights[0].shadow.map = null;
      }
    },
    update(dt, camera, pixelRatio) {
      time += dt;
      points.material.uniforms.time.value = time;
      points.material.uniforms.pxScale.value = (innerHeight * pixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      const pulse = crystal ? 0.8 + 0.2 * Math.sin(time * 1.3) : 0.95 + 0.05 * Math.sin(time * 9.1) * Math.sin(time * 4.3);
      level.value = s.glowAmount * pulse;
      for (const m of glowMaterials) m.emissiveIntensity = (crystal ? 0.45 : 0.8) * pulse;
      const eye = camera.getWorldPosition(new THREE.Vector3());
      for (const entry of byDistance) entry.d = entry.spot.light.distanceTo(eye);
      byDistance.sort((a, b) => a.d - b.d);
      // A light fades out as the next lamp in line gets as close, so lights never pop when they move to another lamp.
      const cut = byDistance[shown]?.d ?? Infinity;
      for (let i = 0; i < shown; i++) {
        const { spot, d } = byDistance[i];
        lights[i].position.copy(spot.light);
        lights[i].intensity = s.intensity * flicker(spot) * Math.min(1, (cut - d) / 3);
      }
    },
    dispose() {
      group.removeFromParent();
      for (const light of lights) light.dispose();
      for (const thing of owned) thing.dispose();
    },
  };
}
