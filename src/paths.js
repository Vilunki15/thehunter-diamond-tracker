// Finds the game and the saves on this computer. config.json overrides the search.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const GAME = path.join('steamapps', 'common', 'theHunterCotW');
const EDITIONS = ['', 'Epic Games Store', 'Microsoft Store'];   // the save folders that the game itself uses

/** A missing folder or file. Uses the same code as Node's own errors. */
export class NotFound extends Error { code = 'ENOENT'; }

const isDir = d => fs.statSync(d, { throwIfNoEntry: false })?.isDirectory() ?? false;
const list = d => (isDir(d) ? fs.readdirSync(d) : []);

function config() {
  const file = path.join(ROOT, 'config.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

/** A text from the Windows registry, or null. */
function registry(key, name) {
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync('reg', ['query', `HKCU\\Software\\${key}`, '/v', name],
      { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return new RegExp(`${name}\\s+REG_\\w+\\s+(.+)`).exec(out)?.[1].trim() ?? null;
  } catch { return null; }
}

function steamGames() {
  const roots = [registry('Valve\\Steam', 'SteamPath'), 'C:\\Program Files (x86)\\Steam'].filter(Boolean);
  return roots.flatMap(root => {
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    const others = fs.existsSync(vdf)
      ? [...fs.readFileSync(vdf, 'utf8').matchAll(/"path"\s+"([^"]+)"/g)].map(m => m[1].replaceAll('\\\\', '\\'))
      : [];
    return [root, ...others];
  }).map(library => path.join(library, GAME));
}

/** The Epic Games launcher has a small JSON file for each installed game. */
export function epicGames(programData = process.env.ProgramData ?? 'C:\\ProgramData') {
  const dir = path.join(programData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  return list(dir).filter(f => f.endsWith('.item')).flatMap(f => {
    try {
      const game = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      return /call of the wild/i.test(game.DisplayName) && game.InstallLocation ? [game.InstallLocation] : [];
    } catch { return []; }
  });
}

export function archiveDir() {
  const game = config().game_dir;
  const found = (game ? [game] : [...steamGames(), ...epicGames()]).map(d => path.join(d, 'archives_win64')).find(isDir);
  if (!found) throw new NotFound('The game was not found. Add "game_dir" to config.json. The README tells how.');
  return found;
}

/** The places where Windows may keep the documents. The user can have moved the folder. */
function documentDirs() {
  const own = registry('Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', 'Personal')
    ?.replace(/%(\w+)%/g, (text, name) => process.env[name] ?? text);
  const usual = ['Documents', path.join('OneDrive', 'Documents'), path.join('OneDrive', 'Tiedostot')];
  return new Set([own, ...usual.map(d => path.join(os.homedir(), d))].filter(Boolean));
}

/** Where the live feed is remembered. Each player's saves have a folder of their own, named so that it does not tell whose they are. */
export function historyDir() {
  const player = createHash('sha256').update(savesDir().toLowerCase()).digest('hex').slice(0, 12);
  return path.join(process.env.DIAMOND_TRACKER_HISTORY ?? path.join(ROOT, 'history'), player);
}

export function savesDir() {
  const own = config().saves_dir;
  if (own) return own;
  const found = [];
  for (const root of [...documentDirs()].flatMap(d => EDITIONS.map(e => path.join(d, 'Avalanche Studios', e, 'COTW', 'Saves')))) {
    for (const player of list(root)) {
      const dir = path.join(root, player);
      const times = list(dir).filter(f => f.startsWith('animal_population_')).map(f => fs.statSync(path.join(dir, f)).mtimeMs);
      if (times.length) found.push({ dir, time: Math.max(...times) });
    }
  }
  if (!found.length) throw new NotFound('No saves were found. Add "saves_dir" to config.json. The README tells how.');
  return found.sort((a, b) => b.time - a.time)[0].dir;
}
