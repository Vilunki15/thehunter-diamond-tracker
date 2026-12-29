// A small local server. It listens to this computer only and answers nothing but GET requests.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { mapImage } from './mapimage.js';
import { ROOT } from './paths.js';
import * as saves from './saves.js';

const PUBLIC = path.join(ROOT, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
/** Address → file. Only these files can be asked for, so an address cannot lead out of the folder. */
const PAGES = new Map(fs.readdirSync(PUBLIC, { recursive: true }).filter(f => path.extname(f) in TYPES).map(f => [`/${f.replaceAll('\\', '/')}`, f]));
PAGES.set('/', 'index.html');
const JSON_TYPE = 'application/json; charset=utf-8';

async function respond(url) {
  const json = data => ({ type: JSON_TYPE, body: JSON.stringify(data) });
  const page = PAGES.get(url);
  if (page) return { type: TYPES[path.extname(page)], body: await fs.promises.readFile(path.join(PUBLIC, page)) };
  if (url === '/api/reserves') return json(saves.available());
  const [, what, number] = /^\/(api\/reserve|api\/stamp|map)\/(\d{1,3})$/.exec(url) ?? [];
  if (!what) return null;
  const id = Number(number);
  if (what === 'api/stamp') return json(saves.stamp(id));
  if (what === 'api/reserve') return json(saves.load(id));
  const body = mapImage(id);
  return body && { type: 'image/png', body };
}

async function handle(req, res) {
  const send = (status, body, type = 'text/plain; charset=utf-8') => {
    res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-cache' });
    res.end(body);
  };
  // Any other Host would mean that a web page is trying to read the data through the browser.
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '')) return send(403, 'Forbidden');
  if (req.method !== 'GET') return send(405, 'GET only');
  try {
    const answer = await respond(req.url.split('?')[0]);
    return answer ? send(200, answer.body, answer.type) : send(404, 'Not found');
  } catch (e) {   // shown to the user; the server keeps running
    if (e.code !== 'ENOENT') console.error(e);
    return send(e.code === 'ENOENT' ? 404 : 500, JSON.stringify({ error: e.message }), JSON_TYPE);
  }
}

/** Starts the server. If the port is taken, tries the next ones. */
export async function serve(port) {
  for (const p of [...Array.from({ length: 10 }, (_, i) => port + i), 0]) {
    const server = http.createServer(handle);
    try {
      await new Promise((ok, fail) => server.once('error', fail).listen(p, '127.0.0.1', ok));
      return server;
    } catch (e) {
      if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
    }
  }
  throw new Error('No free port was found.');
}
