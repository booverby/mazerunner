// Records the Horror intro frame by frame from the running game. In the browser console of the game page:
//   const { film } = await import('/tools/intro-film/film.js'); await film();
// Needs receive.mjs running and a 1920x1080 window. Times match the two loud hits in the song (2.2 s and 11.7 s).
const W = 1920, H = 1080, FPS = 30, END = 15.6;
const BARS = Math.round(H * 0.09);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, t) => { const k = clamp01((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
const C = (cellIndex) => (cellIndex + 0.5) * 4;

// Each shot: level, time span, and where the camera is at time t. dark = black over the picture (0..1).
const SHOTS = [
  {
    level: 'garden', from: 0, to: 2.2,
    camera: (t) => ({ x: C(5), z: 5.8, yaw: 0.12 * smooth(0, 2.2, t) - 0.06, pitch: 0.05 }),
    dark: (t) => (t < 1.2 ? 1 : t < 1.3 ? 0.35 : t < 1.42 ? 1 : t < 1.55 ? 0.3 : t < 1.62 ? 0.9 : lerp(0.45, 0.25, smooth(1.62, 2.2, t))),
  },
  {
    level: 'garden', from: 2.2, to: 5.4,
    camera: (t) => {
      const u = (t - 2.2) / 3.2;
      const x = lerp(C(4.6), C(10), u);
      return { x, z: C(1) + Math.sin(u * 5) * 0.15, yaw: -Math.PI / 2 - 0.75 * smooth(0.62, 1, u) + Math.sin(u * 9) * 0.015, pitch: 0.06 - 0.04 * u, bob: x };
    },
    dark: (t) => lerp(0.25, 0, smooth(2.2, 2.45, t)),
  },
  {
    level: 'dungeon', from: 5.4, to: 8.5,
    camera: (t) => {
      const u = (t - 5.4) / 3.1;
      return { x: C(13), z: lerp(C(11) - 0.4, C(8.2), smooth(0, 1, u)), yaw: Math.sin(u * 3) * 0.05, pitch: lerp(0.22, -0.04, smooth(0.15, 0.8, u)), eye: 1.35 };
    },
    dark: (t) => 1 - smooth(5.4, 5.6, t),
  },
  {
    level: 'ice', from: 8.5, to: 11.7,
    // Starts inside the closed stretch of corridor and creeps slowly: passing the side opening at cell 7 fast made the walls smear.
    camera: (t) => ({ x: lerp(C(8) - 1, C(8) + 0.5, smooth(8.5, 11.7, t)), z: C(9), yaw: -Math.PI / 2 + 0.04 * Math.sin(t * 1.3), pitch: 0.02 }),
    dark: (t) => (t < 8.7 ? 1 - smooth(8.5, 8.7, t) : t > 11.38 && t < 11.5 ? 0.75 : t > 11.56 && t < 11.62 ? 0.6 : 0),
    // The Speedster waits out of sight, then is suddenly standing at the far end.
    monster: (t) => ({ spawn: [11, 9], x: t < 10 ? -1000 : C(11), z: C(9), state: 'patrol', speed: 0 }),
  },
  {
    level: 'ice', from: 11.7, to: 13.2,
    camera: (t) => {
      const shake = 0.03 * smooth(12.2, 13, t);
      return { x: C(8) + 0.5, z: C(9) + Math.sin(t * 61) * shake, yaw: -Math.PI / 2 + Math.sin(t * 47) * shake, pitch: 0.02 + Math.sin(t * 53) * shake };
    },
    dark: (t) => (t > 13.1 ? 1 : 0),
    // Up close the flashlight would burn the Speedster white.
    beam: (t) => lerp(1, 0.18, smooth(12.2, 12.95, t)),
    monster: (t) => ({ spawn: [11, 9], x: lerp(C(11), C(8) + 2.3, smooth(11.7, 13.1, t) ** 0.8), z: C(9), state: 'chase', speed: 7 }),
  },
];

function drawTitle(g, t) {
  g.fillStyle = '#03040d';
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.45);
  glow.addColorStop(0, 'rgba(43,39,86,0.7)');
  glow.addColorStop(1, 'rgba(3,4,13,0)');
  g.globalAlpha = smooth(13.3, 14.2, t);
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 190px system-ui, -apple-system, "Helvetica Neue", sans-serif';
  g.shadowColor = '#7ff6ff';
  g.shadowBlur = 40;
  g.fillStyle = '#e4e9ff';
  g.fillText('Mazerunner', W / 2, H / 2 - 30);
  g.shadowBlur = 0;
  g.globalAlpha = smooth(14, 14.8, t);
  g.font = '700 34px system-ui, -apple-system, "Helvetica Neue", sans-serif';
  g.fillStyle = '#7ff6ff';
  g.letterSpacing = '14px';
  g.fillText('RUN. HIDE. SURVIVE.', W / 2, H / 2 + 110);
  g.letterSpacing = '0px';
  g.globalAlpha = 1;
}

// only: a list of frame numbers, to check a few frames before recording them all.
export async function film({ to = 'http://127.0.0.1:5199/frame/', only = null } = {}) {
  const game = window.game;
  const { renderer, camera } = game.view;
  if (innerWidth !== W || innerHeight !== H) throw new Error(`The window must be ${W}x${H}; it is ${innerWidth}x${innerHeight}.`);
  game.settings.setTheme('horror');
  game.setGraphics('high');
  renderer.setPixelRatio(1);
  dispatchEvent(new Event('resize'));
  game.film.begin();
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const g = out.getContext('2d');
  const send = (index) => new Promise((resolve) => out.toBlob(async (blob) => {
    await fetch(to + index, { method: 'POST', body: blob });
    resolve();
  }, 'image/jpeg', 0.93));

  const total = Math.round(END * FPS);
  let loaded = null;
  for (let f = 0; f < total; f++) {
    const t = f / FPS;
    if (only && !only.includes(f)) continue;
    const shot = SHOTS.find((s) => t >= s.from && t < s.to);
    if (!shot) {
      drawTitle(g, t);
      await send(f);
      continue;
    }
    if (loaded !== shot.level) {
      await game.film.load(shot.level);
      loaded = shot.level;
      // Lets fireflies, dust and mist spread out before the first frame.
      for (let i = 0; i < 90; i++) game.film.frame(1 / FPS);
    }
    const cam = shot.camera(t);
    const player = game.player;
    Object.assign(player, { x: cam.x, z: cam.z, yaw: cam.yaw, pitch: cam.pitch });
    const eye = cam.eye ?? player.settings.eyeHeight;
    camera.position.set(cam.x, eye + (cam.bob !== undefined ? Math.sin(cam.bob * 1.6) * 0.035 : 0), cam.z);
    camera.rotation.set(cam.pitch, cam.yaw, 0);
    const monsters = game.film.world.monsters;
    if (shot.monster) {
      const m = shot.monster(t);
      const star = monsters.brain.monsters.find((b) => b.spawn.x === m.spawn[0] && b.spawn.z === m.spawn[1]);
      Object.assign(star, { x: m.x, z: m.z, state: m.state, speed: m.speed, markLeft: 0, facing: Math.atan2(cam.x - m.x, cam.z - m.z) });
    }
    monsters.redraw(1 / FPS);
    game.film.frame(1 / FPS);
    if (shot.beam) for (const light of game.film.lantern.lights) if (light.isLight) light.intensity *= shot.beam(t);
    game.film.draw(1 / FPS);
    g.globalAlpha = 1;
    g.drawImage(renderer.domElement, 0, 0, W, H);
    const dark = clamp01(shot.dark(t));
    if (dark > 0) {
      g.fillStyle = `rgba(0,0,0,${dark})`;
      g.fillRect(0, 0, W, H);
    }
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, BARS);
    g.fillRect(0, H - BARS, W, BARS);
    await send(f);
  }
  return `${total} frames sent`;
}
