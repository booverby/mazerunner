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

// Cartoon props in the corners of floor cells, next to a wall. They are only for looks and block nothing.
export function createDecor(maze, config) {
  const { cell } = config.size;
  const want = { pumpkins: 0, graves: 0, seed: 1, ...config.decor };
  const group = new THREE.Group();
  const owned = [];
  const own = (thing) => { owned.push(thing); return thing; };
  const total = Math.max(0, Math.round(want.pumpkins)) + Math.max(0, Math.round(want.graves));
  const dispose = () => {
    group.removeFromParent();
    for (const thing of owned) thing.dispose();
    owned.length = 0;
  };
  if (!total) return { group, dispose };

  const taken = new Set([maze.start, maze.exit, ...maze.keys, ...maze.doors, ...maze.movers, ...maze.hides].map((c) => `${c.x},${c.z}`));
  const spots = [];
  for (let z = 0; z < maze.height; z++)
    for (let x = 0; x < maze.width; x++) {
      if (maze.isWall(x, z) || taken.has(`${x},${z}`)) continue;
      for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        if (maze.isWall(x + dx, z) && maze.isWall(x, z + dz)) spots.push({ x, z, dx, dz });
      }
    }
  const rng = seeded(want.seed * 131 + 7);
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }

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
  });
  return { group, dispose };
}
