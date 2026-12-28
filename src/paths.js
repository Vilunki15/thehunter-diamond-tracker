// Finds the game, the saves and the map images on this computer. config.json overrides the search.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const GAME = path.join('steamapps', 'common', 'theHunterCotW');

/** A missing folder or file. Uses the same code as Node's own errors. */
export class NotFound extends Error { code = 'ENOENT'; }

const isDir = d => fs.statSync(d, { throwIfNoEntry: false })?.isDirectory() ?? false;
const list = d => (isDir(d) ? fs.readdirSync(d) : []);

function config() {
  const file = path.join(ROOT, 'config.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

function steamLibraries() {
  const roots = [];
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
        { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const m = /SteamPath\s+REG_SZ\s+(.+)/.exec(out);
      if (m) roots.push(m[1].trim());
    } catch { /* Steam is not in the registry */ }
  }
  roots.push('C:\\Program Files (x86)\\Steam');
  return roots.flatMap(root => {
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    const others = fs.existsSync(vdf)
      ? [...fs.readFileSync(vdf, 'utf8').matchAll(/"path"\s+"([^"]+)"/g)].map(m => m[1].replaceAll('\\\\', '\\'))
      : [];
    return [root, ...others];
  });
}

export function archiveDir() {
  const game = config().game_dir;
  const candidates = game ? [game] : steamLibraries().map(lib => path.join(lib, GAME));
  const found = candidates.map(d => path.join(d, 'archives_win64')).find(isDir);
  if (!found) throw new NotFound('The game was not found. Add "game_dir" to config.json.');
  return found;
}

export function savesDir() {
  const own = config().saves_dir;
  if (own) return own;
  const found = [];
  for (const docs of ['Documents', path.join('OneDrive', 'Documents'), path.join('OneDrive', 'Tiedostot')]) {
    const root = path.join(os.homedir(), docs, 'Avalanche Studios', 'COTW', 'Saves');
    for (const player of list(root)) {
      const dir = path.join(root, player);
      const times = list(dir).filter(f => f.startsWith('animal_population_')).map(f => fs.statSync(path.join(dir, f)).mtimeMs);
      if (times.length) found.push({ dir, time: Math.max(...times) });
    }
  }
  if (!found.length) throw new NotFound('No saves were found. Add "saves_dir" to config.json.');
  return found.sort((a, b) => b.time - a.time)[0].dir;
}

/** The map images come from the Animal Population Scanner folder. Without them the background is empty. */
export function mapsDir() {
  return [config().maps_dir, path.join(path.dirname(ROOT), 'AnimalPopulationScanner', 'data', 'Maps')]
    .find(d => d && isDir(d)) ?? null;
}
