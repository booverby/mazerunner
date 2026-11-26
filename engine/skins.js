import * as THREE from 'three';

export const DEFAULT_SKIN = { id: 'classic', name: 'Classic', lantern: { color: '#ffc861', style: 'classic', model: null }, guideLight: null };
export const LANTERN_STYLES = ['classic', 'orb', 'crystal'];

// Fills in missing parts so every skin has an id, a name, a lantern colour and a known style.
export function readSkins(config) {
  const list = Array.isArray(config.skins) && config.skins.length ? config.skins : [DEFAULT_SKIN];
  return list.map((skin, i) => {
    const lantern = { ...DEFAULT_SKIN.lantern, ...skin.lantern };
    if (!LANTERN_STYLES.includes(lantern.style)) lantern.style = 'classic';
    const id = String(skin.id ?? i + 1);
    return { id, name: skin.name ?? id, lantern, guideLight: skin.guideLight ?? null };
  });
}

const VIEW_FOV = 60;
// A low intensity with linear falloff lights a wall at 1 m without burning it white and still reaches about 15 m.
const BEAM_DEFAULT = { intensity: 11, distance: 22, angle: 0.7, penumbra: 1, decay: 1, near: 2.2 };
let BEAM = { ...BEAM_DEFAULT };

// How far the beam travels before it meets a hedge or the floor, in metres (up to BEAM.near).
function beamReach(player) {
  if (!player.maze) return BEAM.near;
  const dx = -Math.sin(player.yaw), dz = -Math.cos(player.yaw);
  let reach = player.pitch < -0.05 ? (player.settings.eyeHeight ?? 1.6) / Math.sin(-player.pitch) : BEAM.near;
  for (let d = 0.1; d < Math.min(reach, BEAM.near); d += 0.1) {
    if (player.isSolid(Math.floor((player.x + dx * d) / player.cell), Math.floor((player.z + dz * d) / player.cell))) { reach = d; break; }
  }
  return Math.min(reach, BEAM.near);
}
const DEPTH = 0.62;

// The lantern held at the lower right. It lives in its own small scene drawn after the level with a
// fixed field of view, so it never clips into walls and looks the same at every field of view setting.
export function createLantern() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(VIEW_FOV, 1, 0.01, 10);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x223344, 1.2));
  const key = new THREE.DirectionalLight(0xffffff, 0.8);
  key.position.set(-1, 2, 1);
  scene.add(key);
  const holder = new THREE.Group();
  scene.add(holder);
  const inner = new THREE.PointLight(0xffffff, 0.6, 1, 2);
  const world = new THREE.PointLight(0xffffff, 9, 11, 1.6);
  world.position.set(0.3, -0.3, -0.5);
  // The flashlight beam for dark levels; it shines from the hand towards the middle of the view.
  const beam = new THREE.SpotLight(0xffffff, 0, BEAM.distance, BEAM.angle, BEAM.penumbra, BEAM.decay);
  beam.position.set(0.22, -0.18, 0);
  beam.target.position.set(0, -0.4, -12);
  let flashlight = false;
  let current = null;

  const metal = new THREE.MeshStandardMaterial({ color: '#2b2a2e', metalness: 0.6, roughness: 0.45 });
  const glass = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1, transparent: true, opacity: 0.88 });
  const parts = [];
  const part = (geometry, material, x, y, z, parent) => {
    parts.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const styles = {
    classic(g) {
      part(new THREE.CylinderGeometry(0.05, 0.06, 0.02, 16), metal, 0, -0.07, 0, g);
      part(new THREE.CylinderGeometry(0.038, 0.038, 0.11, 16), glass, 0, 0, 0, g);
      for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) part(new THREE.CylinderGeometry(0.004, 0.004, 0.13, 6), metal, x * 0.036, 0, z * 0.036, g);
      part(new THREE.ConeGeometry(0.058, 0.05, 16), metal, 0, 0.08, 0, g);
      part(new THREE.TorusGeometry(0.03, 0.005, 6, 16, Math.PI), metal, 0, 0.11, 0, g);
    },
    orb(g) {
      part(new THREE.SphereGeometry(0.055, 24, 16), glass, 0, 0, 0, g);
      part(new THREE.CylinderGeometry(0.022, 0.03, 0.025, 16), metal, 0, 0.06, 0, g);
      part(new THREE.TorusGeometry(0.026, 0.005, 6, 16), metal, 0, 0.09, 0, g);
    },
    flashlight(g) {
      const tube = part(new THREE.CylinderGeometry(0.03, 0.03, 0.17, 16), metal, 0, 0, 0.05, g);
      const head = part(new THREE.CylinderGeometry(0.05, 0.032, 0.07, 16), metal, 0, 0, -0.07, g);
      const lens = part(new THREE.CylinderGeometry(0.044, 0.044, 0.008, 16), glass, 0, 0, -0.108, g);
      for (const piece of [tube, head, lens]) piece.rotation.x = -Math.PI / 2;
    },
    crystal(g) {
      part(new THREE.OctahedronGeometry(0.05), glass, 0, 0.01, 0, g).scale.set(0.8, 1.7, 0.8);
      part(new THREE.CylinderGeometry(0.035, 0.045, 0.03, 6), metal, 0, -0.075, 0, g);
      part(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 6), metal, 0, -0.13, 0, g);
    },
  };

  let body = null;
  let bobAmp = 0;
  let lastStride = 0;
  let flicker = 0;
  let glare = 1;
  const place = (aspect) => {
    // Keep the lantern inside the view on narrow (phone) screens too.
    const halfWidth = DEPTH * Math.tan(THREE.MathUtils.degToRad(VIEW_FOV / 2)) * aspect;
    holder.userData.base = new THREE.Vector3(Math.min(0.26, halfWidth * 0.68), -0.2, -DEPTH);
    holder.scale.setScalar(Math.min(0.75, 0.5 + 0.25 * aspect / 1.6));
  };
  place(1);

  return {
    scene,
    camera,
    lights: [world, beam, beam.target],
    get flashlight() { return flashlight; },
    // look.flashlight: { intensity, distance, decay } lets a level use a stronger or weaker beam.
    setBeam(settings = {}) {
      BEAM = { ...BEAM_DEFAULT, ...settings };
      Object.assign(beam, { distance: BEAM.distance, decay: BEAM.decay });
    },
    // Dark levels swap the lantern for a flashlight.
    setFlashlight(on) {
      if (flashlight === Boolean(on)) return;
      flashlight = Boolean(on);
      if (current) this.setSkin(...current);
    },
    resize(aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      place(aspect);
    },
    // model: an optional loaded glTF scene; it replaces the built-in shape.
    setSkin(skin, model = null) {
      current = [skin, model];
      const color = new THREE.Color(skin.lantern.color);
      beam.color.copy(color).lerp(new THREE.Color('#ffffff'), 0.7);
      glass.color.copy(color).multiplyScalar(0.6);
      glass.emissive.copy(color);
      inner.color.copy(color);
      world.color.copy(color);
      if (body) holder.remove(body);
      for (const geometry of parts) geometry.dispose();
      parts.length = 0;
      body = new THREE.Group();
      if (flashlight) styles.flashlight(body);
      else if (model) {
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        model.scale.multiplyScalar(0.2 / Math.max(size.x, size.y, size.z, 1e-6));
        box.setFromObject(model);
        model.position.sub(box.getCenter(new THREE.Vector3()));
        body.add(model);
      } else styles[skin.lantern.style](body);
      body.add(inner);
      holder.add(body);
    },
    // Bobs with the distance walked, a little more while sprinting.
    update(dt, player, active) {
      const stepped = player.stride - lastStride;
      lastStride = player.stride;
      const target = active && stepped > 1e-4 ? (player.sprinting ? 0.022 : 0.011) : 0;
      bobAmp += (target - bobAmp) * Math.min(1, dt * 8);
      const phase = player.stride * 1.6;
      flicker += dt;
      const base = holder.userData.base;
      holder.position.set(base.x + Math.cos(phase / 2) * bobAmp * 0.6, base.y - Math.abs(Math.sin(phase / 2)) * bobAmp, base.z);
      holder.rotation.set(flashlight ? 0.05 : 0.12, flashlight ? 0.12 : -0.35, Math.sin(phase / 2) * bobAmp * 2);
      if (body) body.rotation.z = flashlight ? 0 : Math.sin(flicker * 1.7) * 0.04 + Math.sin(phase / 2) * bobAmp * 3;
      const waver = 0.94 + 0.06 * Math.sin(flicker * 9.1) * Math.sin(flicker * 5.3);
      world.intensity = flashlight ? 0.5 : 9 * waver;
      world.distance = flashlight ? 5 : 11;
      // Like eyes adjusting: the beam dims when a hedge is right in front of it, so it never washes out.
      const want = flashlight ? Math.max(0.25, (beamReach(player) / BEAM.near) ** 1.4) : 1;
      glare += (want - glare) * Math.min(1, dt * 6);
      beam.intensity = flashlight ? BEAM.intensity * glare * (0.97 + 0.03 * waver) : 0;
      // The beam sways a little with each step.
      beam.target.position.x = Math.cos(phase / 2) * bobAmp * 14;
    },
    render(renderer) {
      renderer.clearDepth();
      renderer.render(scene, camera);
    },
  };
}

// Recolours the glowing parts of the exit. Model clones share materials with the cache,
// so each glowing material is cloned once per level before it is changed.
export function guideMaterials(exit, own) {
  const found = [];
  exit.traverse((o) => {
    if (!o.isMesh) return;
    const swap = (m) => {
      if (!m.emissive || m.emissive.getHex() === 0) return m;
      const copy = own(m.clone());
      found.push(copy);
      return copy;
    };
    o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
  });
  return found;
}
