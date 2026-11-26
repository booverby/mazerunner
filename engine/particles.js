import * as THREE from 'three';
import { seeded } from './monsters.js';

// mode 0 dust: drifts in place. 1 grit: now and then a grain drops from the ceiling. 2 snow: falls slowly and twinkles.
// Each speck brightens near lamps and inside the flashlight beam.
function specks(mode, count, open, cell, top, rng, s, glow) {
  const positions = [], extra = [];
  for (let i = 0; i < count; i++) {
    const [x, z] = open[Math.floor(rng() * open.length)];
    const px = (x + 0.1 + rng() * 0.8) * cell, pz = (z + 0.1 + rng() * 0.8) * cell;
    const roof = top(px, pz) - 0.15;
    positions.push(px, mode === 0 ? 0.2 + rng() * (roof - 0.4) : roof, pz);
    extra.push(rng() * 100, 0.5 + rng(), roof);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('extra', new THREE.Float32BufferAttribute(extra, 3));
  const color = [s.dustColor ?? '#ffd9a8', s.gritColor ?? '#c9b49a', s.snowColor ?? '#e8f6ff'][mode];
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      time: { value: 0 }, ratio: { value: 1 }, color: { value: new THREE.Color(color) }, camDir: { value: new THREE.Vector3() },
      base: { value: [s.dustLight ?? 0.08, 0.15, s.snowLight ?? 0.35][mode] }, glowMap: { value: glow?.map ?? null }, glowSize: { value: glow?.size ?? new THREE.Vector2(1, 1) },
      hasGlow: { value: glow ? 1 : 0 },
    }]),
    vertexShader: `
      attribute vec3 extra; uniform float time, ratio, base, hasGlow; uniform vec3 camDir; uniform sampler2D glowMap; uniform vec2 glowSize;
      varying float vLight;
      #include <fog_pars_vertex>
      void main() {
        float t = time * extra.y + extra.x;
        vec3 p = position;
        float size = 1.0;
        vLight = 1.0;
        ${mode === 0 ? `p += vec3(sin(t * 0.21) * 0.5, sin(t * 0.13) * 0.3, cos(t * 0.17) * 0.5);` : ''}
        ${mode === 1 ? `float u = mod(time + extra.x, 5.0 + extra.y * 6.0);
          p.y = extra.z - 4.9 * u * u;
          vLight = step(u, 1.2) * step(0.05, p.y);
          size = 0.8;` : ''}
        ${mode === 2 ? `float fall = mod(time * 0.25 * extra.y + extra.x, extra.z);
          p.y = extra.z - fall;
          p.xz += vec2(sin(t * 0.7), cos(t * 0.5)) * 0.35;
          vLight = smoothstep(0.0, 0.4, fall) * smoothstep(0.0, 0.3, p.y) * (0.6 + 0.4 * sin(t * 3.0));` : ''}
        vec3 toP = p - cameraPosition;
        float dist = length(toP);
        float beam = smoothstep(0.9, 0.97, dot(toP / dist, camDir)) * smoothstep(12.0, 2.0, dist);
        float lamp = hasGlow > 0.5 ? texture2D(glowMap, p.xz / glowSize).g * 2.5 : 0.0;
        vLight *= base + lamp + beam * 1.6;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = ratio * size * ${mode === 2 ? '60.0' : '28.0'} / max(0.5, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 color; varying float vLight;
      #include <fog_pars_fragment>
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(color * vLight * smoothstep(1.0, 0.1, r), 1.0);
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return { points, total: count };
}

// A ghostly ribbon drifting back and forth along a winding stretch of corridor.
function wisp(maze, open, cell, rng, material) {
  const isOpen = (x, z) => x >= 0 && z >= 0 && x < maze.width && z < maze.height && !maze.isWall(x, z);
  let [x, z] = open[Math.floor(rng() * open.length)];
  const path = [[x, z]];
  let last = null;
  for (let i = 0; i < 14; i++) {
    const options = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => isOpen(x + dx, z + dz) && !(last && dx === -last[0] && dz === -last[1]));
    if (!options.length) break;
    const pick = options[Math.floor(rng() * options.length)];
    x += pick[0]; z += pick[1]; last = pick;
    path.push([x, z]);
  }
  if (path.length < 3) return null;
  const curve = new THREE.CatmullRomCurve3(path.map(([px, pz]) => new THREE.Vector3((px + 0.5) * cell, 0.9 + rng() * 0.8, (pz + 0.5) * cell)));
  const length = curve.getLength();
  const S = 28;
  const geometry = new THREE.BufferGeometry();
  const uv = [], index = [];
  for (let i = 0; i <= S; i++) uv.push(i / S, 0, i / S, 1);
  for (let i = 0; i < S; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((S + 1) * 6), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  const speed = 0.8 + rng() * 0.6, phase = rng() * 100, tail = 2.8 + rng() * 1.5;
  const p = new THREE.Vector3(), tangent = new THREE.Vector3(), side = new THREE.Vector3(), view = new THREE.Vector3();
  const bounce = (s) => { const m = s % (2 * length); return m < length ? m : 2 * length - m; };
  return {
    mesh,
    update(time, eye) {
      const head = time * speed + phase;
      const at = geometry.attributes.position;
      for (let i = 0; i <= S; i++) {
        const s = bounce(Math.max(0, head - (i / S) * tail));
        const u = Math.min(0.9999, s / length);
        curve.getPointAt(u, p);
        curve.getTangentAt(u, tangent);
        p.y += Math.sin(time * 1.7 + i * 0.35 + phase) * 0.18;
        side.crossVectors(tangent, view.subVectors(eye, p)).normalize();
        const w = 0.42 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.15 + i / S)), 0.8) * (1.15 - i / S) * (0.85 + 0.15 * Math.sin(time * 3 + i));
        at.setXYZ(i * 2, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
        at.setXYZ(i * 2 + 1, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
      }
      at.needsUpdate = true;
    },
    dispose() { geometry.dispose(); },
  };
}

// Air for underground levels from look.particles: { dust, grit, snow, wisps } counts, scaled by the graphics level.
export function createParticles(maze, config, { ceiling = null, lamps = null, graphics }) {
  const s = config.look?.particles;
  if (!s || typeof s !== 'object') return null;
  const { cell, wallHeight } = config.size;
  const open = [];
  for (let z = 0; z < maze.height; z++) for (let x = 0; x < maze.width; x++) if (!maze.isWall(x, z)) open.push([x, z]);
  if (!open.length) return null;
  const rng = seeded((s.seed ?? 5) * 53 + 11);
  const top = ceiling ? ceiling.heightAt : () => wallHeight * 1.2;
  const group = new THREE.Group();
  const clouds = ['dust', 'grit', 'snow'].map((name, mode) => (s[name] > 0 ? specks(mode, Math.round(s[name]), open, cell, top, rng, s, lamps) : null)).filter(Boolean);
  for (const c of clouds) group.add(c.points);
  const wispMaterial = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, color: { value: new THREE.Color(s.wispColor ?? '#9fffe0') }, strength: { value: s.wispLight ?? 0.9 } }]),
    vertexShader: `
      varying vec2 vUv;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 color; uniform float time, strength; varying vec2 vUv;
      #include <fog_pars_fragment>
      void main() {
        float across = sin(3.14159 * vUv.y);
        float along = pow(1.0 - vUv.x, 1.4) * smoothstep(0.0, 0.08, vUv.x);
        float streak = 0.65 + 0.35 * sin(vUv.x * 24.0 - time * 5.0 + vUv.y * 3.0);
        float head = smoothstep(0.25, 0.0, vUv.x) * across * 0.8;
        gl_FragColor = vec4(color * (across * across * along * streak + head) * strength, 1.0);
        #include <fog_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true,
  });
  const wisps = [];
  for (let i = 0; i < Math.round(s.wisps ?? 0); i++) {
    const w = wisp(maze, open, cell, rng, wispMaterial);
    if (w) { wisps.push(w); group.add(w.mesh); }
  }
  let time = 0;
  const eye = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const result = {
    group,
    setGraphics(preset) {
      for (const c of clouds) c.points.geometry.setDrawRange(0, Math.round(c.total * preset.particles));
      wisps.forEach((w, i) => { w.mesh.visible = i < Math.max(1, Math.round(wisps.length * preset.particles)); });
    },
    update(dt, camera, pixelRatio) {
      time += dt;
      camera.getWorldPosition(eye);
      camera.getWorldDirection(dir);
      for (const c of clouds) {
        const u = c.points.material.uniforms;
        u.time.value = time;
        u.ratio.value = pixelRatio;
        u.camDir.value.copy(dir);
      }
      wispMaterial.uniforms.time.value = time;
      for (const w of wisps) if (w.mesh.visible) w.update(time, eye);
    },
    dispose() {
      group.removeFromParent();
      for (const c of clouds) { c.points.geometry.dispose(); c.points.material.dispose(); }
      for (const w of wisps) w.dispose();
      wispMaterial.dispose();
    },
  };
  result.setGraphics(graphics);
  return result;
}
