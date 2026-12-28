// Etsii pelin, tallennukset ja karttakuvat koneelta. config.json ohittaa automaattisen haun.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PELI = path.join('steamapps', 'common', 'theHunterCotW');

/** Puuttuva kansio tai tiedosto. Sama koodi kuin Noden omilla virheillä. */
class EiLoydy extends Error { code = 'ENOENT'; }

const onKansio = d => fs.statSync(d, { throwIfNoEntry: false })?.isDirectory() ?? false;
const sisalto = d => (onKansio(d) ? fs.readdirSync(d) : []);

function asetukset() {
  const tiedosto = path.join(ROOT, 'config.json');
  return fs.existsSync(tiedosto) ? JSON.parse(fs.readFileSync(tiedosto, 'utf8')) : {};
}

function steamKirjastot() {
  const juuret = [];
  if (process.platform === 'win32') {
    try {
      const t = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
        { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const m = /SteamPath\s+REG_SZ\s+(.+)/.exec(t);
      if (m) juuret.push(m[1].trim());
    } catch { /* Steamia ei ole rekisterissä */ }
  }
  juuret.push('C:\\Program Files (x86)\\Steam');
  return juuret.flatMap(juuri => {
    const vdf = path.join(juuri, 'steamapps', 'libraryfolders.vdf');
    const muut = fs.existsSync(vdf)
      ? [...fs.readFileSync(vdf, 'utf8').matchAll(/"path"\s+"([^"]+)"/g)].map(m => m[1].replaceAll('\\\\', '\\'))
      : [];
    return [juuri, ...muut];
  });
}

export function archiveDir() {
  const peli = asetukset().game_dir;
  const kansiot = peli ? [peli] : steamKirjastot().map(k => path.join(k, PELI));
  const loytyi = kansiot.map(d => path.join(d, 'archives_win64')).find(onKansio);
  if (!loytyi) throw new EiLoydy('Peliä ei löytynyt. Lisää config.json-tiedostoon "game_dir".');
  return loytyi;
}

export function savesDir() {
  const oma = asetukset().saves_dir;
  if (oma) return oma;
  const loydetyt = [];
  for (const docs of ['Documents', path.join('OneDrive', 'Documents'), path.join('OneDrive', 'Tiedostot')]) {
    const juuri = path.join(os.homedir(), docs, 'Avalanche Studios', 'COTW', 'Saves');
    for (const pelaaja of sisalto(juuri)) {
      const d = path.join(juuri, pelaaja);
      const ajat = sisalto(d).filter(f => f.startsWith('animal_population_')).map(f => fs.statSync(path.join(d, f)).mtimeMs);
      if (ajat.length) loydetyt.push({ d, aika: Math.max(...ajat) });
    }
  }
  if (!loydetyt.length) throw new EiLoydy('Tallennuksia ei löytynyt. Lisää config.json-tiedostoon "saves_dir".');
  return loydetyt.sort((a, b) => b.aika - a.aika)[0].d;
}

/** Karttakuvat tulevat Animal Population Scannerin kansiosta. Ilman niitä tausta on tyhjä. */
export function mapsDir() {
  return [asetukset().maps_dir, path.join(path.dirname(ROOT), 'AnimalPopulationScanner', 'data', 'Maps')]
    .find(d => d && onKansio(d)) ?? null;
}
