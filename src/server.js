// Pieni paikallinen palvelin. Kuuntelee vain tätä konetta ja vastaa vain GET-pyyntöihin.
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { mapsDir, ROOT } from './paths.js';
import { RESERVES } from './reserves.js';
import * as saves from './saves.js';

const SIVUT = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};

async function vastaus(polku) {
  const json = data => ({ tyyppi: 'application/json; charset=utf-8', sisalto: JSON.stringify(data) });
  if (Object.hasOwn(SIVUT, polku)) {
    const [tiedosto, tyyppi] = SIVUT[polku];
    return { tyyppi, sisalto: await fs.readFile(path.join(ROOT, 'public', tiedosto)) };
  }
  if (polku === '/api/kartat') return json(saves.available());
  const [, haku, numero] = /^\/(api\/kartta|api\/leima|kuva)\/(\d{1,2})$/.exec(polku) ?? [];
  const id = Number(numero), kartta = RESERVES.get(id);
  if (!kartta) return null;
  if (haku === 'api/leima') return json(saves.stamp(id));
  if (haku === 'api/kartta') return json(saves.load(id));
  const kansio = mapsDir();
  return kartta.kuva && kansio ? { tyyppi: 'image/png', sisalto: await fs.readFile(path.join(kansio, kartta.kuva)) } : null;
}

async function kasittele(req, res) {
  const laheta = (koodi, sisalto, tyyppi = 'text/plain; charset=utf-8') => {
    res.writeHead(koodi, { 'Content-Type': tyyppi, 'Content-Length': Buffer.byteLength(sisalto), 'Cache-Control': 'no-cache' });
    res.end(sisalto);
  };
  // Muu Host tarkoittaisi, että jokin verkkosivu yrittää lukea tietoja selaimen kautta.
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? '')) return laheta(403, 'Kielletty');
  if (req.method !== 'GET') return laheta(405, 'Vain GET');
  try {
    const v = await vastaus(req.url.split('?')[0]);
    return v ? laheta(200, v.sisalto, v.tyyppi) : laheta(404, 'Ei löydy');
  } catch (e) {   // näytetään käyttäjälle eikä kaadeta palvelinta
    if (e.code !== 'ENOENT') console.error(e);
    return laheta(e.code === 'ENOENT' ? 404 : 500, JSON.stringify({ virhe: e.message }), 'application/json; charset=utf-8');
  }
}

/** Käynnistää palvelimen. Jos portti on varattu, kokeilee seuraavia. */
export async function serve(portti) {
  for (const p of [...Array.from({ length: 10 }, (_, i) => portti + i), 0]) {
    const palvelin = http.createServer(kasittele);
    try {
      await new Promise((ok, virhe) => palvelin.once('error', virhe).listen(p, '127.0.0.1', ok));
      return palvelin;
    } catch (e) {
      if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
    }
  }
  throw new Error('Vapaata porttia ei löytynyt.');
}
