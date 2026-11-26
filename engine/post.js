import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export const GRAPHICS_LEVELS = ['low', 'medium', 'high'];
export const GRAPHICS = {
  low: { name: 'low', shadows: 0, post: false, mist: false, stars: 0.4, fireflies: 0.4, pixelRatio: 1, lights: 1, ground: 256, lamps: 2, lampShadows: 0, particles: 0.35, ceiling: 0.5, props: 0.5 },
  medium: { name: 'medium', shadows: 1024, post: true, mist: true, stars: 0.75, fireflies: 0.75, pixelRatio: 1.5, lights: 2, ground: 512, lamps: 3, lampShadows: 0, particles: 0.7, ceiling: 1, props: 1 },
  high: { name: 'high', shadows: 2048, post: true, mist: true, stars: 1, fireflies: 1, pixelRatio: 2, lights: 4, ground: 1024, lamps: 5, lampShadows: 512, particles: 1, ceiling: 1, props: 1 },
};

// A first guess for players who never chose: software renderers, old integrated chips and tiny devices start on Low.
export function detectGraphics(renderer) {
  try {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const maxTexture = renderer.capabilities.maxTextureSize;
    if (/swiftshader|llvmpipe|software|mali-[g4]|adreno.*[3-5]\d\d|powervr/i.test(name)) return 'low';
    if (/intel/i.test(name) && (maxTexture < 16384 || /hd graphics [2-5]\d\d0?/i.test(name))) return 'low';
    if ((navigator.deviceMemory ?? 8) <= 2 || (navigator.hardwareConcurrency ?? 8) <= 2) return 'low';
  } catch {}
  return 'medium';
}

const FinishShader = {
  uniforms: { tDiffuse: { value: null }, vignette: { value: 0.35 }, grain: { value: 0.035 }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float vignette, grain, time; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time * 61.7) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - vignette * smoothstep(0.25, 0.75, length(d * vec2(1.15, 1.0)));
      c.rgb += (hash(gl_FragCoord.xy) - 0.5) * grain;
      gl_FragColor = c;
    }`,
};

// Bloom on bright things, then tone mapping, then a soft vignette and a little film grain.
export function createPost(renderer, scene, camera) {
  let composer = null;
  let bloom = null;
  let finish = null;
  let enabled = false;
  let look = {};
  const build = () => {
    const size = renderer.getSize(new THREE.Vector2());
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(size, 0.5, 0.55, 0.9);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    finish = new ShaderPass(FinishShader);
    composer.addPass(finish);
  };
  const applyLook = () => {
    if (!composer) return;
    bloom.strength = look.bloom ?? 0.5;
    bloom.threshold = look.bloomThreshold ?? 0.9;
    finish.uniforms.vignette.value = look.vignette ?? 0.3;
    finish.uniforms.grain.value = look.grain ?? 0.025;
  };
  return {
    get enabled() { return enabled; },
    setEnabled(on) {
      enabled = Boolean(on);
      if (enabled && !composer) build();
      applyLook();
      this.setSize();
    },
    setLook(next = {}) {
      look = next;
      applyLook();
    },
    setSize() {
      if (!composer) return;
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(innerWidth, innerHeight);
    },
    render(dt) {
      if (enabled) {
        finish.uniforms.time.value = (finish.uniforms.time.value + dt) % 100;
        composer.render(dt);
      } else {
        renderer.setRenderTarget(null);
        renderer.clear();
        renderer.render(scene, camera);
      }
    },
  };
}
