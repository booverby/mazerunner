import * as THREE from 'three';
import { seeded } from './monsters.js';

function pumpkinTextures() {
  const skin = document.createElement('canvas');
  const face = document.createElement('canvas');
  skin.width = face.width = 256;
  skin.height = face.height = 128;
  const s = skin.getContext('2d');
  s.fillStyle = '#e8791c';
  s.fillRect(0, 0, 256, 128);
  s.fillStyle = 'rgba(120,45,0,.45)';
  for (let x = 0; x < 256; x += 32) s.fillRect(x - 3, 0, 6, 128);
  const f = face.getContext('2d');
  f.fillStyle = '#000';
  f.fillRect(0, 0, 256, 128);
  f.fillStyle = '#fff';
  for (const side of [-1, 1]) {
    f.beginPath();
    f.moveTo(128 + side * 20, 34);
    f.lineTo(128 + side * 8, 58);
    f.lineTo(128 + side * 32, 58);
    f.fill();
  }
  f.beginPath();
  f.moveTo(94, 72);
  for (const [x, y] of [[106, 80], [116, 72], [128, 82], [140, 72], [150, 80], [162, 72], [150, 98], [128, 104], [106, 98]]) f.lineTo(x, y);
  f.fill();
  const make = (canvas) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return [make(skin), make(face)];
}

function graveTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = '#8b8f96';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#3a3d44';
  g.font = 'bold 40px Georgia, serif';
  g.textAlign = 'center';
  g.fillText('RIP', 64, 62);
  g.fillRect(34, 78, 60, 5);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function glowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

const warned = new Set();
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Where model props may stand. Each spot is a floor cell plus an offset towards a hedge, never the corridor centre.
function propSpots(maze, place, blocked) {
  const spots = [];
  for (let z = 0; z < maze.height; z++)
    for (let x = 0; x < maze.width; x++) {
      if (maze.isWall(x, z) || blocked(x, z)) continue;
      const walls = SIDES.filter(([dx, dz]) => maze.isWall(x + dx, z + dz));
      if (place === 'deadend' && walls.length === 3) {
        const [ox, oz] = SIDES.find(([dx, dz]) => !maze.isWall(x + dx, z + dz));
        spots.push({ x, z, dx: -ox, dz: -oz, push: 0.3 });
      } else if (place === 'corner') {
        for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
          if (maze.isWall(x + dx, z) && maze.isWall(x, z + dz)) spots.push({ x, z, dx, dz, push: 0.3, corner: true });
      } else if (place === 'wall') {
        for (const [dx, dz] of walls) spots.push({ x, z, dx, dz, push: 0.36 });
      } else if (place === 'ceiling') {
        const [dx, dz] = walls[0] ?? [0, 0];
        spots.push({ x, z, dx, dz, push: 0.22, hang: true });
      } else if (place === 'open' && walls.length === 0) {
        const diag = [[1, 1], [1, -1], [-1, 1], [-1, -1]].find(([dx, dz]) => maze.isWall(x + dx, z + dz));
        if (diag) spots.push({ x, z, dx: diag[0], dz: diag[1], push: 0.3, corner: true });
      }
    }
  return spots;
}

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Blender props listed in decor.props. Missing files are skipped with one warning.
async function addProps(maze, config, { group, own, rng, used, load, graphics, ceiling, extras }) {
  const { cell } = config.size;
  const list = Array.isArray(config.decor?.props) ? config.decor.props : [];
  const keep = [maze.start, maze.exit, ...maze.keys, ...maze.doors, ...maze.movers, ...maze.hides];
  // The corridor cells on both sides of a see-through hedge hole stay clear, so nothing blocks the view.
  const windows = new Set((maze.holes ?? []).flatMap(({ x, z, axis }) => (axis === 'x' ? [[x - 1, z], [x + 1, z]] : [[x, z - 1], [x, z + 1]]).map(([a, b]) => `${a},${b}`)));
  const blocked = (x, z) => used.has(`${x},${z}`) || windows.has(`${x},${z}`) || keep.some((c) => Math.abs(c.x - x) <= 1 && Math.abs(c.z - z) <= 1);
  const models = await Promise.all(list.map((prop) => (prop.model && load ? load(prop.model).catch((error) => {
    if (!warned.has(prop.model)) console.warn(`Decor model "${prop.model}" is missing, so it is skipped.`, error?.message ?? error);
    warned.add(prop.model);
    return null;
  }) : null)));
  let lightsLeft = graphics?.lights ?? 2;
  let glow = null;
  const lights = [];
  list.forEach((prop, n) => {
    const model = models[n];
    if (!model) return;
    // Small mazes may lack dead ends or open squares; corners and then plain hedge sides take the rest.
    const hangs = prop.place === 'ceiling';
    if (hangs && !ceiling) return;
    const spots = (hangs ? ['ceiling'] : [prop.place ?? 'wall', 'corner', 'wall']).flatMap((place) => shuffle(propSpots(maze, place, blocked), rng));
    let placed = 0;
    for (const spot of spots) {
      if (placed >= (prop.count ?? 1)) break;
      if (used.has(`${spot.x},${spot.z}`)) continue;
      used.add(`${spot.x},${spot.z}`);
      placed++;
      const copy = placed === 1 ? model : model.clone();
      const holder = new THREE.Group().add(copy);
      holder.scale.setScalar((prop.scale ?? 1) * (1 + ((rng() - 0.5) * (prop.scaleVariation ?? 0.15))));
      const facing = Math.atan2(-spot.dx, -spot.dz);
      holder.rotation.y = spot.corner || prop.turn === 'random' ? facing + (rng() - 0.5) * 1.2 : facing;
      holder.position.set((spot.x + 0.5 + spot.dx * spot.push) * cell, 0, (spot.z + 0.5 + spot.dz * spot.push) * cell);
      // Hanging props have their origin at the top and hang from the ceiling just above them.
      if (spot.hang) holder.position.y = ceiling.heightAt(holder.position.x, holder.position.z) + 0.1;
      group.add(holder);
      if (!prop.light) { extras.push(holder); continue; }
      holder.updateMatrixWorld(true);
      let lamp = null;
      holder.traverse((o) => {
        if (!lamp && o.isMesh && [o.material].flat().some((m) => m?.name === (prop.light.material ?? 'LampGlow') || /Glow$/.test(m?.name ?? ''))) lamp = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      });
      if (!lamp) {
        const box = new THREE.Box3().setFromObject(holder);
        lamp = box.getCenter(new THREE.Vector3()).setY(box.max.y - 0.2);
      }
      const color = prop.light.color ?? '#ffb35a';
      if (lightsLeft-- > 0) {
        const light = new THREE.PointLight(color, prop.light.intensity ?? 6, prop.light.distance ?? 8, 2);
        light.position.copy(lamp);
        lights.push(light);
        group.add(light);
      }
      glow ??= own(glowTexture());
      const sprite = new THREE.Sprite(own(new THREE.SpriteMaterial({
        map: glow, color: new THREE.Color(color).multiplyScalar(prop.light.glow ?? 1.1), blending: THREE.AdditiveBlending, depthWrite: false,
      })));
      sprite.scale.setScalar(prop.light.glowSize ?? 1.4);
      sprite.position.copy(lamp);
      group.add(sprite);
    }
  });
  return lights;
}

// Small glowing dots drifting along the hedges, with a slow blink.
function addFireflies(maze, config, { group, own, rng }) {
  const want = Math.max(0, Math.round(config.decor?.fireflies ?? 0));
  if (!want) return null;
  const { cell, wallHeight } = config.size;
  const edges = propSpots(maze, 'wall', () => false);
  if (!edges.length) return null;
  const positions = [];
  const phases = [];
  for (let i = 0; i < want; i++) {
    const e = edges[Math.floor(rng() * edges.length)];
    const along = (rng() - 0.5) * 0.8;
    positions.push((e.x + 0.5 + e.dx * (0.28 + rng() * 0.12) + e.dz * along) * cell, 0.4 + rng() * wallHeight * 0.7,
      (e.z + 0.5 + e.dz * (0.28 + rng() * 0.12) + e.dx * along) * cell);
    phases.push(rng() * 100, 0.6 + rng() * 0.8);
  }
  const geometry = own(new THREE.BufferGeometry());
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('phase', new THREE.Float32BufferAttribute(phases, 2));
  const material = own(new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      time: { value: 0 }, ratio: { value: 1 }, color: { value: new THREE.Color(config.decor?.fireflyColor ?? '#c8ff5a') },
    }]),
    vertexShader: `
      attribute vec2 phase; uniform float time, ratio; varying float vLight;
      #include <fog_pars_vertex>
      void main() {
        float t = time * phase.y + phase.x;
        vec3 p = position + vec3(sin(t * 0.7) * 0.6, sin(t * 1.1) * 0.25, cos(t * 0.5) * 0.6);
        vLight = 0.08 + 0.92 * pow(max(0.0, sin(t * 1.7)), 4.0);
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = ratio * 90.0 / max(1.0, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 color; varying float vLight;
      #include <fog_pars_fragment>
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float core = smoothstep(0.45, 0.0, r) * 3.0 + smoothstep(1.0, 0.2, r) * 0.35;
        gl_FragColor = vec4(color * core * vLight, 1.0);
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
  }));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  group.add(points);
  return { points, material, total: want };
}

// Cartoon props in the corners of floor cells, next to a wall, plus Blender props and fireflies.
// They are only for looks and block nothing.
// avoid: "x,z" cells that are already taken (by lamps). ceiling: lets props with "place": "ceiling" hang.
export async function createDecor(maze, config, { load = null, graphics = null, avoid = [], ceiling = null } = {}) {
  const { cell } = config.size;
  const want = { pumpkins: 0, graves: 0, seed: 1, ...config.decor };
  const group = new THREE.Group();
  const owned = [];
  const own = (thing) => { owned.push(thing); return thing; };
  const total = Math.max(0, Math.round(want.pumpkins)) + Math.max(0, Math.round(want.graves));
  const used = new Set(avoid);
  let flies = null;
  const extras = [];
  const result = {
    group,
    lights: [],
    // Low graphics shows only some of the props that carry no light.
    setGraphics(preset) {
      const share = preset.props ?? 1;
      extras.forEach((prop, i) => { prop.visible = Math.floor((i + 1) * share) > Math.floor(i * share); });
      flies?.points.geometry.setDrawRange(0, Math.round(flies.total * preset.fireflies));
    },
    update(dt, pixelRatio) {
      if (!flies) return;
      flies.material.uniforms.time.value += dt;
      flies.material.uniforms.ratio.value = pixelRatio;
    },
    dispose() {
      group.removeFromParent();
      for (const thing of owned) thing.dispose();
      owned.length = 0;
    },
  };
  const rng = seeded(want.seed * 131 + 7);
  const finish = async () => {
    result.lights = await addProps(maze, config, { group, own, rng, used, load, graphics, ceiling, extras });
    flies = addFireflies(maze, config, { group, own, rng });
    if (graphics) result.setGraphics(graphics);
    return result;
  };
  if (!total) return finish();

  const taken = new Set([maze.start, maze.exit, ...maze.keys, ...maze.doors, ...maze.movers, ...maze.hides].map((c) => `${c.x},${c.z}`));
  const spots = [];
  for (let z = 0; z < maze.height; z++)
    for (let x = 0; x < maze.width; x++) {
      if (maze.isWall(x, z) || taken.has(`${x},${z}`) || used.has(`${x},${z}`)) continue;
      for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        if (maze.isWall(x + dx, z) && maze.isWall(x, z + dz)) spots.push({ x, z, dx, dz });
      }
    }
  shuffle(spots, rng);

  const [skin, face] = pumpkinTextures().map(own);
  const pumpkinMat = own(new THREE.MeshStandardMaterial({ map: skin, roughness: 0.6, emissive: '#ffb020', emissiveMap: face, emissiveIntensity: 2.2 }));
  const pumpkinGeo = own(new THREE.SphereGeometry(0.36, 20, 14));
  const stemGeo = own(new THREE.CylinderGeometry(0.04, 0.06, 0.14, 6));
  const stemMat = own(new THREE.MeshStandardMaterial({ color: '#3c5a1e', roughness: 0.9 }));
  const graveMat = own(new THREE.MeshStandardMaterial({ map: own(graveTexture()), roughness: 0.95 }));
  const slabGeo = own(new THREE.BoxGeometry(0.62, 0.7, 0.14).translate(0, 0.35, 0));
  const capGeo = own(new THREE.CylinderGeometry(0.31, 0.31, 0.14, 16, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0.7, 0));

  spots.slice(0, total).forEach((spot, i) => {
    const prop = new THREE.Group();
    const size = 0.8 + rng() * 0.5;
    if (i < want.pumpkins) {
      const body = new THREE.Mesh(pumpkinGeo, pumpkinMat);
      body.scale.set(1, 0.8, 1);
      body.position.y = 0.29;
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = 0.62;
      prop.add(body, stem);
      // The carved face sits on the +x side of the ball; turn it towards the middle of the cell.
      prop.rotation.y = Math.atan2(spot.dz, -spot.dx) + (rng() - 0.5) * 0.5;
    } else {
      prop.add(new THREE.Mesh(slabGeo, graveMat), new THREE.Mesh(capGeo, graveMat));
      prop.rotation.set((rng() - 0.5) * 0.16, Math.atan2(-spot.dx, -spot.dz) + (rng() - 0.5) * 0.4, (rng() - 0.5) * 0.22);
    }
    prop.scale.setScalar(size);
    prop.position.set((spot.x + 0.5 + spot.dx * 0.33) * cell, 0, (spot.z + 0.5 + spot.dz * 0.33) * cell);
    group.add(prop);
    extras.push(prop);
    used.add(`${spot.x},${spot.z}`);
  });
  return finish();
}
