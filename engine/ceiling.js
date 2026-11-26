import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from './monsters.js';
import { GLOW_PARS, glowFragment, glowUniforms } from './lamps.js';

const STYLES = {
  vault: { color: '#5a524b', rise: 1.6, ribs: true, ribColor: '#4a433d', textureScale: 0.5, bump: 1.2, detail: 8 },
  cave: { color: '#b4c8d8', rise: 1.2, lumps: 0.6, stalactites: 110, icicles: 220, rockColor: '#7f94a8', iceColor: '#cfefff', textureScale: 0.18, bump: 0.5, detail: 8 },
};
const textureCache = new Map();

function noise2(seed) {
  const rng = seeded(seed);
  const table = Array.from({ length: 256 }, () => rng());
  const at = (x, z) => table[(((x * 73856093) ^ (z * 19349663)) >>> 0) % 256];
  const smooth = (t) => t * t * (3 - 2 * t);
  const value = (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z), fx = smooth(x - ix), fz = smooth(z - iz);
    const a = at(ix, iz) + (at(ix + 1, iz) - at(ix, iz)) * fx;
    const b = at(ix, iz + 1) + (at(ix + 1, iz + 1) - at(ix, iz + 1)) * fx;
    return a + (b - a) * fz;
  };
  return (x, z) => value(x, z) * 0.6 + value(x * 2.1 + 5.3, z * 2.1 + 1.7) * 0.3 + value(x * 4.3, z * 4.3) * 0.1;
}

// Stone blocks in rows with mortar (vault), or frosted rock with cracks (cave). Colour is drawn grey; the material tints it.
function paint(style, size) {
  const key = `${style}:${size}`;
  if (textureCache.has(key)) return textureCache.get(key);
  const rng = seeded(style === 'vault' ? 61 : 67);
  const make = () => Object.assign(document.createElement('canvas'), { width: size, height: size });
  const color = make(), height = make();
  const c = color.getContext('2d'), h = height.getContext('2d');
  const k = size / 512;
  if (style === 'vault') {
    c.fillStyle = '#3a3836'; c.fillRect(0, 0, size, size);
    h.fillStyle = '#202020'; h.fillRect(0, 0, size, size);
    const rows = 5, rowH = size / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rng() * 80 * k;
      while (x < size) {
        const w = (90 + rng() * 90) * k, g = 3 * k;
        const tone = 150 + rng() * 70;
        for (const dx of [0, -size, size]) {
          c.fillStyle = `rgb(${tone},${tone * 0.97},${tone * 0.93})`;
          c.fillRect(x + dx + g, r * rowH + g, w - g * 2, rowH - g * 2);
          const grad = h.createLinearGradient(0, r * rowH, 0, (r + 1) * rowH);
          grad.addColorStop(0, '#9a9a9a'); grad.addColorStop(0.15, '#d8d8d8'); grad.addColorStop(0.85, '#c8c8c8'); grad.addColorStop(1, '#8a8a8a');
          h.fillStyle = grad;
          h.fillRect(x + dx + g, r * rowH + g, w - g * 2, rowH - g * 2);
        }
        x += w;
      }
    }
  } else return paintRockIce(size, rng, key);
  for (let i = 0; i < 260; i++) {
    const x = rng() * size, y = rng() * size, r = (8 + rng() * 50) * k, light = rng() < 0.5;
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
      const px = x + dx, py = y + dy;
      if (px < -r || py < -r || px > size + r || py > size + r) continue;
      const g = c.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, light ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.16)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(px - r, py - r, r * 2, r * 2);
      const hg = h.createRadialGradient(px, py, 0, px, py, r);
      hg.addColorStop(0, light ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.14)'); hg.addColorStop(1, 'rgba(0,0,0,0)');
      h.fillStyle = hg; h.fillRect(px - r, py - r, r * 2, r * 2);
    }
  }
  c.lineCap = h.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    let x = rng() * size, y = rng() * size, a = rng() * Math.PI * 2;
    c.strokeStyle = 'rgba(20,16,12,.55)'; c.lineWidth = 1.5 * k;
    h.strokeStyle = 'rgba(0,0,0,.7)'; h.lineWidth = 2 * k;
    c.beginPath(); h.beginPath(); c.moveTo(x, y); h.moveTo(x, y);
    for (let s = 0; s < 8; s++) {
      a += (rng() - 0.5) * 1.2; x += Math.cos(a) * 14 * k; y += Math.sin(a) * 14 * k;
      c.lineTo(x, y); h.lineTo(x, y);
    }
    c.stroke(); h.stroke();
  }
  const pixels = c.getImageData(0, 0, size, size);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const n = (rng() - 0.5) * 18;
    pixels.data[i] += n; pixels.data[i + 1] += n; pixels.data[i + 2] += n;
  }
  c.putImageData(pixels, 0, 0);
  return store(key, color, height);
}

function store(key, color, height) {
  const wrap = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const pair = [wrap(color, true), wrap(height)];
  textureCache.set(key, pair);
  return pair;
}

// Dark rock in big soft lumps, crusted with patches of white and pale blue ice on the bulges.
function paintRockIce(size, rng, key) {
  const make = () => Object.assign(document.createElement('canvas'), { width: size, height: size });
  const color = make(), height = make();
  const c = color.getContext('2d'), h = height.getContext('2d');
  const k = size / 512;
  c.fillStyle = '#5c6670'; c.fillRect(0, 0, size, size);
  h.fillStyle = '#707070'; h.fillRect(0, 0, size, size);
  const blob = (g, x, y, r, inner) => {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
      const px = x + dx, py = y + dy;
      if (px < -r || py < -r || px > size + r || py > size + r) continue;
      const grad = g.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, inner); grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad; g.fillRect(px - r, py - r, r * 2, r * 2);
    }
  };
  for (let i = 0; i < 70; i++) {
    const x = rng() * size, y = rng() * size, r = (50 + rng() * 120) * k, up = rng() < 0.5;
    blob(h, x, y, r, up ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.35)');
    blob(c, x, y, r, up ? 'rgba(150,170,190,.25)' : 'rgba(10,15,25,.35)');
  }
  for (let i = 0; i < 90; i++) {
    const x = rng() * size, y = rng() * size, r = (12 + rng() * 45) * k;
    blob(c, x, y, r, rng() < 0.6 ? 'rgba(235,246,255,.55)' : 'rgba(170,215,245,.45)');
    blob(h, x, y, r, 'rgba(255,255,255,.12)');
  }
  const pixels = c.getImageData(0, 0, size, size);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const n = (rng() - 0.5) * 8;
    pixels.data[i] += n; pixels.data[i + 1] += n; pixels.data[i + 2] += n;
  }
  c.putImageData(pixels, 0, 0);
  return store(key, color, height);
}

// Stone or rock texture laid on from three sides by world position, with a bump from the height texture.
function ceilingMaterial(s, color, lamps, textureSize, extra = {}) {
  const [map, bump] = paint(s.style, textureSize);
  const material = new THREE.MeshStandardMaterial({ color, roughness: s.style === 'cave' ? 0.35 : 0.95, metalness: 0, ...extra });
  const uniforms = { cMap: { value: map }, cBumpMap: { value: bump }, cScale: { value: s.textureScale }, cBump: { value: s.bump }, cSoot: { value: s.soot ?? 0.75 }, cBounce: { value: s.bounce ?? (s.style === 'vault' ? 0.8 : 0.1) }, ...(lamps ? glowUniforms(lamps) : {}) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCPos; varying vec3 vCNrm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 cWorld = vec4(transformed, 1.0);
        vec3 cNormal = normal;
        #ifdef USE_INSTANCING
          cWorld = instanceMatrix * cWorld;
          cNormal = mat3(instanceMatrix) * cNormal;
        #endif
        vCPos = (modelMatrix * cWorld).xyz; vCNrm = normalize(mat3(modelMatrix) * cNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vCPos; varying vec3 vCNrm; uniform sampler2D cMap, cBumpMap; uniform float cScale, cBump, cSoot, cBounce;
        ${lamps ? GLOW_PARS : ''}
        vec3 cW; vec3 cP;
        float cHeight(vec3 p) { return texture2D(cBumpMap, p.zy).r * cW.x + texture2D(cBumpMap, p.xz).r * cW.y + texture2D(cBumpMap, p.xy).r * cW.z; }
        vec3 cPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float fd) {
          vec3 sx = dFdx(surf_pos), sy = dFdy(surf_pos);
          vec3 r1 = cross(sy, surf_norm), r2 = cross(surf_norm, sx);
          float det = dot(sx, r1) * fd;
          vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
          return normalize(abs(det) * surf_norm - grad);
        }`)
      .replace('#include <map_fragment>', `
        cW = pow(abs(vCNrm), vec3(4.0)); cW /= cW.x + cW.y + cW.z;
        cP = vCPos * cScale;
        vec3 cTex = texture2D(cMap, cP.zy).rgb * cW.x + texture2D(cMap, cP.xz).rgb * cW.y + texture2D(cMap, cP.xy).rgb * cW.z;
        diffuseColor.rgb *= cTex * 1.6;
        ${lamps ? 'diffuseColor.rgb *= 1.0 - cSoot * texture2D(lGlowMap, vCPos.xz / lGlowSize).r;' : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float cH = cHeight(cP);
        normal = cPerturb(-vViewPosition, normal, vec2(dFdx(cH), dFdy(cH)) * cBump, faceDirection);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * cBounce * 0.1;
        ${lamps ? glowFragment('vCPos.xz', (s.glow ?? (s.style === 'vault' ? 2.2 : 0.5)).toFixed(2)) : ''}`);
  };
  material.customProgramCacheKey = () => `maze-ceiling-${s.style}-${Boolean(lamps)}`;
  return material;
}

// A ceiling over the whole maze: a stone barrel vault over each corridor that springs from the wall tops
// (style "vault"), or high icy rock above the tallest wall with stalactites and icicles (style "cave").
// wallTop(x, z) gives each wall cell's real top so the vault meets every wall without gaps.
export function buildCeiling(maze, size, ceiling, { heightVariation = 0, lamps = null, graphics, wallTop = null }) {
  const style = ceiling.style === 'cave' ? 'cave' : 'vault';
  const s = { ...STYLES[style], ...ceiling, style };
  const { cell, wallHeight: H } = size;
  const W = maze.width, D = maze.height;
  const tallest = H * (1 + Math.min(Math.max(heightVariation, 0), 0.6)) + 0.15;
  // The vault springs at one height everywhere, so every arch matches; taller walls simply run up into it.
  const base = style === 'vault' ? s.spring ?? H - 0.2 : Math.max(s.height ?? 0, tallest + 0.25);
  const inside = (x, z) => x >= 0 && z >= 0 && x < W && z < D;
  const solid = (x, z) => !inside(x, z) || (maze.isWall(x, z) && !maze.isLow?.(x, z));
  const half = cell / 2;
  // Distance to the nearest wall, and the wall tops nearby blended smoothly so the vault has no seams.
  const near = (px, pz) => {
    const cx = Math.floor(px / cell), cz = Math.floor(pz / cell);
    let best = cell, sum = 0, weight = 0;
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx, z = cz + dz;
        if (!solid(x, z)) continue;
        const d = Math.hypot(Math.max(x * cell - px, 0, px - (x + 1) * cell), Math.max(z * cell - pz, 0, pz - (z + 1) * cell));
        best = Math.min(best, d);
        const w = 1 / (d + 0.25) ** 4;
        sum += w * (inside(x, z) && wallTop ? wallTop(x, z) ?? tallest : tallest);
        weight += w;
      }
    return [Math.min(1, best / half), weight ? sum / weight : tallest];
  };
  const lumpy = noise2((s.seed ?? 3) * 31 + 7);
  const arch = (t) => Math.sqrt(1 - (1 - t) * (1 - t));
  // A barrel vault runs along every open direction of a cell, shaped only by the walls beside it (also beside the
  // cells it runs into), so dead ends get a flat stone end (lunette) and crossings get groins where barrels meet.
  const barrel = (px, pz, cx, cz, ax, az) => {
    if (solid(cx + ax, cz + az) && solid(cx - ax, cz - az)) return -1;
    let gap = half;
    for (const step of [0, 1, -1]) {
      const x = cx + ax * step, z = cz + az * step;
      if (step && solid(x, z)) continue;
      for (const side of [1, -1]) {
        if (!solid(x + az * side, z + ax * side)) continue;
        gap = Math.min(gap, ax ? (side > 0 ? (cz + 1) * cell - pz : pz - cz * cell) : (side > 0 ? (cx + 1) * cell - px : px - cx * cell));
      }
    }
    return arch(Math.max(0, gap) / half);
  };
  const heightAt = (px, pz) => {
    const [open, top] = near(px, pz);
    if (style === 'vault') {
      const cx = Math.floor(px / cell), cz = Math.floor(pz / cell);
      if (solid(cx, cz)) return base;
      const best = Math.max(barrel(px, pz, cx, cz, 1, 0), barrel(px, pz, cx, cz, 0, 1));
      return base + s.rise * (best >= 0 ? best : arch(open));
    }
    return base + s.rise * THREE.MathUtils.smoothstep(open, 0, 1) + s.lumps * lumpy(px * 0.4, pz * 0.4) * (0.3 + 0.7 * open);
  };

  const owned = [];
  const own = (thing) => { owned.push(thing); return thing; };
  let detail = 0;
  let geometry = null;
  const shape = (preset) => {
    const per = Math.max(3, Math.round(s.detail * (preset?.ceiling ?? 1)));
    if (per === detail) return;
    detail = per;
    geometry?.dispose();
    geometry = new THREE.PlaneGeometry((W + 2) * cell, (D + 2) * cell, (W + 2) * per, (D + 2) * per).rotateX(Math.PI / 2);
    geometry.translate(W * cell / 2, 0, D * cell / 2);
    const at = geometry.attributes.position;
    for (let i = 0; i < at.count; i++) at.setY(i, heightAt(at.getX(i), at.getZ(i)));
    geometry.computeVertexNormals();
    if (mesh) mesh.geometry = geometry;
  };
  let mesh = null;
  shape(graphics);
  const textureSize = Math.min(1024, graphics?.ground ?? 512);
  const material = own(ceilingMaterial(s, s.color, lamps, textureSize));
  mesh = new THREE.Mesh(geometry, material);
  mesh.name = `ceiling-${style}`;
  mesh.receiveShadow = true;
  const group = new THREE.Group().add(mesh);
  group.name = 'ceiling';
  const rng = seeded((s.seed ?? 3) * 17 + 1);
  const thinned = [];

  // Where a wall is lower than the springing line, a stone face fills the gap between its top and the vault.
  if (style === 'vault' && wallTop) {
    const pos = [], nrm = [];
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++) {
        const top = wallTop(x, z);
        if (!solid(x, z) || top === undefined || top > base + 0.05) continue;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (solid(x + dx, z + dz)) continue;
          const fx = (x + 0.5 + dx * 0.49) * cell, fz = (z + 0.5 + dz * 0.49) * cell;
          const ax = dz * half, az = -dx * half, lo = top - 0.3, hi = base + 0.15;
          const a = [fx - ax, lo, fz - az], b = [fx + ax, lo, fz + az], c = [fx + ax, hi, fz + az], d = [fx - ax, hi, fz - az];
          const quad = [a, b, c, a, c, d];
          for (const p of quad) { pos.push(...p); nrm.push(dx, 0, dz); }
        }
      }
    if (pos.length) {
      const faces = own(new THREE.BufferGeometry());
      faces.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      faces.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      const fill = new THREE.Mesh(faces, material);
      fill.name = 'ceiling-lunette';
      fill.receiveShadow = true;
      group.add(fill);
    }
  }

  if (style === 'vault' && s.ribs) {
    const spots = [];
    for (let z = 0; z < D; z++)
      for (let x = 0; x < W; x++) {
        if (solid(x, z)) continue;
        if (solid(x - 1, z) && solid(x + 1, z)) spots.push([x, z, 0]);
        else if (solid(x, z - 1) && solid(x, z + 1)) spots.push([x, z, Math.PI / 2]);
      }
    if (spots.length) {
      const rib = own(new THREE.TorusGeometry(half, 0.16, 6, 20, Math.PI).scale(1, 1, 1.4));
      const ribs = own(new THREE.InstancedMesh(rib, own(ceilingMaterial(s, s.ribColor, lamps, textureSize)), spots.length));
      const m = new THREE.Matrix4();
      spots.forEach(([x, z, turn], i) => ribs.setMatrixAt(i, m.compose(
        new THREE.Vector3((x + 0.5) * cell, base, (z + 0.5) * cell),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn),
        new THREE.Vector3(1, s.rise / half, 1),
      )));
      ribs.computeBoundingSphere();
      ribs.name = 'ceiling-ribs';
      group.add(ribs);
    }
  }

  if (style === 'cave') {
    const hanging = (count, makeGeometry, color, extra, place) => {
      if (!(count > 0)) return;
      const shape = own(makeGeometry());
      const mesh = own(new THREE.InstancedMesh(shape, own(ceilingMaterial(s, color, lamps, textureSize, extra)), count));
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), y = new THREE.Vector3(0, 1, 0);
      let n = 0;
      for (let tries = 0; n < count && tries < count * 20; tries++) {
        const spot = place();
        if (!spot) continue;
        const top = heightAt(spot.x, spot.z);
        const length = Math.min(spot.length, top - 2.45);
        if (length < 0.2) continue;
        mesh.setMatrixAt(n++, m.compose(new THREE.Vector3(spot.x, top + 0.05, spot.z), q.setFromAxisAngle(y, rng() * 6.28), new THREE.Vector3(spot.width, length, spot.width)));
      }
      mesh.count = n;
      mesh.computeBoundingSphere();
      thinned.push([mesh, n]);
      mesh.name = `ceiling-${color === s.iceColor ? 'icicles' : 'stalactites'}`;
      group.add(mesh);
    };
    const cone = (sides, rough) => () => {
      const g = new THREE.ConeGeometry(1, 1, sides, 4).rotateX(Math.PI).translate(0, -0.5, 0);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const k = 1 + (rng() - 0.5) * rough;
        p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k);
      }
      g.computeVertexNormals();
      return g;
    };
    const open = [];
    for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) if (!solid(x, z)) open.push([x, z]);
    const anywhere = (spread, length, width) => () => {
      const [x, z] = open[Math.floor(rng() * open.length)];
      return { x: (x + 0.5 + (rng() - 0.5) * spread) * cell, z: (z + 0.5 + (rng() - 0.5) * spread) * cell, length: length[0] + rng() * rng() * length[1], width: width[0] + rng() * width[1] };
    };
    // Icicles hang in rows along the top edges of the walls.
    const alongWalls = () => {
      const [x, z] = open[Math.floor(rng() * open.length)];
      const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => solid(x + dx, z + dz));
      if (!sides.length) return null;
      const [dx, dz] = sides[Math.floor(rng() * sides.length)];
      const along = (rng() - 0.5) * 0.9, out = 0.36 + rng() * 0.08;
      return { x: (x + 0.5 + dx * out + dz * along) * cell, z: (z + 0.5 + dz * out + dx * along) * cell, length: 0.25 + rng() * rng() * 1.1, width: 0.03 + rng() * 0.05 };
    };
    hanging(Math.round(s.stalactites), cone(7, 0.5), s.rockColor, {}, anywhere(0.9, [0.4, 1.4], [0.12, 0.22]));
    hanging(Math.round(s.icicles), cone(5, 0.25), s.iceColor, { roughness: 0.08, emissive: new THREE.Color(s.iceColor).multiplyScalar(0.04) }, alongWalls);
  }

  return {
    group,
    base,
    heightAt,
    // Low graphics: a coarser ceiling and fewer stalactites and icicles.
    setGraphics(preset) {
      shape(preset);
      for (const [hanging, n] of thinned) hanging.count = Math.round(n * Math.max(0.4, preset.particles ?? 1));
    },
    dispose() {
      group.removeFromParent();
      geometry.dispose();
      for (const thing of owned) thing.dispose();
    },
  };
}
