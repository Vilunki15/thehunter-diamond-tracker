// The player's saves combined with the game's data. Files are only ever opened for reading.
import fs from 'node:fs';
import path from 'node:path';
import { readSave, u32 } from './formats.js';
import { displayName, medalLimits, NEEDS, reserve, species } from './gamedata.js';
import { mapsDir, savesDir } from './paths.js';
import { isNamed, reserveInfo } from './reserves.js';

// Observed by the author of Animal Population Scanner: waterfowl are often created anew when a reserve loads.
const WATERFOWL = ['goose', 'mallard', 'teal', 'wigeon', 'duck', 'goldeneye', 'gadwall', 'pintail'];

const savePath = name => path.join(savesDir(), name);
const populationFile = id => `animal_population_${id}`;
const round = (x, digits) => Number(x.toFixed(digits));
const modified = file => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;

/** Changes whenever a save that affects the reserve's view changes. */
export function stamp(id) {
  return [populationFile(id), 'found_need_zones_adf', 'playerinformation_adf'].map(n => modified(savePath(n)) ?? 0).join('-');
}

/** Extra data the map can do without: a missing or half-written file is skipped. */
function readOptional(name) {
  try { return readSave(savePath(name)) ?? {}; } catch { return {}; }
}

function playerInfo(id) {
  const info = readOptional('playerinformation_adf');
  const pos = info.LastPlayerPositions_Memory?.ChainMemory?.find(c => c.Key === id)?.Value;
  return {
    clock: info.TimeOfDay ?? null,
    position: pos && (pos.X || pos.Z) ? [Math.round(pos.X), Math.round(pos.Z)] : null,
  };
}

function foundZones(id) {
  const own = readOptional('found_need_zones_adf').NZData?.find(r => r.ReserveId === id);
  return new Set(own?.NeedZoneData.map(z => u32(z.NeedZoneId)));
}

/** The medal and the position within the species' score range (0–100 %). */
export function rate(score, great, { lo, hi }, limits) {
  if (great) return { medal: 'great one', pct: 100 };
  if (hi <= lo || score <= 0) return { medal: '', pct: 0 };
  const pct = Math.max(0, Math.min(100, 100 * (score - lo) / (hi - lo)));
  return { medal: Object.keys(limits).find(m => score >= limits[m]) ?? '', pct };
}

function readAnimal(a, outdated, type, limits) {
  const flags = a.FeatureModifiers?.Flags ?? a.IsGreatOne ?? 0;
  const { medal, pct } = outdated ? { medal: '', pct: 0 } : rate(a.Score, Boolean(flags & 1), type, limits);
  return {
    male: a.Gender === 1, kg: round(a.Weight, 2), score: round(a.Score, 1),
    medal, pct: round(pct, 1), atypical: Boolean(flags & 2),
  };
}

const bestFirst = (a, b) => (b.medal === 'great one') - (a.medal === 'great one') || b.pct - a.pct || b.kg - a.kg;

/** Everything the browser needs for one reserve. */
export function load(id) {
  const version = stamp(id);   // taken before reading: if the game saves meanwhile, the browser reloads
  const world = reserve(id), types = species();
  const doc = readSave(savePath(populationFile(id)));
  const found = foundZones(id), { clock, position } = playerInfo(id);
  const zones = {}, list = [];
  for (const pop of doc.Populations ?? []) {
    const meta = world.species.get(u32(pop.NameHashId)), type = types.get(meta?.typeId);
    if (!type || !pop.Groups.length) continue;
    const limits = medalLimits(type);
    // An old population may use another score scale, so its medals cannot be judged.
    const outdated = pop.Revision !== meta.revision;
    const herds = pop.Groups.map(g => {
      const route = g.NeedZonePathGuids.map(u32);
      for (const z of route) {
        if (!(z in zones) && world.zones.has(z)) zones[z] = { ...world.zones.get(z), found: found.has(z) };
      }
      return { animals: g.Animals.map(a => readAnimal(a, outdated, type, limits)).sort(bestFirst), zones: route };
    });
    const key = type.key || '?';
    list.push({
      key, name: displayName(key),
      schedule: meta.schedule.map(s => ({ start: s.start, need: NEEDS[s.need] ?? '?' })),
      diamondScore: limits.diamond, outdated,
      recreated: WATERFOWL.some(w => key.includes(w)),
      herds,
    });
  }
  list.sort((a, b) => (a.name < b.name ? -1 : 1));
  const { name, image, ox, oz, scale } = reserveInfo(id);
  return {
    id, name, stamp: version, species: list, zones, clock, player: position,
    savedAt: modified(savePath(populationFile(id))) / 1000,
    image: image && mapsDir() ? { ox, oz, scale } : null,
  };
}

/** Trophy lodges and the like have a save too, but no animals. New reserves are judged by the game's own files. */
function hasAnimals(id) {
  if (isNamed(id)) return true;
  try { return reserve(id).species.size > 0; } catch { return false; }
}

/** The reserves that have a save, most recently played first. */
export function available() {
  return fs.readdirSync(savesDir()).map(f => /^animal_population_(\d+)$/.exec(f)?.[1]).filter(Boolean).map(Number).filter(hasAnimals)
    .map(id => ({ id, name: reserveInfo(id).name, savedAt: modified(savePath(populationFile(id))) / 1000 }))
    .sort((a, b) => b.savedAt - a.savedAt);
}
