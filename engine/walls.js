import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { placeHoles } from './maze.js';
import { hash3, dataTexture, surfaceTextures, maskTexture, cryptBlockAt, CRYPT_MORTAR } from './textures.js';

const DEFAULTS = {
  color: '#3f7a35',
  roughness: 0.9,
  metalness: 0,
  opacity: 1,
  roundness: 0.7,
  bumpiness: 0.12,
  colorVariation: 0.25,
  seed: 1,
  detail: 10,
  heightVariation: 0,
  crumble: 0,
  lowHeight: 1.15,
  minHeight: 2.2,
  pattern: 'none',
  patternScale: 0.5,
  patternStrength: 0.6,
  gloss: 0,
  glossRoughness: 0.08,
  saturation: 1,
  normalStrength: 1,
  depthShade: 0.55,
  fringe: 1,
  fringeSize: 0.5,
  holeShade: 0.6,
  textureSize: 512,
  holes: null,
  moss: 0.4,
  mossColor: '#3b4a24',
  grime: 0.4,
  damp: 0.4,
  looseBlocks: 0.5,
  snow: 0.6,
  icicles: 1,
  icicleSize: 0.5,
  depth: 0.6,
  depthColor: '#1f4f86',
  rim: 0.5,
  clearcoat: 0.4,
  paneOpacity: 0.4,
};

const SURFACES = ['hedge', 'crypt', 'glacier'];
const HUE = { hedge: [0.7, 0.2, -0.8], crypt: [0.25, 0.05, -0.2], glacier: [-0.5, -0.1, 0.4] };

const TILE = 256;
const patternCache = new Map();
const hedgeCache = new Map();

// Leaf colours are stored as half of a multiplier on the wall colour, so the wall colour stays the average leaf.
const LEAF_TONES = [[0.78, 0.86, 0.74], [1, 1, 0.98], [1.16, 1.12, 0.82], [0.88, 1, 1.08], [0.7, 0.78, 0.72]];
const TIP_TONE = [1.45, 1.45, 1.1];

function leafPath(g) {
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(0.45, 1.05, 1, 0);
  g.quadraticCurveTo(0.45, -1.05, 0, 0);
}

function toneStyle(t, k = 1) {
  return `rgb(${t.map((v) => Math.round(Math.min(1, v * k * 0.5) * 255)).join(',')})`;
}

// Draws many overlapping leaves into a colour canvas and a height canvas, wrapping at the edges so it tiles.
function drawLeaves(size, count, rnd, colourCtx, heightCtx, { minLen, maxLen, twigs = 0 }) {
  for (let i = 0; i < twigs; i++) {
    let x = rnd() * size, y = rnd() * size, a = rnd() * Math.PI * 2;
    const pts = [[x, y]];
    for (let k = 0; k < 5; k++) { a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * size * 0.06; y += Math.sin(a) * size * 0.06; pts.push([x, y]); }
    const w = size * (0.003 + rnd() * 0.004);
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      colourCtx.setTransform(1, 0, 0, 1, ox, oy);
      colourCtx.strokeStyle = toneStyle([0.42, 0.34, 0.24]);
      colourCtx.lineWidth = w;
      colourCtx.beginPath();
      pts.forEach(([px, py], k) => (k ? colourCtx.lineTo(px, py) : colourCtx.moveTo(px, py)));
      colourCtx.stroke();
    }
  }
  for (let i = 0; i < count; i++) {
    const x = rnd() * size, y = rnd() * size, a = rnd() * Math.PI * 2;
    const L = minLen + rnd() * (maxLen - minLen), W = L * (0.36 + rnd() * 0.14);
    const tone = LEAF_TONES[Math.floor(rnd() * LEAF_TONES.length)];
    const k = 0.85 + rnd() * 0.3, tip = rnd() < 0.18;
    const h = 0.3 + 0.6 * (i / count);
    const c = Math.cos(a), s = Math.sin(a);
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      const px = x + ox, py = y + oy;
      if (px < -L || py < -L || px > size + L || py > size + L) continue;
      colourCtx.setTransform(L * c, L * s, -W * s, W * c, px, py);
      const grad = colourCtx.createLinearGradient(0, 0, 1, 0);
      grad.addColorStop(0, toneStyle(tone, k * 0.62));
      grad.addColorStop(0.55, toneStyle(tone, k));
      grad.addColorStop(1, tip ? toneStyle(TIP_TONE, k) : toneStyle(tone, k * 1.08));
      colourCtx.fillStyle = grad;
      leafPath(colourCtx);
      colourCtx.fill();
      colourCtx.strokeStyle = toneStyle(tone, k * 0.7);
      colourCtx.lineWidth = 0.05;
      colourCtx.beginPath();
      colourCtx.moveTo(0.05, 0);
      colourCtx.lineTo(0.9, 0);
      colourCtx.stroke();
      if (!heightCtx) continue;
      heightCtx.setTransform(L * c, L * s, -W * s, W * c, px, py);
      const dome = heightCtx.createRadialGradient(0.5, 0, 0, 0.5, 0, 0.6);
      dome.addColorStop(0, `rgb(${Math.round(Math.min(1, h + 0.1) * 255)},0,0)`);
      dome.addColorStop(1, `rgb(${Math.round(h * 0.75 * 255)},0,0)`);
      heightCtx.fillStyle = dome;
      leafPath(heightCtx);
      heightCtx.fill();
    }
  }
  colourCtx.setTransform(1, 0, 0, 1, 0, 0);
  heightCtx?.setTransform(1, 0, 0, 1, 0, 0);
}

// A tiling hedge surface: colour (alpha = depth, 0 in the gaps) and normal (alpha = roughness), made at runtime.
function hedgeTextures(requested) {
  const size = 2 ** Math.round(Math.log2(Math.min(1024, Math.max(256, requested || 512))));
  if (hedgeCache.has(size)) return hedgeCache.get(size);
  const canvas = (fill) => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    g.fillStyle = fill;
    g.fillRect(0, 0, size, size);
    return g;
  };
  const colour = canvas(toneStyle([0.16, 0.2, 0.15])), height = canvas('#000');
  const rnd = (() => { let i = 0; return () => hash3(i++, 41, 7, 211); })();
  const unit = size / 512;
  drawLeaves(size, Math.round(3400 * unit * unit), rnd, colour, height, { minLen: 20 * unit, maxLen: 36 * unit, twigs: 40 });
  const cd = colour.getImageData(0, 0, size, size).data, hd = height.getImageData(0, 0, size, size).data;
  const col = new Uint8Array(size * size * 4), nrm = new Uint8Array(size * size * 4);
  const hAt = (x, y) => hd[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4, h = hd[i] / 255;
      const grain = 1 + (tileNoise((x / size) * TILE, (y / size) * TILE, 32, 9) - 0.5) * 0.12;
      for (let c = 0; c < 3; c++) col[i + c] = Math.min(255, cd[i + c] * grain);
      col[i + 3] = Math.round(h * 255);
      const sx = (hAt(x + 1, y) - hAt(x - 1, y)) * 6, sy = (hAt(x, y + 1) - hAt(x, y - 1)) * 6;
      const len = Math.hypot(sx, sy, 1);
      nrm[i] = Math.round((-sx / len * 0.5 + 0.5) * 255);
      nrm[i + 1] = Math.round((-sy / len * 0.5 + 0.5) * 255);
      nrm[i + 2] = Math.round((1 / len * 0.5 + 0.5) * 255);
      nrm[i + 3] = Math.round((h > 0.05 ? 0.6 + 0.25 * (1 - h) : 1) * 255);
    }
  const result = { map: dataTexture(col, size), normal: dataTexture(nrm, size) };
  hedgeCache.set(size, result);
  return result;
}

// A small sprig of leaves for the cards that make the hedge's top edges and corners leafy.
function sprigTexture() {
  if (hedgeCache.has('sprig')) return hedgeCache.get('sprig');
  const size = 256, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const rnd = (() => { let i = 0; return () => hash3(i++, 5, 77, 13); })();
  for (let i = 0; i < 26; i++) {
    const a = -Math.PI / 2 + (rnd() - 0.5) * 2.2, d = rnd() * size * 0.42;
    const x = size / 2 + Math.cos(a) * d * 0.9, y = size * 0.95 + Math.sin(a) * d * 2;
    const L = size * (0.16 + rnd() * 0.12), W = L * 0.42, la = a + (rnd() - 0.5) * 0.9;
    const tone = LEAF_TONES[Math.floor(rnd() * LEAF_TONES.length)], k = 0.8 + rnd() * 0.35;
    g.setTransform(L * Math.cos(la), L * Math.sin(la), -W * Math.sin(la), W * Math.cos(la), x, y);
    const grad = g.createLinearGradient(0, 0, 1, 0);
    grad.addColorStop(0, toneStyle(tone, k * 0.6));
    grad.addColorStop(1, rnd() < 0.25 ? toneStyle(TIP_TONE, k) : toneStyle(tone, k));
    g.fillStyle = grad;
    leafPath(g);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  hedgeCache.set('sprig', t);
  return t;
}

function hedgeMaterial(s, transparent) {
  const { map, normal } = hedgeTextures(s.textureSize);
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(s.color), roughness: s.roughness, metalness: s.metalness, vertexColors: true,
    transparent, opacity: s.opacity, depthWrite: !transparent,
  });
  const uniforms = {
    uLeaf: { value: map }, uLeafNormal: { value: normal },
    uPatternScale: { value: s.patternScale }, uPatternStrength: { value: s.patternStrength },
    uNormalStrength: { value: s.normalStrength }, uDepthShade: { value: s.depthShade }, uSaturation: { value: s.saturation },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWallPos;\nvarying vec3 vWallNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWallPos = position;\nvWallNrm = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWallPos;
varying vec3 vWallNrm;
uniform sampler2D uLeaf;
uniform sampler2D uLeafNormal;
uniform float uPatternScale;
uniform float uPatternStrength;
uniform float uNormalStrength;
uniform float uDepthShade;
uniform float uSaturation;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 hN = normalize(vWallNrm);
vec3 hW = pow(abs(hN), vec3(4.0));
hW /= (hW.x + hW.y + hW.z);
vec3 hP = vWallPos * uPatternScale;
vec2 uvX = hP.zy, uvY = hP.xz + 0.37, uvZ = hP.xy + 0.71;
vec4 leaf = texture2D(uLeaf, uvX) * hW.x + texture2D(uLeaf, uvY) * hW.y + texture2D(uLeaf, uvZ) * hW.z;
vec4 nX = texture2D(uLeafNormal, uvX), nY = texture2D(uLeafNormal, uvY), nZ = texture2D(uLeafNormal, uvZ);
diffuseColor.rgb *= mix(vec3(1.0), leaf.rgb * 2.0, uPatternStrength);
diffuseColor.rgb *= mix(1.0 - uDepthShade, 1.0, smoothstep(0.0, 0.75, leaf.a));
diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, uSaturation);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor *= nX.a * hW.x + nY.a * hW.y + nZ.a * hW.z;`)
      .replace('#include <normal_fragment_maps>', `vec3 tX = nX.xyz * 2.0 - 1.0, tY = nY.xyz * 2.0 - 1.0, tZ = nZ.xyz * 2.0 - 1.0;
tX.xy *= uNormalStrength; tY.xy *= uNormalStrength; tZ.xy *= uNormalStrength;
tX = vec3(tX.xy + hN.zy, abs(tX.z) * hN.x);
tY = vec3(tY.xy + hN.xz, abs(tY.z) * hN.y);
tZ = vec3(tZ.xy + hN.xy, abs(tZ.z) * hN.z);
normal = normalize((viewMatrix * vec4(normalize(tX.zyx * hW.x + tY.xzy * hW.y + tZ.xyz * hW.z), 0.0)).xyz);`);
  };
  material.customProgramCacheKey = () => 'maze-wall-hedge';
  return material;
}

// Tileable value noise on a TILE x TILE image; period = cells across the tile.
function tileNoise(x, y, period, seed) {
  const gx = (x / TILE) * period, gy = (y / TILE) * period;
  const ix = Math.floor(gx), iy = Math.floor(gy);
  const fx = gx - ix, fy = gy - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const c = (dx, dy) => hash3((ix + dx) % period, (iy + dy) % period, 0, seed);
  return (c(0, 0) * (1 - u) + c(1, 0) * u) * (1 - v) + (c(0, 1) * (1 - u) + c(1, 1) * u) * v;
}

// Red = light/dark detail around mid grey, blue = where the surface is glossy. Sampled by world position.
function patternTexture(name) {
  if (patternCache.has(name)) return patternCache.get(name);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE;
  const g = canvas.getContext('2d');
  const wrapDraw = (draw) => { for (const ox of [-TILE, 0, TILE]) for (const oy of [-TILE, 0, TILE]) draw(ox, oy); };
  const grey = (v) => `rgb(${Math.round(v * 255)},${Math.round(v * 255)},0)`;
  g.fillStyle = grey(0.5);
  g.fillRect(0, 0, TILE, TILE);
  const rnd = (() => { let i = 0; return () => hash3(i++, 17, 5, 99); })();
  if (name === 'stone') {
    const rows = 4, cols = 2, bh = TILE / rows, bw = TILE / cols;
    for (let r = 0; r < rows; r++)
      for (let c = -1; c <= cols; c++) {
        const x = c * bw + (r % 2 ? bw / 2 : 0);
        g.fillStyle = grey(0.4 + rnd() * 0.22);
        g.fillRect(x + 3, r * bh + 3, bw - 6, bh - 6);
      }
  } else if (name === 'leaves') {
    for (let i = 0; i < 520; i++) {
      const x = rnd() * TILE, y = rnd() * TILE, r = 5 + rnd() * 9, a = rnd() * Math.PI, v = 0.3 + rnd() * 0.42;
      wrapDraw((ox, oy) => {
        g.fillStyle = grey(v);
        g.beginPath();
        g.ellipse(x + ox, y + oy, r, r * 0.55, a, 0, Math.PI * 2);
        g.fill();
      });
    }
  } else if (name === 'ice') {
    g.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      let x = rnd() * TILE, y = rnd() * TILE, a = rnd() * Math.PI * 2;
      const pts = [[x, y]];
      for (let k = 0; k < 6; k++) { a += (rnd() - 0.5) * 1.3; x += Math.cos(a) * 26; y += Math.sin(a) * 26; pts.push([x, y]); }
      const v = 0.68 + rnd() * 0.2, w = 1 + rnd() * 1.6;
      wrapDraw((ox, oy) => {
        g.strokeStyle = grey(v);
        g.lineWidth = w;
        g.beginPath();
        pts.forEach(([px, py], k) => (k ? g.lineTo(px + ox, py + oy) : g.moveTo(px + ox, py + oy)));
        g.stroke();
      });
    }
  }
  const image = g.getImageData(0, 0, TILE, TILE);
  const d = image.data;
  for (let y = 0; y < TILE; y++)
    for (let x = 0; x < TILE; x++) {
      const i = (y * TILE + x) * 4;
      const grain = (tileNoise(x, y, 64, 3) - 0.5) * 0.12 + (tileNoise(x, y, 8, 5) - 0.5) * 0.16;
      const shade = Math.max(0, Math.min(1, d[i] / 255 + grain));
      const wet = tileNoise(x, y, 4, 11) * 0.7 + tileNoise(x, y, 16, 13) * 0.3;
      d[i] = d[i + 1] = Math.round(shade * 255);
      d[i + 2] = Math.round(Math.max(0, Math.min(1, (wet - 0.45) / 0.18)) * 255);
      d[i + 3] = 255;
    }
  g.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  patternCache.set(name, texture);
  return texture;
}

// Stone blocks ("crypt") or glassy ice ("glacier"), laid over the walls from three sides by world position.
// plain: for meshes without vertex colours (instanced stones, ice panes); pane: see-through ice.
function surfaceMaterial(s, H, { plain = false, pane = false } = {}) {
  const glacier = s.pattern === 'glacier';
  const { map, normal } = surfaceTextures(s.pattern, s.textureSize);
  const transparent = pane || s.opacity < 1;
  const params = {
    color: new THREE.Color(s.color), roughness: s.roughness, metalness: s.metalness, vertexColors: !plain,
    transparent, opacity: pane ? s.paneOpacity : s.opacity, depthWrite: !transparent, side: pane ? THREE.DoubleSide : THREE.FrontSide,
  };
  const material = glacier
    ? new THREE.MeshPhysicalMaterial({ ...params, sheen: pane ? 0 : s.rim * 0.4, sheenColor: new THREE.Color('#6f9fd0'), sheenRoughness: 0.35, clearcoat: pane ? 0 : s.clearcoat, clearcoatRoughness: 0.06 })
    : new THREE.MeshStandardMaterial(params);
  material.defines = { [glacier ? 'WALL_GLACIER' : 'WALL_CRYPT']: '', ...(pane ? { WALL_PANE: '' } : {}) };
  const uniforms = {
    uMap: { value: map }, uNormalTex: { value: normal }, uMask: { value: maskTexture() },
    uPatternScale: { value: s.patternScale }, uPatternStrength: { value: s.patternStrength }, uNormalStrength: { value: s.normalStrength },
    uDepthShade: { value: s.depthShade }, uSaturation: { value: s.saturation }, uHeight: { value: H },
    uGloss: { value: s.gloss }, uGlossRoughness: { value: s.glossRoughness },
    uMoss: { value: s.moss }, uMossColor: { value: new THREE.Color(s.mossColor) }, uGrime: { value: s.grime }, uDamp: { value: s.damp },
    uSnow: { value: s.snow }, uCap: { value: Math.max(0.55, Math.max(...new THREE.Color(s.color).toArray())) }, uDepth: { value: s.depth }, uDepthColor: { value: new THREE.Color(s.depthColor) }, uRim: { value: s.rim },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWallPos;\nvarying vec3 vWallNrm;\nvarying vec3 vWallWorld;\nattribute float aBroken;\nvarying float vBroken;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vBroken = aBroken;
vec4 wallP = vec4(position, 1.0);
vec3 wallN = normal;
#ifdef USE_INSTANCING
wallP = instanceMatrix * wallP;
wallN = mat3(instanceMatrix) * wallN;
#endif
vWallPos = wallP.xyz;
vWallNrm = wallN;
vWallWorld = (modelMatrix * wallP).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWallPos;
varying vec3 vWallNrm;
varying vec3 vWallWorld;
varying float vBroken;
uniform sampler2D uMap, uNormalTex, uMask;
uniform float uPatternScale, uPatternStrength, uNormalStrength, uDepthShade, uSaturation, uHeight, uGloss, uGlossRoughness;
uniform float uMoss, uGrime, uDamp, uSnow, uDepth, uRim, uCap;
uniform vec3 uMossColor, uDepthColor;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 hN = normalize(vWallNrm);
vec3 hW = pow(abs(hN), vec3(4.0));
hW /= (hW.x + hW.y + hW.z);
vec3 hP = vWallPos * uPatternScale;
vec2 uvX = hP.zy, uvY = hP.xz + vec2(0.37, 0.53), uvZ = vec2(hP.x + 0.31, hP.y);
vec4 tex = texture2D(uMap, uvX) * hW.x + texture2D(uMap, uvY) * hW.y + texture2D(uMap, uvZ) * hW.z;
vec4 nX = texture2D(uNormalTex, uvX), nY = texture2D(uNormalTex, uvY), nZ = texture2D(uNormalTex, uvZ);
vec3 mP = vWallPos * 0.3;
vec4 mk = texture2D(uMask, mP.zy) * hW.x + texture2D(uMask, mP.xz) * hW.y + texture2D(uMask, mP.xy) * hW.z;
float wSide = hW.x + hW.z, wy = vWallPos.y;
float hc = (vWallPos.z * hW.x + vWallPos.x * hW.z) / max(wSide, 1e-3);
float texRough = nX.a * hW.x + nY.a * hW.y + nZ.a * hW.z, wallWet = 0.0, flatten = 0.0;
tex = mix(tex, vec4(vec3(0.24 + 0.22 * mk.a + 0.1 * mk.b), 0.9), vBroken);
diffuseColor.rgb *= mix(vec3(1.0), tex.rgb * 2.0, uPatternStrength);
#ifdef WALL_CRYPT
diffuseColor.rgb *= mix(1.0 - uDepthShade, 1.0, tex.a);
vec4 st = texture2D(uMask, vec2(hc * 0.15, wy * 0.02));
float wLen = uHeight * (0.15 + 0.75 * st.a);
float damp = uDamp * wSide * smoothstep(0.5, 0.68, st.r) * smoothstep(uHeight - wLen, uHeight - wLen * 0.55, wy);
float wLow = 1.0 - smoothstep(0.0, 0.3 + 0.9 * mk.g, wy);
float blot = smoothstep(0.56, 0.76, mk.g);
float moss = uMoss * clamp(blot * (0.3 + 0.7 * (1.0 - tex.a)) * (0.25 + 0.75 * max(hW.y, wLow)) + wLow * (1.0 - tex.a) * 0.6, 0.0, 1.0);
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.45, 0.55, 0.36), uGrime * wLow);
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.4, 0.42, 0.38), damp);
diffuseColor.rgb = mix(diffuseColor.rgb, uMossColor * (0.65 + 0.7 * mk.a), moss);
wallWet = clamp(damp + uGrime * wLow * 0.4, 0.0, 1.0) * (1.0 - moss);
texRough = mix(texRough, 1.0, moss);
flatten = max(moss * 0.5, vBroken * 0.7);
#endif
#ifdef WALL_GLACIER
float clearIce = tex.a;
vec3 wV = normalize(cameraPosition - vWallWorld);
float kx = 0.3 / max(0.3, abs(wV.x)), kz = 0.3 / max(0.3, abs(wV.z));
float wInner = texture2D(uMask, (vWallPos.zy - wV.zy * kx) * 0.55).b * hW.x + texture2D(uMask, (vWallPos.xy - wV.xy * kz) * 0.55).b * hW.z;
vec3 wDeep = uDepthColor * (0.5 + 1.1 * wInner) * mix(vec3(1.0), tex.rgb * 2.0, 0.5);
diffuseColor.rgb = mix(diffuseColor.rgb, wDeep, clamp(clearIce * uDepth * wSide * (0.6 + 0.8 * mk.g), 0.0, 1.0));
float fres = pow(1.0 - abs(dot(hN, wV)), 3.0);
diffuseColor.rgb *= 1.0 + uRim * fres * vec3(0.25, 0.35, 0.45);
float snow = uSnow * smoothstep(0.3, 0.7, hN.y + (mk.g - 0.5) * 0.7);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.77, 0.8), snow);
// Ice must never act like a light source under the flashlight; bright (classic) ice may go up to its own colour.
diffuseColor.rgb = min(diffuseColor.rgb, vec3(uCap));
wallWet = clearIce * (1.0 - snow);
texRough = mix(texRough, 1.0, snow);
flatten = snow * 0.7;
#endif
diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, uSaturation);
#ifdef WALL_PANE
diffuseColor.a = clamp(diffuseColor.a * mix(1.2, 0.45, tex.a), 0.0, 1.0);
#endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifdef WALL_GLACIER
roughnessFactor = mix(roughnessFactor, 0.85, texRough);
#else
roughnessFactor *= texRough;
#endif
roughnessFactor = mix(roughnessFactor, uGlossRoughness, clamp(wallWet * uGloss, 0.0, 1.0));
#ifdef WALL_PANE
roughnessFactor = max(roughnessFactor, 0.35);
#endif`)
      .replace('#include <normal_fragment_maps>', `vec3 tX = nX.xyz * 2.0 - 1.0, tY = nY.xyz * 2.0 - 1.0, tZ = nZ.xyz * 2.0 - 1.0;
float nS = uNormalStrength * (1.0 - flatten);
tX.xy *= nS; tY.xy *= nS; tZ.xy *= nS;
tX = vec3(tX.xy + hN.zy, abs(tX.z) * hN.x);
tY = vec3(tY.xy + hN.xz, abs(tY.z) * hN.y);
tZ = vec3(tZ.xy + hN.xy, abs(tZ.z) * hN.z);
normal = normalize((viewMatrix * vec4(normalize(tX.zyx * hW.x + tY.xzy * hW.y + tZ.xyz * hW.z), 0.0)).xyz);`);
  };
  material.customProgramCacheKey = () => `maze-wall-${s.pattern}${pane ? '-pane' : ''}${plain ? '-plain' : ''}`;
  return material;
}

// A standard material whose colour and gloss also follow a pattern laid over the walls from three sides.
export function wallMaterial(style = {}, H = 3) {
  const s = { ...DEFAULTS, ...style };
  const transparent = s.opacity < 1;
  if (s.pattern === 'hedge') return hedgeMaterial(s, transparent);
  if (s.pattern === 'crypt' || s.pattern === 'glacier') return surfaceMaterial(s, H);
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(s.color),
    roughness: s.roughness,
    metalness: s.metalness,
    vertexColors: true,
    transparent,
    opacity: s.opacity,
    // A single draw call cannot be depth-sorted; skipping depth writes keeps see-through walls from popping.
    depthWrite: !transparent,
  });
  if (s.pattern === 'none' && !(s.gloss > 0)) return material;
  const uniforms = {
    uPattern: { value: patternTexture(s.pattern) },
    uPatternScale: { value: s.patternScale },
    uPatternStrength: { value: s.pattern === 'none' ? 0 : s.patternStrength },
    uGloss: { value: s.gloss },
    uGlossRoughness: { value: s.glossRoughness },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWallPos;\nvarying vec3 vWallNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWallPos = position;\nvWallNrm = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWallPos;
varying vec3 vWallNrm;
uniform sampler2D uPattern;
uniform float uPatternScale;
uniform float uPatternStrength;
uniform float uGloss;
uniform float uGlossRoughness;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 wallW = pow(abs(normalize(vWallNrm)), vec3(4.0));
wallW /= (wallW.x + wallW.y + wallW.z);
vec3 wallP = vWallPos * uPatternScale;
vec4 wallTx = texture2D(uPattern, wallP.zy) * wallW.x + texture2D(uPattern, wallP.xz) * wallW.y + texture2D(uPattern, wallP.xy) * wallW.z;
diffuseColor.rgb *= mix(1.0, wallTx.r * 2.0, uPatternStrength);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, uGlossRoughness, wallTx.b * uGloss);`);
  };
  material.customProgramCacheKey = () => 'maze-wall-pattern';
  return material;
}

function valueNoise(x, y, z, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const lerp = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(ix + dx, iy + dy, iz + dz, seed);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

function fbm(x, y, z, seed) {
  return 0.65 * valueNoise(x, y, z, seed) + 0.35 * valueNoise(x * 2.03 + 17.1, y * 2.03 + 3.7, z * 2.03 + 9.3, seed + 101);
}

// A round, lumpy shrub in the hedge look, with leaf sprigs on its top and sides. About 1.9 m wide and tall.
export function buildBush(style = {}, seed = 1) {
  const s = { ...DEFAULTS, fringe: 1.4, fringeSize: 0.36, ...style, pattern: 'hedge', opacity: 1 };
  const sphere = new THREE.IcosahedronGeometry(1, 5);
  sphere.deleteAttribute('normal');
  sphere.deleteAttribute('uv');
  const geometry = mergeVertices(sphere);
  sphere.dispose();
  const lobes = Array.from({ length: 6 }, (_, i) => {
    const y = 0.15 + 0.85 * hash3(i, 1, 7, seed), a = hash3(i, 2, 7, seed) * Math.PI * 2, r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r, 0.12 + 0.14 * hash3(i, 3, 7, seed)];
  });
  const at = geometry.attributes.position, colors = [];
  const H = 1.9, width = 0.95;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i);
    let r = 1 + 0.22 * (fbm(x * 1.7 + seed, y * 1.7, z * 1.7, seed) - 0.5) + 0.07 * (valueNoise(x * 6, y * 6, z * 6, seed + 3) - 0.5);
    for (const [lx, ly, lz, size] of lobes) r += size * Math.max(0, x * lx + y * ly + z * lz) ** 6;
    const py = Math.max(0, 0.9 + y * r * 0.95);
    const squeeze = py < 0.25 ? 0.75 + py : 1;
    at.setXYZ(i, x * r * width * squeeze, py, z * r * width * squeeze);
    const shade = (0.45 + 0.55 * Math.min(1, py / H)) * (0.85 + 0.3 * valueNoise(x * 3, y * 3, z * 3, seed + 9));
    colors.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const body = new THREE.Mesh(geometry, hedgeMaterial(s, false));
  body.castShadow = body.receiveShadow = true;
  const group = new THREE.Group();
  group.add(body, buildFringe(geometry, s, H, () => false, seed));
  return group;
}

// Tests and the browser console can read the current level's holes as game.holes.
function exposeHoles() {
  const game = globalThis.window?.game;
  if (!game || Object.getOwnPropertyDescriptor(game, 'holes')) return;
  Object.defineProperty(game, 'holes', { get: () => (game.maze?.holes ?? []).map(({ x, z, axis }) => ({ x, z, axis })), configurable: true });
}

// Leaf sprigs on the rounded top edges and outer corners, so the outline looks leafy. One draw call.
function buildFringe(geometry, s, H, skip, seed, rimSpots = []) {
  const P = geometry.attributes.position.array, Nn = geometry.attributes.normal.array, C = geometry.attributes.color.array;
  const index = geometry.index.array;
  const size = Math.max(0.1, s.fringeSize), density = (5 * s.fringe * 0.25) / (size * size);
  const spots = [];
  let k = 0;
  const rnd = () => hash3(k++, 3, 91, seed);
  const v = (i, a) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    if (skip(a) || skip(b) || skip(c)) continue;
    const A = new THREE.Vector3(...v(a, P)), B = new THREE.Vector3(...v(b, P)), Cc = new THREE.Vector3(...v(c, P));
    const cross = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(Cc, A));
    const area = cross.length() / 2;
    if (area < 1e-6) continue;
    const n = cross.normalize(), cy = (A.y + B.y + Cc.y) / 3;
    const rim = n.y > 0.12 && n.y < 0.97 && cy > H * 0.4;
    const corner = Math.abs(n.y) < 0.35 && Math.min(Math.abs(n.x), Math.abs(n.z)) > 0.3 && cy > 0.2;
    if (!rim && !corner) continue;
    for (let m = Math.floor(area * density + rnd()); m > 0; m--) {
      let u = rnd(), w = rnd();
      if (u + w > 1) { u = 1 - u; w = 1 - w; }
      const lerp3 = (arr) => new THREE.Vector3(...v(a, arr)).multiplyScalar(1 - u - w)
        .add(new THREE.Vector3(...v(b, arr)).multiplyScalar(u)).add(new THREE.Vector3(...v(c, arr)).multiplyScalar(w));
      spots.push({ p: lerp3(P), n: lerp3(Nn).normalize(), c: lerp3(C), r: [rnd(), rnd(), rnd()] });
    }
  }
  // Smaller sprigs on each hole's rim, leaning into the opening so its edge looks ragged.
  for (const { id, n, centre } of rimSpots) {
    const p = new THREE.Vector3(...v(id, P)), inward = new THREE.Vector3(...centre).sub(p);
    const reach = inward.length();
    inward.normalize();
    spots.push({ p: p.addScaledVector(inward, -0.06), n: new THREE.Vector3(...n), c: new THREE.Vector3(...v(id, C)), r: [rnd(), rnd(), rnd()], dir: inward, scale: Math.min(0.8, reach) * 0.75 });
  }
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const base = new THREE.Color(s.color);
  const l = base.r * 0.3 + base.g * 0.59 + base.b * 0.11;
  base.setRGB(l + (base.r - l) * s.saturation, l + (base.g - l) * s.saturation, l + (base.b - l) * s.saturation).multiplyScalar(2);
  const material = new THREE.MeshStandardMaterial({
    color: base, map: sprigTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: Math.min(1, s.roughness * 0.85),
  });
  const mesh = new THREE.InstancedMesh(card, material, Math.max(1, spots.length));
  mesh.count = spots.length;
  mesh.name = 'hedge-fringe';
  const up = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
  const color = new THREE.Color();
  spots.forEach(({ p, n, c, r, dir: lean, scale = 1 }, i) => {
    X.set(1, 0, 0);
    if (Math.abs(n.x) > 0.9) X.set(0, 0, 1);
    const U = X.clone().sub(n.clone().multiplyScalar(X.dot(n))).normalize(), Wt = new THREE.Vector3().crossVectors(n, U);
    const phi = r[0] * Math.PI * 2, dir = U.multiplyScalar(Math.cos(phi)).add(Wt.multiplyScalar(Math.sin(phi)));
    const upT = up.clone().sub(n.clone().multiplyScalar(n.y));
    if (lean) dir.multiplyScalar(0.35).add(lean).normalize();
    else if (upT.lengthSq() > 0.01) dir.add(upT.normalize().multiplyScalar(0.9)).normalize();
    const tilt = lean ? 0.15 + r[1] * 0.3 : 0.3 + r[1] * 0.5, sc = size * scale * (0.7 + r[2] * 0.6);
    Y.copy(dir).multiplyScalar(Math.cos(tilt)).add(n.clone().multiplyScalar(Math.sin(tilt))).normalize();
    X.crossVectors(Y, n).normalize();
    Z.crossVectors(X, Y);
    m4.makeBasis(X.multiplyScalar(sc), Y.multiplyScalar(sc), Z.multiplyScalar(sc));
    m4.setPosition(p.x - n.x * 0.05, p.y - n.y * 0.05, p.z - n.z * 0.05);
    mesh.setMatrixAt(i, m4);
    mesh.setColorAt(i, color.setRGB(c.x, c.y, c.z).multiplyScalar(0.85 + r[2] * 0.3));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// Extra wall pieces pick up the same reflections that world.js gives the wall material.
function followEnv(child, parent) {
  child.onBeforeRender = () => {
    const { envMap, envMapIntensity } = parent.material;
    if (child.material.envMap !== envMap) {
      child.material.envMap = envMap;
      child.material.needsUpdate = true;
    }
    child.material.envMapIntensity = envMapIntensity;
  };
}

function instanced(geometry, material, items, name) {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, items.length));
  mesh.count = items.length;
  mesh.name = name;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), color = new THREE.Color();
  items.forEach(({ p, scale, rot = [0, 0, 0], tone }, i) => {
    mesh.setMatrixAt(i, m4.compose(new THREE.Vector3(...p), q.setFromEuler(e.set(...rot)), new THREE.Vector3(...scale)));
    if (tone !== undefined) mesh.setColorAt(i, color.setScalar(tone));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// A few stone blocks pushed out of the wall, each lined up with a block of the masonry texture. One draw call.
function buildPushedBlocks(faces, s, H, cell, r, seed) {
  const ps = s.patternScale, M = CRYPT_MORTAR / ps, items = [];
  let k = 0;
  const rnd = () => hash3(k++, 41, 17, seed + 3);
  for (const f of faces) {
    if (rnd() > 0.12 * s.looseBlocks) continue;
    const alongX = f.dx !== 0, sign = f.dx || f.dz, shift = alongX ? 0 : 0.31;
    const plane = alongX ? (f.x + (f.dx > 0 ? 1 : 0)) * cell : (f.z + (f.dz > 0 ? 1 : 0)) * cell;
    const lo = (alongX ? f.z : f.x) * cell + r + 0.15, hi = lo + cell - 2 * r - 0.3;
    const top = f.top - s.crumble - 0.3;
    const b = cryptBlockAt((lo + rnd() * (hi - lo)) * ps + shift, (0.4 + rnd() * Math.max(0, top - 0.6)) * ps);
    const t0 = (b.u0 - shift) / ps + M, t1 = (b.u1 - shift) / ps - M, y0 = b.v0 / ps + M, y1 = b.v1 / ps - M;
    if (b.block.missing || t0 < lo || t1 > hi || y0 < 0.15 || y1 > top) continue;
    const depth = 0.45, n = plane + sign * (0.05 + rnd() * 0.09 - depth / 2), t = (t0 + t1) / 2, y = (y0 + y1) / 2;
    items.push({
      p: alongX ? [n, y, t] : [t, y, n], scale: alongX ? [depth, y1 - y0, t1 - t0] : [t1 - t0, y1 - y0, depth],
      rot: [(rnd() - 0.5) * 0.05, (rnd() - 0.5) * 0.06, (rnd() - 0.5) * 0.05], tone: 0.8 + rnd() * 0.12,
    });
  }
  return instanced(new THREE.BoxGeometry(1, 1, 1), surfaceMaterial({ ...s, pattern: 'crypt' }, H, { plain: true }), items, 'crypt-blocks');
}

// Loose stones resting in the bottom of each broken gap and on the floor below it. One draw call.
function buildRubble(openings, pos, s, H, cell, seed) {
  const items = [];
  let k = 0;
  const rnd = () => hash3(k++, 7, 29, seed + 11);
  const lowest = (ids) => Math.min(...ids.map((id) => pos[id * 3 + 1]));
  for (const { A, B, alongX, tc, ra, planes } of openings) {
    const bottoms = [lowest(A), lowest(B)];
    const place = (n, t, y, size) => {
      const sy = size * (0.5 + rnd() * 0.3);
      items.push({ p: alongX ? [n, y + sy * 0.3, t] : [t, y + sy * 0.3, n], scale: [size * (0.8 + rnd() * 0.5), sy, size * (0.8 + rnd() * 0.5)],
        rot: [(rnd() - 0.5) * 0.6, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.6], tone: 0.55 + rnd() * 0.2 });
    };
    planes.forEach((plane, side) => {
      const inward = side === 0 ? 1 : -1;
      for (let i = 0; i < 2; i++) place(plane + inward * (0.1 + rnd() * 0.5), tc + (rnd() - 0.5) * ra * 0.8, bottoms[side], 0.16 + rnd() * 0.14);
      for (let i = 0; i < 2; i++) place(plane - inward * (0.15 + rnd() * 0.5), tc + (rnd() - 0.5) * ra * 1.6, 0, 0.18 + rnd() * 0.16);
    });
  }
  return instanced(new THREE.DodecahedronGeometry(0.5, 0), surfaceMaterial({ ...s, pattern: 'crypt' }, H, { plain: true }), items, 'crypt-rubble');
}

// A thick pane of clear ice set a little into each opening: blurred and tinted to look through, never passable.
function buildPanes(openings, pos, s, H) {
  const P = [], index = [];
  for (const { A, B, alongX, planes } of openings)
    [A, B].forEach((ids, side) => {
      const shift = (side === 0 ? 1 : -1) * 0.14, base = P.length / 3;
      const ring = ids.map((id) => [pos[id * 3] + (alongX ? shift : 0), pos[id * 3 + 1], pos[id * 3 + 2] + (alongX ? 0 : shift)]);
      const c = ring.reduce((a, p) => a.map((v, i) => v + p[i] / ring.length), [0, 0, 0]);
      if (alongX) c[0] = planes[side] + shift; else c[2] = planes[side] + shift;
      P.push(...c);
      ring.forEach((p) => P.push(...p));
      for (let j = 0; j < ring.length; j++) index.push(base, base + 1 + j, base + 1 + ((j + 1) % ring.length));
    });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, surfaceMaterial({ ...s, pattern: 'glacier' }, H, { plain: true, pane: true }));
  mesh.name = 'ice-windows';
  mesh.renderOrder = 2;
  return mesh;
}

// Icicles hanging from the rounded top edges, darker blue at the root and clear at the tip. One draw call.
function buildIcicles(geometry, s, H, skip, seed, round) {
  const P = geometry.attributes.position.array, index = geometry.index.array, items = [];
  const size = Math.max(0.1, s.icicleSize), density = 2.5 * s.icicles;
  let k = 0;
  const rnd = () => hash3(k++, 13, 57, seed + 23);
  const v = (i) => new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    if (skip(a) || skip(b) || skip(c)) continue;
    const A = v(a), B = v(b), C = v(c);
    const cross = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3().subVectors(C, A));
    const area = cross.length() / 2;
    if (area < 1e-6) continue;
    const n = cross.normalize();
    if (n.y < 0.05 || n.y > 0.6 || (A.y + B.y + C.y) / 3 < 1.9) continue;
    for (let m = Math.floor(area * density + rnd()); m > 0; m--) {
      let u = rnd(), w = rnd();
      if (u + w > 1) { u = 1 - u; w = 1 - w; }
      const p = A.clone().multiplyScalar(1 - u - w).addScaledVector(B, u).addScaledVector(C, w);
      const out = new THREE.Vector3(n.x, 0, n.z).normalize();
      for (let q = rnd() < 0.4 ? 3 : 1; q > 0; q--) {
        const L = Math.min(size * (0.25 + 1.1 * rnd() ** 2), p.y - 1.7);
        if (L < 0.06) continue;
        const side = (rnd() - 0.5) * 0.25, rad = 0.02 + L * 0.1, gap = round * (1 - Math.sqrt(1 - n.y * n.y)) + rad * 0.7;
        items.push({ p: [p.x + out.x * gap + out.z * side, p.y + 0.02, p.z + out.z * gap - out.x * side], scale: [rad, L, rad],
          rot: [(rnd() - 0.5) * 0.12, rnd() * Math.PI, (rnd() - 0.5) * 0.12] });
      }
    }
  }
  const cone = new THREE.ConeGeometry(1, 1, 6, 1, true).rotateX(Math.PI).translate(0, -0.5, 0);
  const root = new THREE.Color(s.color).lerp(new THREE.Color(s.depthColor), 0.35), tip = new THREE.Color('#bcd6ee');
  const cy = cone.attributes.position.array, cols = [];
  for (let i = 0; i < cy.length; i += 3) {
    const c = root.clone().lerp(tip, Math.min(1, -cy[i + 1]));
    cols.push(c.r, c.g, c.b);
  }
  cone.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const material = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.18, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.15 });
  return instanced(cone, material, items, 'icicles');
}

export function buildSmoothWalls(maze,{ cell = 4, wallHeight = 3 } = {}, style = {}) {
  const s = { ...DEFAULTS, ...style };
  const H = wallHeight;
  const r = Math.min(Math.max(s.roundness, 0.02), cell * 0.49, H * 0.99);
  const D = Math.max(3, Math.min(32, Math.round(s.detail)));
  const seed = Math.round(s.seed) | 0;
  const bump = Math.max(0, s.bumpiness);
  const W = maze.width, Hz = maze.height;
  const isWall = (x, z) => x < 0 || z < 0 || x >= W || z >= Hz || maze.isWall(x, z);
  const hedge = s.pattern === 'hedge', crypt = s.pattern === 'crypt', glacier = s.pattern === 'glacier';
  const surface = SURFACES.includes(s.pattern);
  const holeStyle = s.holes?.style ?? (crypt ? 'rubble' : glacier ? 'icewindow' : 'leafy');
  const ps = s.patternScale;
  if (maze.start) {
    placeHoles(maze, s.holes ?? {});
    exposeHoles();
  }
  const holeOf = new Map((maze.holes ?? []).map((h) => [`${h.x},${h.z}`, h]));
  const hv = Math.min(Math.max(s.heightVariation, 0), 0.6);
  // Each wall cell gets its own height; the outer edge keeps the plain height.
  const cellHeight = (x, z) => {
    if (x < 0 || z < 0 || x >= W || z >= Hz) return H;
    if (maze.isLow?.(x, z)) return Math.min(s.lowHeight, H);
    if (holeOf.has(`${x},${z}`)) return H;
    const tall = H * (1 + hv * 2 * (fbm(x * 0.83 + 3.1, 0.5, z * 0.83 + 7.7, seed + 31) - 0.5));
    return Math.max(Math.min(s.minHeight, H), tall);
  };
  const sharpen = (f) => {
    const t = Math.min(1, Math.max(0, (f - 0.5) / 0.3 + 0.5));
    return t * t * (3 - 2 * t);
  };
  const heightAt = (px, pz) => {
    const gx = px / cell - 0.5, gz = pz / cell - 0.5;
    const i0 = Math.floor(gx), j0 = Math.floor(gz);
    const fx = sharpen(gx - i0), fz = sharpen(gz - j0);
    let sum = 0, total = 0;
    for (const [a, wa] of [[0, 1 - fx], [1, fx]])
      for (const [b, wb] of [[0, 1 - fz], [1, fz]]) {
        if (wa * wb <= 0 || !isWall(i0 + a, j0 + b)) continue;
        sum += wa * wb * cellHeight(i0 + a, j0 + b);
        total += wa * wb;
      }
    return total > 0 ? sum / total : H;
  };

  // Cell-edge sample offsets: dense inside the rounded band at each end, coarser in the middle.
  const band = Math.max(1, Math.round(D / 4));
  const mid = Math.max(1, D - 2 * band);
  const edge = [];
  for (let i = 0; i <= band; i++) edge.push((r * i) / band);
  for (let i = 1; i < mid; i++) edge.push(r + ((cell - 2 * r) * i) / mid);
  for (let i = 0; i <= band; i++) edge.push(cell - r + (r * i) / band);
  const E = edge.length - 1;
  const lower = Math.max(1, Math.round((D * (H - r)) / cell));
  const rowY = [];
  for (let i = 0; i <= lower; i++) rowY.push(((H - r) * i) / lower);
  for (let i = 1; i <= band; i++) rowY.push(H - r + (r * i) / band);
  const V = rowY.length - 1;
  const lat = (g) => Math.floor(g / E) * cell + edge[g % E];

  const pos = [], nrm = [], box = [], keyOf = new Map();
  const NX = W * E + 1, NZ = Hz * E + 1, SPAN = NX * NZ * (V + 1);

  const corridorRects = (cx, cz) => {
    const rects = [];
    for (let z = cz - 1; z <= cz; z++)
      for (let x = cx - 1; x <= cx; x++)
        if (!isWall(x, z)) rects.push([x * cell - r, (x + 1) * cell + r, z * cell - r, (z + 1) * cell + r]);
    return rects;
  };
  const inside = (x, z, rects) => rects.some((R) => x > R[0] + 1e-9 && x < R[1] - 1e-9 && z > R[2] + 1e-9 && z < R[3] - 1e-9);

  // Closest point of the wall core (footprint shrunk by r with square joints), restricted to the owning cell.
  function core(x, z, hx, hz) {
    const cx = Math.round(x / cell), cz = Math.round(z / cell);
    const rects = corridorRects(cx, cz);
    if (!inside(x, z, rects)) return [x, z];
    const X = [x, cx * cell - r, cx * cell + r], Z = [z, cz * cell - r, cz * cell + r];
    const e = 1e-7;
    let best = [x, z], bd = Infinity;
    for (const qx of X)
      for (const qz of Z) {
        if (qx < hx * cell - e || qx > (hx + 1) * cell + e || qz < hz * cell - e || qz > (hz + 1) * cell + e) continue;
        if (inside(qx, qz, rects)) continue;
        const d = (qx - x) ** 2 + (qz - z) ** 2;
        if (d < bd) { bd = d; best = [qx, qz]; }
      }
    return best;
  }

  function vert(gx, row, gz, hx, hz) {
    let key = (gx * NZ + gz) * (V + 1) + row;
    if (gx % E === 0 && gz % E === 0) {
      const cx = gx / E, cz = gz / E;
      const a = isWall(cx - 1, cz - 1), b = isWall(cx, cz), c = isWall(cx, cz - 1), d = isWall(cx - 1, cz);
      if (a === b && c === d && a !== c) key += SPAN * (1 + hz * W + hx);
    }
    let id = keyOf.get(key);
    if (id !== undefined) return id;
    id = make(lat(gx), rowY[row], lat(gz), hx, hz);
    keyOf.set(key, id);
    return id;
  }

  function make(px, py, pz, hx, hz) {
    const [qx, qz] = core(px, pz, hx, hz);
    const qy = Math.min(py, H - r);
    let dx = px - qx, dy = py - qy, dz = pz - qz;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-9) { dx = 0; dy = 1; dz = 0; } else { dx /= len; dy /= len; dz /= len; }
    return raw(qx + dx * r, qy + dy * r, qz + dz * r, dx, dy, dz, px, py, pz);
  }

  function raw(x, y, z, nx, ny, nz, px = x, py = y, pz = z) {
    pos.push(x, y, z);
    nrm.push(nx, ny, nz);
    box.push(px, py, pz);
    return pos.length / 3 - 1;
  }

  const index = [];
  const bx = (i) => [box[i * 3], box[i * 3 + 1], box[i * 3 + 2]];
  function quad(a, b, c, d, nx, ny, nz) {
    const A = bx(a), B = bx(b), C = bx(c);
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const dot = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
    if (dot >= 0) index.push(a, b, c, a, c, d);
    else index.push(a, c, b, a, d, c);
  }

  // A hole face: the face's border stays the shared grid, rings shrink from it to a ragged opening.
  const depthOf = new Map(), rimSpots = [], openings = [], faces = [];
  const RINGS = 3, DEPTH = 4;
  const iceWindow = holeStyle === 'icewindow', rubble = holeStyle === 'rubble';
  // Rubble gaps get a jagged outline whose steps follow the stone rows; ice windows stay round and clean.
  // An uneven polygon: a few corners at random distances, straight-ish edges between them.
  const polygon = (a, h) => {
    const n = h.corners ?? 6, step = (Math.PI * 2) / n;
    const u = (((a - (h.turn ?? 0)) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / step;
    const i = Math.floor(u), f = u - i;
    const reach = (k) => 0.8 + 0.4 * hash3(h.x, h.z, k % n, seed + 13);
    return (reach(i) * (1 - f) + reach(i + 1) * f) * Math.cos(Math.PI / n) / Math.cos((f - 0.5) * step);
  };
  const rimShape = (a, wob, h, side) => {
    if (iceWindow) return 0.5 + 0.5 * polygon(a, h) + 0.08 * wob;
    if (!rubble) return 0.25 + 0.75 * polygon(a, h) + 0.35 * wob;
    const k = Math.floor((a / (Math.PI * 2) + 1.5 + hash3(h.x, h.z, 1, seed)) * 9) % 9;
    return (Math.abs(Math.cos(a)) > 0.8 ? 0.95 : 0.8) + 0.5 * hash3(k, h.x * 31 + h.z, side, seed + 5) + 0.15 * wob;
  };
  const snapOut = (value, centre, e0, e1) => {
    const edge = Math.abs(value - e0) < Math.abs(value - e1) ? e0 : e1;
    return Math.abs(edge - value) < 0.22 && Math.abs(edge - centre) > Math.abs(value - centre) ? value + (edge - value) * 0.85 : value;
  };
  function holeFace(h, x, z, dx, dz) {
    const alongX = dx !== 0, ox = x * E, oz = z * E;
    const plane = alongX ? (x + (dx > 0 ? 1 : 0)) * cell : (z + (dz > 0 ? 1 : 0)) * cell;
    const boxAt = (t, y) => (alongX ? [plane, y, t] : [t, y, plane]);
    const grid = (i, k) => (alongX ? vert(ox + (dx > 0 ? E : 0), k, oz + i, x, z) : vert(ox + i, k, oz + (dz > 0 ? E : 0), x, z));
    const loop = [];
    for (let i = 0; i < E; i++) loop.push([i, 0]);
    for (let k = 0; k < V; k++) loop.push([E, k]);
    for (let i = E; i > 0; i--) loop.push([i, V]);
    for (let k = V; k > 0; k--) loop.push([0, k]);
    const tc = ((alongX ? z : x) + 0.5) * cell + h.off, ra = h.r, rb = Math.min(h.r * (h.aspect ?? 0.85), 0.58);
    const side = dx + dz > 0 ? 1 : 0;
    const outer = loop.map(([i, k]) => ({ id: grid(i, k), t: lat((alongX ? oz : ox) + i), y: rowY[k] }));
    const rim = outer.map((o) => {
      const a = Math.atan2((o.y - h.y) / rb, (o.t - tc) / ra);
      const rho = rimShape(a, fbm(Math.cos(a) * 1.9 + h.x * 3.1 + side * 7.3, Math.sin(a) * 1.9 + h.z * 5.3, side, seed + 71) - 0.5, h, side);
      let t = tc + ra * rho * Math.cos(a), yf = h.y + rb * rho * Math.sin(a);
      if (rubble) {
        const shift = alongX ? 0 : 0.31, b = cryptBlockAt(t * ps + shift, yf * ps);
        if (Math.abs(Math.sin(a)) > 0.5) yf = snapOut(yf, h.y, b.v0 / ps, b.v1 / ps);
        else t = snapOut(t, tc, (b.u0 - shift) / ps, (b.u1 - shift) / ps);
      }
      const [bx0, , bz0] = boxAt(t, 0);
      return { a, rho, t, y: (yf * H) / heightAt(bx0, bz0) };
    });
    const rings = [rim.map((p) => {
      const id = make(...boxAt(p.t, p.y), x, z);
      depthOf.set(id, 0.35);
      return id;
    })];
    for (let q = 1; q < RINGS; q++) {
      const f = q / RINGS;
      rings.push(rim.map((p, j) => {
        const id = make(...boxAt(p.t + (outer[j].t - p.t) * f, p.y + (outer[j].y - p.y) * f), x, z);
        if (q === 1) depthOf.set(id, 0.1);
        return id;
      }));
    }
    rings.push(outer.map((o) => o.id));
    const N = loop.length;
    for (let q = 0; q < RINGS; q++)
      for (let j = 0; j < N; j++) {
        const j1 = (j + 1) % N;
        quad(rings[q][j], rings[q][j1], rings[q + 1][j1], rings[q + 1][j], dx, 0, dz);
      }
    (h.mouths ??= [])[side] = { ids: rings[0], rim, plane };
  }

  // The inside of a hole: rings between its two openings, narrowing a little in the middle.
  function tunnel(h) {
    const [A, B] = h.mouths ?? [];
    if (!A || !B) return;
    const alongX = h.axis === 'x', ra = h.r, rb = Math.min(h.r * (h.aspect ?? 0.85), 0.58);
    const tc = ((alongX ? h.z : h.x) + 0.5) * cell + h.off;
    // Own copies of the rim, so the tunnel's curved normals do not bend the flat face's shading.
    const copy = (id) => {
      const c = raw(pos[id * 3], pos[id * 3 + 1], pos[id * 3 + 2], nrm[id * 3], nrm[id * 3 + 1], nrm[id * 3 + 2], box[id * 3], box[id * 3 + 1], box[id * 3 + 2]);
      depthOf.set(c, depthOf.get(id));
      return c;
    };
    const rings = [A.ids.map(copy)];
    for (let q = 1; q < DEPTH; q++) {
      const u = q / DEPTH, p = A.plane + (B.plane - A.plane) * u;
      rings.push(A.rim.map((ra0, j) => {
        const a = ra0.a, wob = fbm(Math.cos(a) * 2.3 + u * 3.7, Math.sin(a) * 2.3, h.x + h.z * 7.1, seed + 89) - 0.5;
        const rho = (ra0.rho + (B.rim[j].rho - ra0.rho) * u) * (1 - (iceWindow ? 0.05 : rubble ? 0.08 : 0.18) * Math.sin(Math.PI * u)) + (iceWindow ? 0.06 : rubble ? 0.3 : 0.12) * wob;
        const t = tc + ra * rho * Math.cos(a), yf = h.y + rb * rho * Math.sin(a);
        const [bx0, , bz0] = alongX ? [p, 0, t] : [t, 0, p];
        const y = (yf * H) / heightAt(bx0, bz0);
        const id = alongX ? raw(p, y, t, 0, -Math.sin(a), -Math.cos(a)) : raw(t, y, p, -Math.cos(a), -Math.sin(a), 0);
        depthOf.set(id, 0.35 + 0.65 * Math.sin(Math.PI * u));
        return id;
      }));
    }
    rings.push(B.ids.map(copy));
    const N = A.ids.length;
    for (let q = 0; q < DEPTH; q++)
      for (let j = 0; j < N; j++) {
        const j1 = (j + 1) % N, a = Math.atan2(Math.sin(A.rim[j].a) + Math.sin(A.rim[j1].a), Math.cos(A.rim[j].a) + Math.cos(A.rim[j1].a));
        const inward = alongX ? [0, -Math.sin(a), -Math.cos(a)] : [-Math.cos(a), -Math.sin(a), 0];
        quad(rings[q][j], rings[q][j1], rings[q + 1][j1], rings[q + 1][j], ...inward);
      }
    for (const [k, M] of [A, B].entries()) {
      const sign = k === 0 ? -1 : 1, n = alongX ? [sign, 0, 0] : [0, 0, sign];
      M.ids.forEach((id, j) => {
        if (j % 2) return;
        const centre = alongX ? [M.plane, h.y, tc] : [tc, h.y, M.plane];
        rimSpots.push({ id, n, centre });
      });
    }
    openings.push({ h, A: A.ids, B: B.ids, alongX, tc, ra, planes: [A.plane, B.plane] });
    delete h.mouths;
  }

  for (let z = 0; z < Hz; z++)
    for (let x = 0; x < W; x++) {
      if (!isWall(x, z)) continue;
      const ox = x * E, oz = z * E;
      for (let i = 0; i < E; i++)
        for (let j = 0; j < E; j++)
          quad(vert(ox + i, V, oz + j, x, z), vert(ox + i + 1, V, oz + j, x, z),
            vert(ox + i + 1, V, oz + j + 1, x, z), vert(ox + i, V, oz + j + 1, x, z), 0, 1, 0);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= W || nz >= Hz || isWall(nx, nz)) continue;
        const hole = holeOf.get(`${x},${z}`);
        if (hole && (hole.axis === 'x') === (dx !== 0)) { holeFace(hole, x, z, dx, dz); continue; }
        faces.push({ x, z, dx, dz, top: Math.min(cellHeight(x, z), heightAt((x + 0.5 + dx / 2) * cell, (z + 0.5 + dz / 2) * cell)) });
        for (let i = 0; i < E; i++)
          for (let k = 0; k < V; k++) {
            const at = (t, row) => dx !== 0
              ? vert(ox + (dx > 0 ? E : 0), row, oz + t, x, z)
              : vert(ox + t, row, oz + (dz > 0 ? E : 0), x, z);
            quad(at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1), dx, 0, dz);
          }
      }
    }

  for (const h of holeOf.values()) tunnel(h);

  const n = pos.length / 3;
  const colors = new Float32Array(n * 3);
  const cv = Math.min(Math.max(s.colorVariation, 0), 1);
  const crumble = Math.max(0, s.crumble);
  // Stone tops break off in chunks; other walls crumble smoothly.
  const crumbleAt = (bx, bz) => {
    const f = fbm(bx * 1.7 + 9.1, 4.2, bz * 1.7 - 2.3, seed + 53);
    return crypt ? 0.45 * f + 0.55 * hash3(Math.floor(bx / 0.7), Math.floor(bz / 0.7), 0, seed + 57) : f;
  };
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], z = pos[i * 3 + 2];
    const up = Math.min(Math.max(pos[i * 3 + 1] / H, 0), 1);
    const top = up * up * (3 - 2 * up);
    const y = pos[i * 3 + 1] * (heightAt(box[i * 3], box[i * 3 + 2]) / H)
      - crumble * top * crumbleAt(box[i * 3], box[i * 3 + 2]);
    const b = fbm(x / 1.1, y / 1.1, z / 1.1, seed);
    const k = bump * b;
    pos[i * 3] = x - nrm[i * 3] * k;
    pos[i * 3 + 1] = Math.max(0, y - nrm[i * 3 + 1] * k);
    pos[i * 3 + 2] = z - nrm[i * 3 + 2] * k;
    const tone = fbm(x / 2.3 + 51.3, y / 2.3, z / 2.3 - 7.7, seed + 7);
    const h = Math.min(Math.max(y / H, 0), 1);
    let c = (1 + cv * 1.6 * (tone - 0.5) - cv * 0.6 * (b - 0.5)) * (0.78 + 0.22 * h * h * (3 - 2 * h));
    if (!surface) {
      colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = Math.max(0.05, c);
      continue;
    }
    const g = Math.min(Math.max(pos[i * 3 + 1], 0), 1);
    c *= (1 - s.depthShade * 0.55 * (1 - g * g * (3 - 2 * g))) * (1 - s.holeShade * (depthOf.get(i) ?? 0));
    const hue = cv * (fbm(x / 3.3 + 13.7, y / 3.3, z / 3.3 + 4.1, seed + 19) - 0.5);
    const [hr, hg, hb] = HUE[s.pattern];
    colors[i * 3] = Math.max(0.03, c * (1 + hue * hr));
    colors[i * 3 + 1] = Math.max(0.03, c * (1 + hue * hg));
    colors[i * 3 + 2] = Math.max(0.03, c * (1 + hue * hb));
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (crypt && depthOf.size) geometry.setAttribute('aBroken', new THREE.BufferAttribute(Float32Array.from({ length: n }, (_, i) => Math.min(1, (depthOf.get(i) ?? 0) * 3)), 1));
  geometry.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const mesh = new THREE.Mesh(geometry, wallMaterial(s, H));
  mesh.name = 'walls';
  const extras = [];
  if (hedge && maze.start && s.fringe > 0) extras.push(buildFringe(geometry, s, H, (i) => depthOf.has(i), seed, rimSpots));
  if (maze.start) {
    const blocked = new Set([...(maze.doors ?? []), ...(maze.movers ?? []), ...(maze.hides ?? [])].map((b) => `${b.x},${b.z}`));
    if (crypt && s.looseBlocks > 0) extras.push(buildPushedBlocks(faces.filter((f) => !blocked.has(`${f.x + f.dx},${f.z + f.dz}`)), s, H, cell, r, seed));
    if (rubble && openings.length) extras.push(buildRubble(openings, pos, s, H, cell, seed));
    if (iceWindow && openings.length) extras.push(buildPanes(openings, pos, s, H));
    if (glacier && s.icicles > 0) extras.push(buildIcicles(geometry, s, H, (i) => depthOf.has(i), seed, r));
  }
  for (const extra of extras) {
    if (extra.name !== 'hedge-fringe') followEnv(extra, mesh);
    mesh.add(extra);
  }
  if (extras.length) geometry.addEventListener('dispose', () => extras.forEach((e) => { e.geometry.dispose(); e.material.dispose(); e.dispose?.(); }));
  return mesh;
}
