// Sound effects through the Web Audio API. Every slot has a built-in placeholder sound,
// so the game is never silent; a file (from the game or an upload) replaces the placeholder.
export const SOUND_SLOTS = [
  { id: 'step', label: 'Player footstep' },
  { id: 'breath', label: 'Breathing (one breath in and out, loops)' },
  { id: 'hit', label: 'Ouch! (a monster hits you)' },
  { id: 'heartbeat', label: 'Heartbeat (one beat)' },
  { id: 'monsterStep', label: 'Monster footstep' },
  { id: 'monsterRun', label: 'Monster footstep while it chases you' },
  { id: 'monsterNoise', label: 'Monster noise during a hunt' },
  { id: 'monsterSpot', label: 'Monster spots you' },
  { id: 'monsterSwing', label: 'Monster swings' },
  { id: 'tick', label: 'Countdown tick' },
  { id: 'key', label: 'Key picked up' },
  { id: 'door', label: 'Door opens' },
  { id: 'wallMove', label: 'Wall moves' },
  { id: 'hide', label: 'Hiding' },
  { id: 'win', label: 'Level won' },
  { id: 'lose', label: 'Level lost' },
];

const TAU = Math.PI * 2;
const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

// One placeholder per slot, as a function of time in seconds. `silly` (the Horror set) is lower and wobblier.
function recipe(name, silly) {
  let low = 0;
  let phase = 0;
  const hiss = (cut) => { low += cut * (Math.random() * 2 - 1 - low); return low; };
  const tone = (hz, sr) => { phase += (TAU * hz) / sr; return Math.sin(phase); };
  const saw = (hz, sr) => { phase += hz / sr; return 2 * (phase % 1) - 1; };
  const fade = (t, dur, attack = 0.01) => Math.min(1, t / attack) * Math.max(0, 1 - t / dur);
  const pitch = silly ? 0.75 : 1;
  const notes = (list, each, t, sr) => {
    const i = Math.min(list.length - 1, Math.floor(t / each));
    return tone(list[i] * pitch, sr) * fade(t - i * each, each * 1.6);
  };
  switch (name) {
    case 'step': return [0.16, (t) => hiss(0.25) * fade(t, 0.12) * 0.9 + Math.sin(TAU * 75 * pitch * t) * fade(t, 0.09) * 0.7];
    case 'monsterRun':
    case 'monsterStep': return [0.32, (t) => Math.sin(TAU * (silly ? 95 - 150 * t : 48) * t) * fade(t, 0.28) + hiss(0.08) * fade(t, 0.2) * 0.8];
    case 'breath': return [2.4, (t) => {
      const breatheIn = t < 1 ? Math.sin(Math.PI * t) ** 2 : 0;
      const breatheOut = t > 1.15 && t < 2.3 ? Math.sin((Math.PI * (t - 1.15)) / 1.15) ** 2 : 0;
      return hiss(breatheIn > 0 ? 0.32 : 0.14) * (breatheIn * 0.8 + breatheOut);
    }];
    case 'hit': return [0.5, (t, sr) => saw((silly ? 520 : 400) - 420 * t + 18 * Math.sin(TAU * 11 * t), sr) * fade(t, 0.5, 0.02) * 0.5];
    case 'heartbeat': return [0.42, (t) => Math.sin(TAU * 52 * t) * fade(t, 0.14) + Math.sin(TAU * 46 * t) * fade(Math.max(0, t - 0.19), 0.16) * (t > 0.19 ? 0.8 : 0)];
    case 'monsterNoise': return silly
      ? [0.9, (t, sr) => { const k = t % 0.18; return tone(430 + 900 * k + 60 * Math.floor(t / 0.18), sr) * fade(k, 0.15) * 0.6; }]
      : [0.9, (t, sr) => saw(68 + 10 * Math.sin(TAU * 3 * t), sr) * (0.6 + 0.4 * Math.sin(TAU * 19 * t)) * fade(t, 0.9, 0.08) * 0.6];
    case 'monsterSpot': return silly
      ? [0.55, (t, sr) => saw(330 - 340 * t + 14 * Math.sin(TAU * 7 * t), sr) * fade(t, 0.55, 0.06) * 0.5]
      : [0.36, (t, sr) => tone(210 + 1100 * t, sr) * fade(t, 0.36, 0.03) * 0.6];
    case 'monsterSwing': return [0.3, (t) => hiss(0.05 + 1.6 * t * (0.3 - t) * 8) * fade(t, 0.3, 0.08)];
    case 'tick': return [0.07, (t) => Math.sin(TAU * 1100 * pitch * t) * fade(t, 0.06, 0.002) * 0.6];
    case 'key': return [0.5, (t, sr) => notes([880, 1320, 1760], 0.11, t, sr) * 0.5];
    case 'door': return [0.6, (t, sr) => saw(85 + 70 * t + 12 * Math.sin(TAU * 23 * t), sr) * fade(t, 0.6, 0.05) * 0.35 + hiss(0.1) * fade(t, 0.5) * 0.4];
    case 'wallMove': return [0.8, (t) => hiss(0.03) * Math.sin((Math.PI * t) / 0.8) * 2.2];
    case 'hide': return [0.35, (t) => hiss(0.5) * Math.sin((Math.PI * t) / 0.35) ** 2 * 0.5];
    case 'win': return [0.9, (t, sr) => notes([523, 659, 784, 1047], 0.16, t, sr) * 0.5];
    case 'lose': return [1.0, (t, sr) => notes([392, 330, 262, 196], 0.22, t, sr) * 0.5];
    default: return [0.1, () => 0];
  }
}

export function placeholder(ctx, name, silly) {
  const [seconds, sample] = recipe(name, silly);
  const sr = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(seconds * sr), sr);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.max(-1, Math.min(1, sample(i / sr, sr)));
  return buffer;
}

export function createAudio() {
  const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  let ctx = null, master = null, world = null;
  let volume = 1;
  let buffers = {};
  let loadId = 0;
  let breath = null;
  let beatWait = 0, noiseWait = 1;
  const lastTake = {};
  // A slot can hold several takes; each play picks a different one than last time.
  const take = (name) => {
    const slot = buffers[name];
    if (!Array.isArray(slot)) return slot;
    let i = Math.floor(Math.random() * slot.length);
    if (slot.length > 1 && i === lastTake[name]) i = (i + 1) % slot.length;
    lastTake[name] = i;
    return slot[i];
  };

  const ensure = () => {
    if (ctx || !Context) return ctx;
    ctx = new Context();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    world = ctx.createGain();
    world.gain.value = 0;
    world.connect(master);
    return ctx;
  };
  const stopBreath = () => {
    try { breath?.source.stop(); } catch {}
    breath = null;
  };
  const startBreath = () => {
    stopBreath();
    if (!buffers.breath) return;
    const source = ctx.createBufferSource();
    source.buffer = take('breath');
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(world);
    source.start();
    breath = { source, gain };
  };

  const audio = {
    get running() { return ctx?.state === 'running'; },
    // files: { slot: full URL, a list of URLs (takes), or null }. Placeholders play at once; files replace them as they finish loading.
    load(files = {}, { silly = false } = {}) {
      if (!ensure()) return;
      const id = ++loadId;
      buffers = Object.fromEntries(SOUND_SLOTS.map(({ id: slot }) => [slot, placeholder(ctx, slot, silly)]));
      startBreath();
      for (const [slot, value] of Object.entries(files)) {
        if (!(slot in buffers)) continue;
        const takes = [];
        for (const url of [value].flat().filter(Boolean)) {
          fetch(url)
            .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`status ${response.status}`))))
            .then((bytes) => ctx.decodeAudioData(bytes))
            .then((buffer) => {
              if (id !== loadId) return;
              takes.push(buffer);
              buffers[slot] = takes;
              if (slot === 'breath') startBreath();
            })
            .catch((error) => console.warn(`Sound: could not load "${slot}" (${url}); the placeholder plays instead.`, error?.message ?? ''));
        }
      }
    },
    // Browsers only start sound after a click or key press; call this from one.
    wake() { ensure()?.resume?.().catch(() => {}); },
    setVolume(v) {
      volume = clamp01(v);
      if (master) master.gain.value = volume;
    },
    // Looping and in-world sounds are only heard while the level runs.
    setActive(on) {
      if (world) world.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.05);
    },
    // at: { x, z } places the sound in the maze, so it comes from a direction and fades with distance.
    play(name, { volume: v = 1, rate = 1, at = null, buffer = take(name) } = {}) {
      if (!audio.running || !buffer) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const gain = ctx.createGain();
      gain.gain.value = v;
      source.connect(gain);
      if (at) {
        const panner = new PannerNode(ctx, {
          panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 4, rolloffFactor: 1.6,
          positionX: at.x, positionY: 1, positionZ: at.z,
        });
        gain.connect(panner).connect(world);
      } else gain.connect(master);
      source.start();
    },
    // For the Admin screen: hear a slot's placeholder without loading a level.
    playPlaceholder(name, silly) {
      if (!ensure()) return;
      audio.wake();
      const source = ctx.createBufferSource();
      source.buffer = placeholder(ctx, name, silly);
      source.connect(master);
      source.start();
    },
    setListener(x, y, z, yaw) {
      if (!ctx) return;
      const l = ctx.listener;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      if (l.positionX) {
        l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z;
        l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz;
        l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
      } else {
        l.setPosition(x, y, z);
        l.setOrientation(fx, 0, fz, 0, 1, 0);
      }
    },
    // breath: 0 rested .. 1 out of breath. danger: 0 .. 1 while hunted. hunters: where the hunting monsters are.
    update(dt, { breath: effort = 0, danger = 0, hunters = [] } = {}) {
      if (!audio.running) return;
      if (breath) {
        const e = clamp01(effort);
        breath.gain.gain.setTargetAtTime(e * e * 1.1, ctx.currentTime, 0.15);
        breath.source.playbackRate.setTargetAtTime(0.85 + 0.75 * e, ctx.currentTime, 0.2);
      }
      beatWait -= dt;
      if (danger > 0.02 && beatWait <= 0) {
        beatWait = 60 / (72 + 90 * danger);
        audio.play('heartbeat', { volume: 0.35 + 0.65 * danger });
      }
      noiseWait -= dt;
      if (hunters.length && noiseWait <= 0) {
        noiseWait = 2.2 - 1.4 * danger + Math.random() * 0.6;
        const who = hunters[Math.floor(Math.random() * hunters.length)];
        audio.play('monsterNoise', { at: who, volume: 0.7 + 0.5 * danger, rate: 0.9 + Math.random() * 0.25 });
      }
    },
    reset() {
      beatWait = 0;
      noiseWait = 1;
    },
  };
  return audio;
}
