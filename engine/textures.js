import * as THREE from 'three';

// Procedural wall surfaces made at runtime from numbers only, so they also build in node. Cached per pattern and size.
const cache = new Map();

export function hash3(x, y, z, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Value noise over the unit square that repeats every px by py cells, so textures tile without seams.
export function pnoise(u, v, px, py, seed) {
  const gx = u * px, gy = v * py, ix = Math.floor(gx), iy = Math.floor(gy);
  const fx = gx - ix, fy = gy - iy, a = fx * fx * (3 - 2 * fx), b = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % px) + px) % px, y0 = ((iy % py) + py) % py, x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
  const c00 = hash3(x0, y0, 0, seed), c10 = hash3(x1, y0, 0, seed), c01 = hash3(x0, y1, 0, seed), c11 = hash3(x1, y1, 0, seed);
  return (c00 * (1 - a) + c10 * a) * (1 - b) + (c01 * (1 - a) + c11 * a) * b;
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const byte = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);

export function dataTexture(data, size) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const sizeOf = (requested) => 2 ** Math.round(Math.log2(Math.min(1024, Math.max(256, requested || 512))));

// Normal map from a wrapping height field; alpha carries the roughness.
function normals(height, rough, N, strength) {
  const out = new Uint8Array(N * N * 4), k = strength * (N / 512);
  const at = (x, y) => height[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x, sx = (at(x + 1, y) - at(x - 1, y)) * k, sy = (at(x, y + 1) - at(x, y - 1)) * k;
      const len = Math.hypot(sx, sy, 1);
      out[i * 4] = byte(-sx / len * 0.5 + 0.5);
      out[i * 4 + 1] = byte(-sy / len * 0.5 + 0.5);
      out[i * 4 + 2] = byte(1 / len * 0.5 + 0.5);
      out[i * 4 + 3] = byte(rough[i]);
    }
  return out;
}

// Rows of dressed stone blocks in a running bond, one tile. Also used to line pushed-out blocks up with the texture.
const ROWS = 6;
function cryptLayout() {
  if (cache.has('cryptLayout')) return cache.get('cryptLayout');
  let i = 0;
  const rnd = () => hash3(i++, 61, 3, 517);
  const tall = Array.from({ length: ROWS }, () => 0.8 + rnd() * 0.4), total = tall.reduce((a, b) => a + b, 0);
  let v = 0, id = 0;
  const rows = tall.map((t) => {
    const row = { v0: v, v1: v + t / total, offset: rnd(), blocks: [] };
    v = row.v1;
    let u = 0;
    for (;;) {
      const w = 0.15 + rnd() * 0.2, last = 1 - u - w < 0.12;
      row.blocks.push({ u0: u, u1: last ? 1 : u + w, id: id++, tone: 0.78 + rnd() * 0.4, hue: rnd() - 0.5, chip: 0.5 + rnd(),
        tilt: rnd() - 0.5, missing: false, cracked: rnd() < 0.3 });
      if (last) break;
      u += w;
    }
    return row;
  });
  rows[ROWS - 1].v1 = 1;
  for (const [r, b] of [[1, 2], [4, 3]]) rows[r].blocks[b % rows[r].blocks.length].missing = true;
  cache.set('cryptLayout', rows);
  return rows;
}

// The block under tile coordinates (u, v), in the same repeat of the tile.
export function cryptBlockAt(u, v) {
  const rows = cryptLayout(), tv = Math.floor(v), fv = v - tv;
  const row = rows.find((r) => fv < r.v1) ?? rows[ROWS - 1];
  const uu = u - row.offset, tu = Math.floor(uu), fu = uu - tu;
  const block = row.blocks.find((b) => fu < b.u1) ?? row.blocks[row.blocks.length - 1];
  return { u0: tu + row.offset + block.u0, u1: tu + row.offset + block.u1, v0: tv + row.v0, v1: tv + row.v1, block };
}
export const CRYPT_MORTAR = 0.0045;

function cryptTextures(N) {
  const rows = cryptLayout(), M = CRYPT_MORTAR, C = 0.012, BEVEL = 0.009;
  const col = new Uint8Array(N * N * 4), height = new Float32Array(N * N), rough = new Float32Array(N * N);
  for (let py = 0; py < N; py++) {
    const v = (py + 0.5) / N, row = rows.find((r) => v < r.v1) ?? rows[ROWS - 1];
    for (let px = 0; px < N; px++) {
      const u = (px + 0.5) / N, uu = (((u - row.offset) % 1) + 1) % 1;
      const b = row.blocks.find((q) => uu < q.u1) ?? row.blocks[row.blocks.length - 1];
      const ex = Math.min(uu - b.u0, b.u1 - uu) - M, ey = Math.min(v - row.v0, row.v1 - v) - M;
      let e = ex > C || ey > C ? Math.min(ex, ey) : C - Math.hypot(C - ex, C - ey);
      const n1 = pnoise(u, v, 40, 40, 3), n2 = pnoise(u, v, 150, 150, 4), n3 = pnoise(u, v, 300, 300, 5), und = pnoise(u, v, 12, 12, 6);
      e -= b.chip * (0.009 * n1 * n1 * n1 + 0.002 * n2);
      const face = smooth(0, BEVEL, e);
      const pit = smooth(0.8, 0.92, n3) * face;
      let crack = 0;
      if (b.cracked) {
        const r = 1 - Math.abs(2 * pnoise(u + 0.015 * n1, v, 9, 9, 20 + b.id) - 1);
        crack = smooth(0.955, 0.985, r) * face;
      }
      const faceH = 0.72 + 0.12 * und + 0.06 * n3 + 0.05 * n2 + 0.06 * b.tilt * ((uu - b.u0) / (b.u1 - b.u0) - 0.5);
      let h = (0.12 + 0.08 * n2) * (1 - face) + faceH * face - 0.4 * crack - 0.08 * pit;
      let stone = b.tone * (0.8 + 0.36 * und) * (0.86 + 0.28 * n3) * (0.9 + 0.2 * n1) + 0.1 * face * (1 - smooth(0, 0.02, e));
      const mortar = 0.6 + 0.14 * n2;
      let c = (mortar * (1 - face) + stone * face) * (1 - 0.6 * crack) * (1 - 0.3 * pit);
      let cavity = face * (1 - crack) * (1 - 0.4 * pit);
      if (b.missing) {
        const deep = smooth(0.004, 0.022, e);
        h = h * (1 - deep) + (0.02 + 0.1 * n1 * n2) * deep;
        c = c * (1 - deep) + (0.2 + 0.15 * n2) * deep;
        cavity *= 1 - 0.85 * deep;
      }
      const hue = b.hue * face, i = py * N + px;
      col[i * 4] = byte(c * (1.02 + 0.12 * hue + 0.04 * (1 - face)) * 0.5);
      col[i * 4 + 1] = byte(c * 0.5);
      col[i * 4 + 2] = byte(c * (1 - 0.14 * hue - 0.1 * (1 - face)) * 0.5);
      col[i * 4 + 3] = byte(cavity);
      height[i] = h;
      rough[i] = face > 0.5 ? 0.78 + 0.22 * n2 : 1;
    }
  }
  return { map: dataTexture(col, N), normal: dataTexture(normals(height, rough, N, 7), N) };
}

// Wraps a pixel stamp around the tile edges.
function stamp(N, cx, cy, reach, fn) {
  for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++)
    for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) fn((((y % N) + N) % N) * N + (((x % N) + N) % N), x - cx, y - cy);
}

function glacierTextures(N) {
  const sc = N / 1024, bub = new Float32Array(N * N), dome = new Float32Array(N * N), crack = new Float32Array(N * N);
  let k = 0;
  const rnd = () => hash3(k++, 23, 71, 389);
  for (let c = 0; c < 70; c++) {
    const cx = rnd() * N, cy = rnd() * N, spread = (20 + rnd() * 60) * sc;
    for (let i = 0; i < 22; i++) {
      const r = (1.2 + 5 * rnd() ** 3) * sc, x = cx + (rnd() - 0.5) * spread * 2, y = cy + (rnd() - 0.5) * spread * 0.6;
      stamp(N, x, y, r + 1, (p, dx, dy) => {
        const d = Math.hypot(dx, dy) / r;
        if (d >= 1) return;
        bub[p] = Math.max(bub[p], 0.06 + 0.2 * smooth(0.5, 0.95, d));
        dome[p] = Math.max(dome[p], Math.sqrt(1 - d * d));
      });
    }
  }
  const line = (x0, y0, x1, y1, w) => {
    const lx = x1 - x0, ly = y1 - y0, l2 = lx * lx + ly * ly || 1;
    const steps = Math.ceil(Math.hypot(lx, ly) / (w * 2 + 2));
    for (let s = 0; s <= steps; s++) {
      const mx = x0 + (lx * s) / steps, my = y0 + (ly * s) / steps;
      stamp(N, mx, my, w + 2, (p, dx, dy) => {
        const px = mx + dx, py = my + dy, t = Math.max(0, Math.min(1, ((px - x0) * lx + (py - y0) * ly) / l2));
        const d = Math.hypot(px - x0 - lx * t, py - y0 - ly * t);
        crack[p] = Math.max(crack[p], 1 - smooth(w * 0.4, w + 1, d));
      });
    }
  };
  const walk = (x, y, a, segs, len, w) => {
    for (let s = 0; s < segs; s++) {
      a += (rnd() - 0.5) * 0.9;
      const nx = x + Math.cos(a) * len, ny = y + Math.sin(a) * len;
      line(x, y, nx, ny, w);
      if (rnd() < 0.25) walk(nx, ny, a + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd() * 0.6), Math.ceil(segs / 3), len * 0.6, w * 0.6);
      x = nx; y = ny;
    }
  };
  for (let c = 0; c < 16; c++) walk(rnd() * N, rnd() * N, rnd() * Math.PI * 2, 6 + Math.floor(rnd() * 6), (24 + rnd() * 30) * sc, (0.6 + rnd() * 1.1) * sc);
  const col = new Uint8Array(N * N * 4), height = new Float32Array(N * N), rough = new Float32Array(N * N);
  for (let py = 0; py < N; py++) {
    const v = (py + 0.5) / N;
    for (let px = 0; px < N; px++) {
      const u = (px + 0.5) / N, i = py * N + px;
      const vv = v + 0.05 * (pnoise(u, v, 3, 3, 1) - 0.5);
      const strata = 0.6 * pnoise(u, vv, 2, 11, 2) + 0.4 * pnoise(u, vv, 3, 29, 3);
      const band = Math.abs((((vv * 7 + 0.6 * pnoise(u, v, 2, 4, 9)) % 1) + 1) % 1 - 0.5);
      const layer = smooth(0.43, 0.5, band);
      const fine = pnoise(u, v, 180, 180, 6), fine2 = pnoise(u, v, 90, 90, 7);
      const frost = smooth(0.5, 0.9, 0.5 * pnoise(u, v, 4, 4, 4) + 0.3 * pnoise(u, v, 11, 11, 5) + 0.2 * pnoise(u, v, 37, 37, 8) + 0.12 * layer);
      const clear = 1 - frost, cr = crack[i];
      const broad = pnoise(u, vv, 1, 4, 10);
      let a = 0.42 + 0.28 * strata + 0.3 * broad + 0.16 * layer * clear;
      a = a * clear + (0.85 + 0.15 * fine) * frost + 0.12 * cr + bub[i] * clear;
      col[i * 4] = byte(a * (0.84 + 0.16 * frost) * 0.5);
      col[i * 4 + 1] = byte(a * (0.95 + 0.05 * frost) * 0.5);
      col[i * 4 + 2] = byte(a * 1.06 * 0.5);
      col[i * 4 + 3] = byte(clear * (1 - 0.6 * cr));
      height[i] = 0.3 + 0.03 * strata + frost * (0.2 + 0.25 * fine + 0.15 * fine2) - 0.22 * cr + 0.12 * dome[i] * clear;
      rough[i] = frost;
    }
  }
  return { map: dataTexture(col, N), normal: dataTexture(normals(height, rough, N, 4), N) };
}

export function surfaceTextures(pattern, requested) {
  const N = sizeOf(requested), key = `${pattern}:${N}`;
  if (!cache.has(key)) cache.set(key, pattern === 'glacier' ? glacierTextures(N) : cryptTextures(N));
  return cache.get(key);
}

// R: thin vertical streaks, G: big blotches, B: small specks (the ice's inner bubbles), A: slow variation.
export function maskTexture() {
  if (cache.has('mask')) return cache.get('mask');
  const N = 256, out = new Uint8Array(N * N * 4), specks = new Float32Array(N * N);
  let k = 0;
  const rnd = () => hash3(k++, 9, 13, 733);
  for (let i = 0; i < 260; i++) {
    const r = 1.6 + 2.6 * rnd() ** 2, x = rnd() * N, y = rnd() * N;
    stamp(N, x, y, r + 1, (p, dx, dy) => { specks[p] = Math.max(specks[p], 1 - smooth(r * 0.5, r, Math.hypot(dx, dy))); });
  }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N, v = (y + 0.5) / N, i = (y * N + x) * 4;
      out[i] = byte(0.6 * pnoise(u, v, 48, 2, 31) + 0.4 * pnoise(u, v, 96, 3, 32));
      out[i + 1] = byte(0.5 * pnoise(u, v, 4, 4, 33) + 0.3 * pnoise(u, v, 8, 8, 34) + 0.2 * pnoise(u, v, 16, 16, 35));
      out[i + 2] = byte(specks[y * N + x] * 0.85 + 0.15 * pnoise(u, v, 24, 24, 37));
      out[i + 3] = byte(0.7 * pnoise(u, v, 24, 2, 36) + 0.3 * pnoise(u, v, 64, 64, 38));
    }
  const t = dataTexture(out, N);
  cache.set('mask', t);
  return t;
}
