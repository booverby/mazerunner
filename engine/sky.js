import * as THREE from 'three';
import { seeded } from './monsters.js';

const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
`;
const DIR_VERTEX = `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const linear = (color) => new THREE.Color(color);

export function moonDirection(sky = {}) {
  const azimuth = THREE.MathUtils.degToRad(sky.moonAzimuth ?? 215);
  const elevation = THREE.MathUtils.degToRad(sky.moonElevation ?? 32);
  return new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
}

// A night sky dome that follows the camera: gradient, moon with halo, twinkling stars and thin drifting clouds.
// It ignores fog, so hedges far away stand out as dark shapes against it.
export function createSky(sky = {}, graphics) {
  const group = new THREE.Group();
  const owned = [];
  const own = (thing) => { owned.push(thing); return thing; };
  const moonDir = moonDirection(sky);
  const time = { value: 0 };
  const moonColor = linear(sky.moonColor ?? '#dfe6ff');

  const domeMat = own(new THREE.ShaderMaterial({
    uniforms: {
      zenith: { value: linear(sky.zenithColor ?? '#05061a') },
      horizon: { value: linear(sky.horizonColor ?? '#2a2550') },
      below: { value: linear(sky.groundColor ?? '#050409') },
      moonColor: { value: moonColor },
      moonDir: { value: moonDir },
      moonSize: { value: THREE.MathUtils.degToRad(sky.moonSize ?? 4.2) },
      moonOn: { value: sky.moon === false ? 0 : 1 },
      moonGlow: { value: sky.moonGlow ?? 1 },
    },
    vertexShader: DIR_VERTEX,
    fragmentShader: `
      uniform vec3 zenith, horizon, below, moonColor, moonDir; uniform float moonSize, moonOn, moonGlow;
      varying vec3 vDir;
      ${NOISE}
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizon, zenith, pow(h, 0.5));
        col = mix(col, below, smoothstep(0.0, -0.12, d.y));
        float ang = acos(clamp(dot(d, moonDir), -1.0, 1.0));
        col += moonColor * moonOn * moonGlow * (0.3 * exp(-ang * ang / (moonSize * moonSize * 5.0)) + 0.1 * exp(-ang * 4.0));
        vec3 right = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)));
        vec3 up = cross(right, moonDir);
        vec2 m = vec2(dot(d, right), dot(d, up)) / moonSize;
        float disc = smoothstep(1.0, 0.94, length(m)) * step(0.0, dot(d, moonDir));
        float maria = fbm(m * 2.2 + 3.0);
        float shade = 0.62 + 0.38 * smoothstep(0.4, 0.6, maria) - 0.15 * dot(m, m);
        col = mix(col, moonColor * 1.5 * shade, disc * moonOn);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  }));
  const dome = new THREE.Mesh(own(new THREE.SphereGeometry(300, 48, 24)), domeMat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  group.add(dome);

  const starCount = Math.max(0, Math.round(sky.stars ?? 400));
  let stars = null;
  if (starCount) {
    const rng = seeded(sky.seed ?? 5);
    const positions = [];
    const extra = [];
    for (let i = 0; i < starCount; i++) {
      const y = 0.06 + Math.pow(rng(), 0.8) * 0.94;
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      positions.push(Math.cos(a) * r * 280, y * 280, Math.sin(a) * r * 280);
      const bright = Math.pow(rng(), 3);
      extra.push(1.2 + bright * 2.6, 0.4 + bright * 1.6, rng() < 0.35 ? 1 : 0, rng() * 6.28);
    }
    const geometry = own(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('star', new THREE.Float32BufferAttribute(extra, 4));
    stars = new THREE.Points(geometry, own(new THREE.ShaderMaterial({
      uniforms: { time, ratio: { value: 1 }, moonDir: { value: moonDir } },
      vertexShader: `
        attribute vec4 star; uniform float time, ratio; uniform vec3 moonDir; varying float vLight;
        void main() {
          vec3 d = normalize(position);
          float twinkle = star.z > 0.5 ? 0.55 + 0.45 * sin(time * (1.3 + star.w) + star.w * 7.0) : 1.0;
          vLight = star.y * twinkle * smoothstep(0.05, 0.3, d.y) * smoothstep(0.08, 0.3, acos(dot(d, moonDir)));
          gl_PointSize = star.x * ratio;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying float vLight;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * vLight * smoothstep(1.0, 0.2, r), 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })));
    stars.renderOrder = -9;
    stars.frustumCulled = false;
    group.add(stars);
  }

  const cover = sky.clouds ?? 0.4;
  if (cover > 0) {
    const clouds = new THREE.Mesh(own(new THREE.SphereGeometry(290, 48, 24)), own(new THREE.ShaderMaterial({
      uniforms: {
        time, cover: { value: cover }, moonDir: { value: moonDir }, moonColor: { value: moonColor },
        tint: { value: linear(sky.cloudColor ?? '#1b1a33') },
      },
      vertexShader: DIR_VERTEX,
      fragmentShader: `
        uniform float time, cover; uniform vec3 moonDir, moonColor, tint; varying vec3 vDir;
        ${NOISE}
        void main() {
          vec3 d = normalize(vDir);
          vec2 p = d.xz / (d.y + 0.18);
          p = vec2(p.x * 0.6, p.y * 2.2) + vec2(time * 0.012, time * 0.004);
          float n = fbm(p * 1.4) * 0.75 + fbm(p * 5.0 + 9.0) * 0.25;
          float a = smoothstep(1.0 - cover * 0.75, 1.0 - cover * 0.35, n) * smoothstep(0.02, 0.2, d.y) * 0.85;
          float near = pow(max(dot(d, moonDir), 0.0), 40.0);
          vec3 col = tint + moonColor * (0.25 * near + 0.05) * (1.2 - a);
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    })));
    clouds.renderOrder = -8;
    clouds.frustumCulled = false;
    group.add(clouds);
  }

  let shownStars = starCount;
  return {
    group,
    moonDir,
    setGraphics(preset) {
      shownStars = Math.round(starCount * preset.stars);
      stars?.geometry.setDrawRange(0, shownStars);
    },
    update(dt, camera, pixelRatio) {
      time.value += dt;
      group.position.copy(camera.position);
      if (stars) stars.material.uniforms.ratio.value = pixelRatio;
    },
    dispose() {
      group.removeFromParent();
      for (const thing of owned) thing.dispose();
    },
  };
}
