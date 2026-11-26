import * as THREE from 'three';

export const KEY_DEFAULTS = {
  a: { name: 'Red', color: '#e53935' },
  b: { name: 'Yellow', color: '#fdd835' },
  c: { name: 'Blue', color: '#1e88e5' },
};
const MOVING_DEFAULTS = { upTime: 4, downTime: 3, moveTime: 1 };
const DOOR_TIME = 0.6;
const PASSABLE = 0.15;
const HINT_GAP = 2.5;

function doorTexture(color) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  const base = new THREE.Color(color);
  g.fillStyle = base.clone().multiplyScalar(0.35).getStyle();
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = base.getStyle();
  g.fillRect(12, 12, 104, 104);
  g.fillStyle = base.clone().multiplyScalar(0.6).getStyle();
  for (const x of [38, 64, 90]) g.fillRect(x - 2, 12, 4, 104);
  g.fillStyle = '#111';
  g.beginPath();
  g.arc(64, 56, 9, 0, Math.PI * 2);
  g.moveTo(58, 60);
  g.lineTo(70, 60);
  g.lineTo(74, 82);
  g.lineTo(54, 82);
  g.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Keys, locked doors and moving walls of one level. Built once per level; reset() puts everything back.
export function createEntities(maze, config, { keyModel = null, doorModel = null, moverTemplate = null } = {}) {
  const { cell, wallHeight } = config.size;
  const timing = { ...MOVING_DEFAULTS, ...config.rules?.movingWalls };
  const group = new THREE.Group();
  const owned = [];
  const own = (thing) => { owned.push(thing); return thing; };
  const keyInfo = (id) => ({ id, ...KEY_DEFAULTS[id], ...config.keys?.[id] });
  const place = (obj, c, y = 0) => { obj.position.set((c.x + 0.5) * cell, y, (c.z + 0.5) * cell); group.add(obj); return obj; };
  const cellKey = (x, z) => `${x},${z}`;
  const blockers = new Map();

  const materials = new Map();
  const keyMaterial = (color) => {
    if (!materials.has(color)) {
      materials.set(color, own(new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.35, metalness: 0.5, roughness: 0.35,
      })));
    }
    return materials.get(color);
  };
  let keyParts = null;
  const builtInKey = (color) => {
    keyParts ??= [
      [own(new THREE.TorusGeometry(0.16, 0.05, 10, 24)), -0.24, 0, 0],
      [own(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 10)), 0.1, 0, Math.PI / 2],
      [own(new THREE.BoxGeometry(0.05, 0.13, 0.05)), 0.3, -0.08, 0],
      [own(new THREE.BoxGeometry(0.05, 0.09, 0.05)), 0.19, -0.06, 0],
    ];
    const key = new THREE.Group();
    for (const [geometry, x, y, rz] of keyParts) {
      const part = new THREE.Mesh(geometry, keyMaterial(color));
      part.position.set(x, y, 0);
      part.rotation.z = rz;
      key.add(part);
    }
    key.scale.setScalar(1.3);
    key.rotation.x = 0.35;
    return key;
  };

  // The stand under a key: a themed base, a ring and a beam in the key's colour, and sparkles around it.
  const stand = { style: 'stone', color: '#8a8580', ...config.pedestal };
  const standMat = own(new THREE.MeshStandardMaterial({ color: stand.color, roughness: stand.style === 'crystal' ? 0.15 : 0.85, flatShading: stand.style !== 'cauldron' }));
  const standGeo = {
    stone: [[own(new THREE.CylinderGeometry(0.62, 0.72, 0.16, 8)), 0.08], [own(new THREE.CylinderGeometry(0.34, 0.44, 0.38, 8)), 0.35], [own(new THREE.CylinderGeometry(0.52, 0.4, 0.1, 8)), 0.59]],
    stump: [[own(new THREE.CylinderGeometry(0.5, 0.78, 0.2, 7)), 0.1], [own(new THREE.CylinderGeometry(0.42, 0.5, 0.44, 9)), 0.42]],
    crystal: [[own(new THREE.CylinderGeometry(0.6, 0.7, 0.12, 6)), 0.06], [own(new THREE.CylinderGeometry(0.2, 0.46, 0.52, 6)), 0.38]],
    cauldron: [[own(new THREE.SphereGeometry(0.5, 18, 12, 0, Math.PI * 2, Math.PI * 0.28, Math.PI * 0.72)), 0.42], [own(new THREE.TorusGeometry(0.42, 0.06, 8, 20).rotateX(Math.PI / 2)), 0.62]],
  };
  const ringGeo = own(new THREE.TorusGeometry(0.5, 0.035, 8, 40).rotateX(Math.PI / 2));
  const beamGeo = own(new THREE.CylinderGeometry(0.05, 0.3, wallHeight * 1.6, 12, 1, true).translate(0, wallHeight * 0.8, 0));
  const brewGeo = own(new THREE.CircleGeometry(0.4, 20).rotateX(-Math.PI / 2));
  const SPARKS = 18;
  const glowMaterial = (color, opacity) => own(new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  }));
  const buildStand = (color, c) => {
    const base = new THREE.Group();
    for (const [geometry, y] of standGeo[stand.style] ?? standGeo.stone) {
      const part = new THREE.Mesh(geometry, standMat);
      part.position.y = y;
      base.add(part);
    }
    const top = stand.style === 'cauldron' ? 0.6 : 0.66;
    const glow = new THREE.Group();
    const ring = new THREE.Mesh(ringGeo, glowMaterial(color, 0.9));
    ring.position.y = top + 0.04;
    const beam = new THREE.Mesh(beamGeo, glowMaterial(color, 0.16));
    beam.position.y = top;
    glow.add(ring, beam);
    if (stand.style === 'cauldron') {
      const brew = new THREE.Mesh(brewGeo, glowMaterial(stand.brew ?? '#6dff3a', 0.8));
      brew.position.y = 0.6;
      glow.add(brew);
    }
    const spots = new Float32Array(SPARKS * 3);
    const sparkGeo = own(new THREE.BufferGeometry());
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(spots, 3));
    const sparks = new THREE.Points(sparkGeo, own(new THREE.PointsMaterial({
      color, size: 0.09, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    })));
    sparks.frustumCulled = false;
    glow.add(sparks);
    base.add(glow);
    place(base, c);
    return { glow, ring, sparks, spots, top };
  };
  const moveSparks = (k) => {
    const { spots, sparks, ring, top } = k.stand;
    for (let i = 0; i < SPARKS; i++) {
      const a = k.spin * (0.5 + (i % 5) * 0.12) + i * 2.4;
      const rise = (k.spin * (0.25 + (i % 4) * 0.07) + i * 0.37) % 1;
      const r = 0.55 - rise * 0.3;
      spots[i * 3] = Math.cos(a) * r;
      spots[i * 3 + 1] = top + rise * 1.5;
      spots[i * 3 + 2] = Math.sin(a) * r;
    }
    sparks.geometry.attributes.position.needsUpdate = true;
    ring.scale.setScalar(1 + Math.sin(k.spin * 2.5) * 0.08);
  };

  const keys = maze.keys.map((k) => {
    const info = keyInfo(k.id);
    const holder = new THREE.Group();
    holder.add(keyModel ? keyModel.clone() : builtInKey(info.color));
    const light = new THREE.PointLight(info.color, 7, cell * 2.2);
    light.position.y = 0.3;
    holder.add(light);
    return { ...k, taken: false, mesh: place(holder, k), light, spin: Math.random() * Math.PI * 2, stand: buildStand(info.color, k) };
  });

  let doorGeometry = null;
  const doors = maze.doors.map((d) => {
    let mesh;
    if (doorModel) {
      mesh = doorModel.clone();
    } else {
      doorGeometry ??= own(new THREE.BoxGeometry(cell - 0.04, wallHeight, cell - 0.04).translate(0, wallHeight / 2, 0));
      const map = own(doorTexture(keyInfo(d.id).color));
      mesh = new THREE.Mesh(doorGeometry, own(new THREE.MeshStandardMaterial({
        map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.12, roughness: 0.6, metalness: 0.1,
      })));
    }
    const door = { ...d, kind: 'door', height: 1, opening: false, mesh: place(mesh, d) };
    blockers.set(cellKey(d.x, d.z), door);
    return door;
  });

  const movers = maze.movers.map((m) => {
    const mover = { ...m, kind: 'mover', height: 1, phase: 'up', timer: 0, mesh: moverTemplate ? place(moverTemplate.clone(), m) : null };
    blockers.set(cellKey(m.x, m.z), mover);
    return mover;
  });

  const held = [];
  let hintWait = 0;
  const sink = (thing) => {
    if (!thing.mesh) return;
    thing.mesh.position.y = -(1 - thing.height) * (wallHeight + 0.02);
    thing.mesh.visible = thing.height > 0;
  };
  const overlaps = (player, c) => {
    const r = player.settings.radius;
    return player.x + r > c.x * cell && player.x - r < (c.x + 1) * cell
      && player.z + r > c.z * cell && player.z - r < (c.z + 1) * cell;
  };
  const near = (player, c) => Math.hypot(player.x - (c.x + 0.5) * cell, player.z - (c.z + 0.5) * cell) < cell * 3;

  const entities = {
    group,
    keyInfo,
    onEvent: () => {},
    // Set by the level when something else (a monster) can stand in a lowered moving wall.
    occupied: () => false,
    get held() { return [...held]; },
    get keys() { return keys.map(({ id, x, z, taken }) => ({ id, x, z, taken })); },
    get doors() { return doors.map(({ id, x, z, height }) => ({ id, x, z, open: height === 0, height })); },
    get movers() {
      return movers.map(({ x, z, startsUp, height, phase }) => ({ x, z, startsUp, height, phase, blocking: height >= PASSABLE }));
    },

    blocks(x, z) {
      const thing = blockers.get(cellKey(x, z));
      if (!thing) return false;
      return thing.kind === 'mover' ? thing.height >= PASSABLE : thing.height > 0;
    },

    // Monsters only walk through doors that are fully open and moving walls that are fully down.
    blocksMonster(x, z) {
      const thing = blockers.get(cellKey(x, z));
      if (!thing) return false;
      return thing.kind === 'mover' ? thing.phase !== 'down' : thing.height > 0;
    },

    reset() {
      held.length = 0;
      hintWait = 0;
      for (const k of keys) {
        k.taken = false;
        k.mesh.visible = true;
        k.light.intensity = 7;
        k.mesh.position.y = 1.3;
        k.stand.glow.visible = true;
        moveSparks(k);
      }
      for (const d of doors) Object.assign(d, { height: 1, opening: false });
      for (const m of movers) {
        Object.assign(m, m.startsUp
          ? { height: 1, phase: 'up', timer: timing.upTime }
          : { height: 0, phase: 'down', timer: timing.downTime });
      }
      [...doors, ...movers].forEach(sink);
    },

    // The player's bumped cells (from its last move) decide which doors were touched.
    update(dt, player) {
      hintWait = Math.max(0, hintWait - dt);
      const here = player.currentCell();
      for (const k of keys) {
        if (k.taken) continue;
        k.spin += dt;
        k.mesh.rotation.y = k.spin * 0.8;
        k.mesh.position.y = 1.3 + Math.sin(k.spin * 2) * 0.08;
        moveSparks(k);
        if (here.x === k.x && here.z === k.z) {
          k.taken = true;
          k.mesh.visible = false;
          k.light.intensity = 0;
          k.stand.glow.visible = false;
          if (!held.includes(k.id)) held.push(k.id);
          entities.onEvent('gotKey', keyInfo(k.id));
        }
      }
      for (const d of doors) {
        if (d.opening) {
          d.height = Math.max(0, d.height - dt / DOOR_TIME);
          sink(d);
        } else if (player.bumped.has(cellKey(d.x, d.z))) {
          if (held.includes(d.id)) {
            d.opening = true;
            entities.onEvent('doorOpen', keyInfo(d.id));
          } else if (hintWait === 0) {
            hintWait = HINT_GAP;
            entities.onEvent('needKey', keyInfo(d.id));
          }
        }
      }
      for (const m of movers) {
        m.timer -= dt;
        if (m.phase === 'up' && m.timer <= 0) {
          m.phase = 'sinking';
          if (near(player, m)) entities.onEvent('wallMove');
        } else if (m.phase === 'sinking') {
          m.height = Math.max(0, m.height - dt / timing.moveTime);
          if (m.height === 0) Object.assign(m, { phase: 'down', timer: timing.downTime });
        } else if (m.phase === 'down' && m.timer <= 0 && !overlaps(player, m) && !entities.occupied(m.x, m.z)) {
          m.phase = 'rising';
          if (near(player, m)) entities.onEvent('wallMove');
        } else if (m.phase === 'rising') {
          // Someone stepped in while it was still low: back off instead of trapping them.
          if (overlaps(player, m) || entities.occupied(m.x, m.z)) m.phase = 'sinking';
          else {
            m.height = Math.min(1, m.height + dt / timing.moveTime);
            if (m.height === 1) Object.assign(m, { phase: 'up', timer: timing.upTime });
          }
        }
        sink(m);
      }
    },

    dispose() {
      group.removeFromParent();
      for (const thing of owned) thing.dispose();
      owned.length = 0;
    },
  };
  entities.reset();
  return entities;
}
