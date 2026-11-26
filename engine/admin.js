import { SOUND_SLOTS } from './audio.js';

const MUSIC_SLOTS = [
  { id: 'calm', label: 'Music: calm' },
  { id: 'tense', label: 'Music: tense' },
  { id: 'danger', label: 'Music: danger' },
];
const RECORD_SECONDS = 10;
const EMPTY = { settings: { darkness: {}, themeLock: null }, uploads: {} };

// Talks to the server that keeps the Admin settings and uploads for every player.
// Without such a server (plain file hosting) the game still runs with its own defaults.
export function createShared(gameName) {
  const base = `./api/${encodeURIComponent(gameName)}/`;
  let code = '';
  const shared = {
    state: structuredClone(EMPTY),
    available: false,
    get signedIn() { return code !== ''; },
    url: (path) => `./${path}`,
    async load() {
      try {
        const response = await fetch(base + 'state', { cache: 'no-store' });
        if (!response.ok) throw new Error(String(response.status));
        const state = await response.json();
        shared.state = { settings: { ...EMPTY.settings, ...state.settings }, uploads: state.uploads ?? {} };
        shared.available = true;
      } catch {
        shared.available = false;
      }
      return shared.state;
    },
    async send(method, path, { body, type, withCode = code } = {}) {
      const headers = { 'x-admin-code': withCode };
      if (type) headers['content-type'] = type;
      const response = await fetch(base + path, { method, headers, body });
      const answer = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(answer.error ?? 'That did not work.');
      if (answer.settings) shared.state = { settings: { ...EMPTY.settings, ...answer.settings }, uploads: answer.uploads ?? {} };
      return answer;
    },
    async signIn(given) {
      await shared.send('POST', 'login', { withCode: given });
      code = given;
    },
    signOut() { code = ''; },
    saveSettings: (settings) => shared.send('PUT', 'settings', { body: JSON.stringify(settings), type: 'application/json' }),
    upload: (id, blob, type) => shared.send('PUT', `upload/${id}`, { body: blob, type }),
    remove: (id) => shared.send('DELETE', `upload/${id}`),
  };
  return shared;
}

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const audioType = (file) => {
  const type = (file.type || '').split(';')[0];
  if (type) return type;
  const ext = file.name?.split('.').pop()?.toLowerCase();
  return { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', webm: 'audio/webm', m4a: 'audio/mp4' }[ext] ?? '';
};

// The Admin screen: darkness and theme lock for everyone, plus sound, music and monster uploads per theme.
// onChange runs after anything was saved, so the game can pick the change up.
export function createAdmin({ root, shared, themes, levels, audio, onChange, onClose }) {
  let theme = themes[0];
  let recorder = null;
  let note = '';
  let player = null;

  const stopRecording = () => {
    if (recorder?.state === 'recording') recorder.stop();
  };
  const close = () => {
    stopRecording();
    player?.pause();
    shared.signOut();
    onClose();
  };
  const run = async (work, done = 'Saved. Every player gets it from the next level they start.') => {
    try {
      await work();
      note = done;
      onChange();
    } catch (error) {
      note = error.message;
    }
    showMain();
  };

  function showCode(message = '') {
    const input = el('input', { type: 'password', autocomplete: 'off', id: 'admin-code' });
    const open = async () => {
      try {
        await shared.signIn(input.value);
        note = '';
        showMain();
      } catch (error) {
        showCode(error.message);
      }
    };
    input.addEventListener('keydown', (e) => { if (e.code === 'Enter') open(); });
    root.replaceChildren(
      el('h1', { textContent: 'Admin' }),
      el('div', { className: 'admin-box' },
        el('label', { htmlFor: 'admin-code', textContent: 'Admin code' }),
        input,
        el('p', { className: 'admin-note', role: 'status', textContent: message }),
        el('div', { className: 'admin-row' },
          el('button', { type: 'button', textContent: 'Open', onclick: open }),
          el('button', { type: 'button', textContent: 'Back', onclick: close }))),
    );
    root.classList.remove('hidden');
    input.focus();
  }

  const play = (id, slot) => {
    const file = shared.state.uploads[id];
    player?.pause();
    if (file) {
      player = new Audio(shared.url(file));
      player.play().catch(() => {});
    } else if (id.startsWith('sound/')) audio.playPlaceholder(slot, Boolean(theme.silly));
  };
  const record = async (id, button) => {
    if (recorder) return stopRecording();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      note = 'The microphone is not available. Allow it in the browser, or upload a file.';
      return showMain();
    }
    const chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      const type = (recorder.mimeType || 'audio/webm').split(';')[0];
      recorder = null;
      run(() => shared.upload(id, new Blob(chunks, { type }), type));
    };
    recorder.start();
    button.textContent = 'Stop';
    button.classList.add('recording');
    setTimeout(stopRecording, RECORD_SECONDS * 1000);
  };
  const slotRow = (kind, slot, label, accept) => {
    const id = `${kind}/${theme.id}/${slot}`;
    const uploaded = Boolean(shared.state.uploads[id]);
    const pick = el('input', { type: 'file', accept, hidden: true });
    pick.addEventListener('change', () => {
      const file = pick.files[0];
      if (!file) return;
      const type = kind === 'monster' ? 'model/gltf-binary' : audioType(file);
      run(() => shared.upload(id, file, type));
    });
    const buttons = [];
    if (kind !== 'monster') buttons.push(el('button', { type: 'button', textContent: 'Play', onclick: () => play(id, slot), disabled: kind === 'music' && !uploaded }));
    buttons.push(el('button', { type: 'button', textContent: 'Upload', onclick: () => pick.click() }));
    if (kind === 'sound' && navigator.mediaDevices?.getUserMedia && globalThis.MediaRecorder) {
      const rec = el('button', { type: 'button', textContent: 'Record' });
      rec.onclick = () => record(id, rec);
      buttons.push(rec);
    }
    buttons.push(el('button', { type: 'button', textContent: 'Reset', disabled: !uploaded, onclick: () => run(() => shared.remove(id), 'Back to the built-in one.') }));
    return el('div', { className: 'admin-slot' },
      el('span', { className: 'admin-slot-name', textContent: label }),
      el('span', { className: `admin-state${uploaded ? ' on' : ''}`, textContent: uploaded ? 'Uploaded' : 'Built-in' }),
      el('span', { className: 'admin-row' }, ...buttons, pick));
  };

  function showMain() {
    const { settings } = shared.state;
    const darkness = themes.map((t) => {
      const box = el('input', { type: 'checkbox', checked: settings.darkness?.[t.id] ?? Boolean(t.dark) });
      box.addEventListener('change', () => run(() => shared.saveSettings({
        ...shared.state.settings, darkness: { ...shared.state.settings.darkness, [t.id]: box.checked },
      })));
      return el('label', { className: 'admin-check' }, box, `Dark with flashlight in ${t.name}`);
    });
    const lock = el('select', { id: 'admin-lock' },
      el('option', { value: '', textContent: 'Players choose' }),
      ...themes.map((t) => el('option', { value: t.id, textContent: `Always ${t.name}` })));
    lock.value = themes.some((t) => t.id === settings.themeLock) ? settings.themeLock : '';
    lock.addEventListener('change', () => run(() => shared.saveSettings({ ...shared.state.settings, themeLock: lock.value || null })));

    const tabs = themes.map((t) => el('button', {
      type: 'button', textContent: t.name, className: t === theme ? 'active' : '',
      onclick: () => { theme = t; note = ''; showMain(); },
    }));
    tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(themes[i] === theme)));

    root.replaceChildren(
      el('h1', { textContent: 'Admin' }),
      el('div', { className: 'admin-box wide' },
        el('p', { className: 'admin-note', role: 'status', textContent: note }),
        el('h2', { textContent: 'For all players' }),
        ...darkness,
        el('label', { className: 'admin-check', htmlFor: 'admin-lock' }, 'Theme: ', lock),
        el('h2', { textContent: 'Uploads' }),
        el('p', { className: 'admin-help', textContent: `Uploads replace the built-in sounds and monsters for everyone at once. Recordings stop after ${RECORD_SECONDS} seconds. Monsters are 3D files of the type .glb.` }),
        el('div', { className: 'admin-row' }, ...tabs),
        el('h3', { textContent: `Monsters in ${theme.name}` }),
        ...levels.map((level) => slotRow('monster', level.id, theme.levels?.[level.id]?.name ?? level.name, '.glb,model/gltf-binary')),
        el('h3', { textContent: `Sounds in ${theme.name}` }),
        ...SOUND_SLOTS.map(({ id, label }) => slotRow('sound', id, label, 'audio/*')),
        el('h3', { textContent: `Music in ${theme.name}` }),
        ...MUSIC_SLOTS.map(({ id, label }) => slotRow('music', id, label, 'audio/*')),
        el('div', { className: 'admin-row' }, el('button', { type: 'button', textContent: 'Close Admin', onclick: close }))),
    );
    root.classList.remove('hidden');
  }

  return {
    open() {
      note = '';
      if (!shared.available) {
        root.replaceChildren(
          el('h1', { textContent: 'Admin' }),
          el('div', { className: 'admin-box' },
            el('p', { textContent: 'Admin needs the game to run from its own server (node serve.mjs). This copy runs without it.' }),
            el('div', { className: 'admin-row' }, el('button', { type: 'button', textContent: 'Back', onclick: close }))));
        root.classList.remove('hidden');
        return;
      }
      if (shared.signedIn) showMain();
      else showCode();
    },
    close,
  };
}
