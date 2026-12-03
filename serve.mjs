// Run with: node serve.mjs   then open http://localhost:5173
// Besides the game files it keeps the Admin settings and uploads, so every player gets the same ones.
// ADMIN_CODE sets the Admin code; without it a code is made on first start and saved in the data folder.
// DATA_DIR sets where settings and uploads are kept (default: ./data).
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, unlink, rename } from 'node:fs/promises';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.env.PORT || 5173;
const root = fileURLToPath(new URL('.', import.meta.url));
const dataDir = resolve(process.env.DATA_DIR || join(root, 'data'));
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.txt': 'text/plain', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.webm': 'audio/webm', '.m4a': 'audio/mp4',
};
// What may be uploaded: the file type decides the saved extension, never the sender's file name.
const AUDIO = { 'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a' };
const KINDS = {
  sound: { types: AUDIO, maxBytes: 4 * 1024 * 1024 },
  music: { types: AUDIO, maxBytes: 12 * 1024 * 1024 },
  monster: { types: { 'model/gltf-binary': '.glb' }, maxBytes: 20 * 1024 * 1024 },
};
const NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const SETTINGS_MAX = 4096;

await mkdir(dataDir, { recursive: true });
let adminCode = process.env.ADMIN_CODE;
if (!adminCode) {
  const codeFile = join(dataDir, 'admin-code.txt');
  adminCode = (await readFile(codeFile, 'utf8').catch(() => '')).trim();
  if (!adminCode) {
    adminCode = randomBytes(4).toString('hex');
    await writeFile(codeFile, adminCode + '\n', { mode: 0o600 });
  }
  console.log(`Admin code is saved in ${codeFile}`);
}
const digest = (text) => createHash('sha256').update(String(text)).digest();
const codeMatches = (given) => timingSafeEqual(digest(given), digest(adminCode));

// Wrong codes are counted per address: five in ten minutes locks that address out until the ten minutes pass.
const misses = new Map();
const WINDOW = 10 * 60 * 1000;
const lockedOut = (ip) => {
  const m = misses.get(ip);
  if (m && Date.now() - m.since > WINDOW) misses.delete(ip);
  return (misses.get(ip)?.count ?? 0) >= 5;
};
const miss = (ip) => {
  const m = misses.get(ip) ?? { count: 0, since: Date.now() };
  m.count++;
  misses.set(ip, m);
};

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const readBody = (req, maxBytes) => new Promise((done, fail) => {
  const chunks = [];
  let size = 0;
  const tooLarge = () => fail(Object.assign(new Error('too large'), { status: 413 }));
  if (Number(req.headers['content-length']) > maxBytes) return tooLarge();
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > maxBytes) tooLarge();
    else chunks.push(chunk);
  });
  req.on('end', () => done(Buffer.concat(chunks)));
  req.on('error', fail);
});

const stateFile = (game) => join(dataDir, `${game}.json`);
const readState = async (game) => {
  const empty = { settings: {}, uploads: {} };
  try {
    const saved = JSON.parse(await readFile(stateFile(game), 'utf8'));
    return { settings: saved.settings ?? {}, uploads: saved.uploads ?? {} };
  } catch { return empty; }
};
// Writes go one after another so two uploads at the same moment cannot lose each other's change.
let writing = Promise.resolve();
const changeState = (game, change) => {
  const run = writing.then(async () => {
    const state = await readState(game);
    const result = await change(state);
    const temp = stateFile(game) + '.tmp';
    await writeFile(temp, JSON.stringify(state, null, 2));
    await rename(temp, stateFile(game));
    return result ?? state;
  });
  writing = run.catch(() => {});
  return run;
};
const cleanSettings = (input) => {
  const out = { darkness: {}, themeLock: null };
  if (input && typeof input === 'object') {
    for (const [theme, on] of Object.entries(input.darkness ?? {})) if (NAME.test(theme) && typeof on === 'boolean') out.darkness[theme] = on;
    if (typeof input.themeLock === 'string' && NAME.test(input.themeLock)) out.themeLock = input.themeLock;
  }
  return out;
};
const removeUpload = (file) => {
  const full = resolve(dataDir, file);
  if (full.startsWith(join(dataDir, 'uploads') + sep)) return unlink(full).catch(() => {});
};

async function api(req, res, parts) {
  const ip = req.socket.remoteAddress ?? '';
  const [game, action, kind, theme, slot] = parts;
  if (!NAME.test(game ?? '')) return send(res, 404, { error: 'Unknown game' });
  if (action === 'state' && req.method === 'GET') return send(res, 200, await readState(game));

  if (lockedOut(ip)) return send(res, 429, { error: 'Too many wrong codes. Wait ten minutes.' });
  if (!codeMatches(req.headers['x-admin-code'] ?? '')) {
    miss(ip);
    return send(res, 401, { error: 'Wrong code' });
  }
  if (action === 'login' && req.method === 'POST') return send(res, 200, { ok: true });
  if (action === 'settings' && req.method === 'PUT') {
    const settings = cleanSettings(JSON.parse((await readBody(req, SETTINGS_MAX)).toString('utf8')));
    return send(res, 200, await changeState(game, (state) => { state.settings = settings; }));
  }
  if (action === 'upload' && KINDS[kind] && NAME.test(theme ?? '') && NAME.test(slot ?? '')) {
    const id = `${kind}/${theme}/${slot}`;
    if (req.method === 'DELETE') {
      return send(res, 200, await changeState(game, async (state) => {
        if (state.uploads[id]) await removeUpload(state.uploads[id]);
        delete state.uploads[id];
      }));
    }
    if (req.method === 'PUT') {
      const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      const ext = KINDS[kind].types[type];
      if (!ext) return send(res, 415, { error: 'This kind of file is not accepted here.' });
      const body = await readBody(req, KINDS[kind].maxBytes);
      if (!body.length) return send(res, 400, { error: 'The file is empty.' });
      const folder = join(dataDir, 'uploads', game);
      await mkdir(folder, { recursive: true });
      const file = `${kind}-${theme}-${slot}-${Date.now()}${ext}`;
      await writeFile(join(folder, file), body);
      return send(res, 200, await changeState(game, async (state) => {
        if (state.uploads[id]) await removeUpload(state.uploads[id]);
        state.uploads[id] = `uploads/${game}/${file}`;
      }));
    }
  }
  return send(res, 404, { error: 'Not found' });
}

createServer(async (req, res) => {
  let path;
  try {
    path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  } catch { return res.writeHead(400).end(); }
  const parts = path.split(/[\\/]+/).filter(Boolean);
  try {
    if (parts[0] === 'api') return await api(req, res, parts.slice(1));
  } catch (error) {
    if (!error.status) console.error(error);
    // A refused upload is cut off once the answer is out, so the rest of the file is not received.
    res.once('finish', () => req.destroy());
    res.setHeader('Connection', 'close');
    return send(res, error.status ?? (error instanceof SyntaxError ? 400 : 500), { error: error.status === 413 ? 'The file is too large.' : 'That did not work.' });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
  // Hidden files and the data folder are never served, except the uploads inside it.
  if (parts.some((part) => part.startsWith('.'))) return res.writeHead(404).end('Not found');
  const isUpload = parts[0] === 'uploads';
  if (parts[0] === 'data' || parts[0] === 'serve.mjs') return res.writeHead(404).end('Not found');
  const base = isUpload ? dataDir : root;
  const file = join(base, path.endsWith(sep) || path.endsWith('/') ? path + 'index.html' : path);
  if (!file.startsWith(base)) return res.writeHead(403).end();
  try {
    const data = await readFile(file);
    const headers = {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
    };
    // Browsers stream and loop audio in byte ranges; answering those with the whole file garbles playback.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      const size = data.length;
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      return res.end(req.method === 'HEAD' ? undefined : data.subarray(start, end + 1));
    }
    res.writeHead(200, { ...headers, 'Content-Length': data.length });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, () => console.log(`Mazerunner: http://localhost:${port}`));
