// Saves the intro frames the game sends while recording: node tools/intro-film/receive.mjs <folder>
import { createServer } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'intro-frames');
await mkdir(out, { recursive: true });
const port = 5199;

createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  const match = /^\/frame\/(\d{1,5})$/.exec(req.url ?? '');
  if (req.method !== 'POST' || !match) return res.writeHead(404).end();
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  await writeFile(join(out, `f${match[1].padStart(5, '0')}.jpg`), Buffer.concat(chunks));
  res.writeHead(204).end();
}).listen(port, '127.0.0.1', () => console.log(`Saving intro frames to ${out} (port ${port})`));
