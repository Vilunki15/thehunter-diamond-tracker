// The player's saves combined with the game's data. Files are only ever opened for reading.
import fs from 'node:fs';
import path from 'node:path';
import { holes } from './borders.js';
import { compare, harvests, keepHarvests, markHarvests } from './feed.js';
import { readSave, u32 } from './formats.js';
import { displayName, level, medalLimits, NEEDS, pickFur, populationKey, reserve, species } from './gamedata.js';
import { readHistory, writeHistory } from './history.js';
import { mapBox } from './mapimage.js';
import { savesDir } from './paths.js';
import { isNamed, reserveName } from './reserves.js';

// Observed by the author of Animal Population Scanner: waterfowl are often created anew when a reserve loads.
const WATERFOWL = ['goose', 'mallard', 'teal', 'wigeon', 'duck', 'goldeneye', 'gadwall', 'pintail'];

const VISITED = 2;     // the state of a map icon
const RARE = 0.01;   // a fur that fewer than one animal in a hundred has
const CHANGES = 40;  // the live feed keeps this many

const savePath = name => path.join(savesDir(), name);
const populationFile = id => `animal_population_${id}`;
const round = (x, digits) => Number(x.toFixed(digits));
const modified = file => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;

/** Changes whenever a save that affects the reserve's view changes. */
export function stamp(id) {
  return [populationFile(id), 'found_need_zones_adf', 'playerinformation_adf', 'collectibles_adf', 'hunting_log_adf', `found_icons_${id}`].map(n => modified(savePath(n)) ?? 0).join('-');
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

/**
 * The outposts, and whether the player has visited each of them. The state of the map icon tells it.
 * The list of unlocked places lacks many of them, so it only helps with the outposts whose icon is not known (null = cannot tell).
 */
function outposts(id, list) {
  const icons = readOptional(`found_icons_${id}`).IconData ?? [], unlocked = readOptional('collectibles_adf').Collectables ?? [];
  const visited = new Set(icons.filter(i => i.State === VISITED).map(i => toId(i.Id)).concat(unlocked.map(toId)));
  return list.map(({ name, x, z, trigger, icon }) => ({ name, x, z, visited: visited.has(icon) || visited.has(trigger) || (icon ? false : null) }));
}
const toId = v => BigInt.asUintN(64, BigInt(v));

/** The medal and the position within the species' score range (0–100 %). */
export function rate(score, great, { lo, hi }, limits) {
  if (great) return { medal: 'great one', pct: 100 };
  if (hi <= lo || score <= 0) return { medal: '', pct: 0 };
  const pct = Math.max(0, Math.min(100, 100 * (score - lo) / (hi - lo)));
  return { medal: Object.keys(limits).find(m => score >= limits[m]) ?? '', pct };
}

/** A rare fur as { fur, odds }: one animal in `odds` has it. Nothing for ordinary furs. */
export function rareFur(furs, seed) {
  const fur = Number.isInteger(seed) ? pickFur(furs ?? [], seed) : null;
  return fur && fur.share < RARE ? { fur: displayName(fur.name || 'rare'), odds: Math.round(1 / fur.share) } : {};
}

function readAnimal(a, type, limits) {
  const flags = a.FeatureModifiers?.Flags ?? a.IsGreatOne ?? 0, great = Boolean(flags & 1);
  const { medal, pct } = rate(a.Score, great, type, limits);
  return {
    male: a.Gender === 1, kg: round(a.Weight, 2), score: round(a.Score, 1),
    level: great ? 10 : level(a.Weight, a.Score, type), medal, pct: Math.floor(pct * 10) / 10, atypical: Boolean(flags & 2),
    ...(great ? {} : rareFur(type.furs[a.Gender], a.VisualVariationSeed)),
  };
}

const bestFirst = (a, b) => (b.medal === 'great one') - (a.medal === 'great one') || b.pct - a.pct || b.kg - a.kg;

/** The species and herds of one saved file, the species that the game has replaced after it, and the ones that it lacks. */
function readPopulations(id, file) {
  const world = reserve(id), types = species(), doc = readSave(file);
  const list = [], replaced = [], unseen = new Set(world.species.keys());
  for (const pop of doc.Populations ?? []) {
    const hash = u32(pop.NameHashId), meta = world.species.get(hash), type = types.get(meta?.typeId);
    unseen.delete(hash);
    if (!pop.Groups.length) continue;
    // The game uses a saved population only when its revision is the current one. Otherwise it makes new herds.
    if (!type || pop.Revision !== meta.revision) {
      const animals = pop.Groups.reduce((n, g) => n + g.Animals.length, 0);
      const key = type?.key ?? populationKey(hash) ?? 'unknown species';
      replaced.push({ key, name: displayName(key), animals });
      continue;
    }
    const limits = medalLimits(type);
    const herds = pop.Groups.map(g => ({ animals: g.Animals.map(a => readAnimal(a, type, limits)).sort(bestFirst), zones: g.NeedZonePathGuids.map(u32) }));
    const key = type.key || '?';
    list.push({
      key, name: displayName(key), revision: pop.Revision,
      schedule: meta.schedule.map(s => ({ start: s.start, need: NEEDS[s.need] ?? '?' })),
      diamondScore: round(limits.diamond, 2), topLevel: level(type.heavy, type.hi, type),
      recreated: WATERFOWL.some(w => key.includes(w)),
      herds,
    });
  }
  list.sort((a, b) => (a.name < b.name ? -1 : 1));
  return { list, replaced, unseen };
}

const histories = new Map();   // reserve → what readHistory tells

/**
 * The newest changes of the reserve. They are known also from the time when nobody was looking at the map:
 * the tool remembers the last save it saw, and the game keeps a few older saves as backups.
 */
function changes(id, now) {
  const slots = path.join(savesDir(), 'slots');
  const older = (fs.existsSync(slots) ? fs.readdirSync(slots) : []).map(slot => path.join(slots, slot, populationFile(id)))
    .map(file => ({ file, at: (modified(file) ?? 0) / 1000 }));
  const known = histories.get(id) ?? readHistory(id);
  let { last, events } = known;
  for (const save of [...older, now].filter(s => s.at && s.at <= now.at).sort((a, b) => a.at - b.at)) {
    if (last && save.at <= last.at) continue;
    let list;
    try { list = save.list ?? readPopulations(id, save.file).list; } catch { continue; }
    if (last) events = [...events, ...compare(last, { at: save.at, list })].slice(-CHANGES);
    last = { at: save.at, list };
  }
  const log = keepHarvests(known.log, harvests(readOptional('hunting_log_adf')), events), history = { last, events, log };
  if (last.at !== known.last?.at || log.length !== known.log.length) writeHistory(id, history);
  histories.set(id, history);
  return markHarvests(events, log);
}

/** Everything the browser needs for one reserve. */
export function load(id) {
  const version = stamp(id);   // taken before reading: if the game saves meanwhile, the browser reloads
  const world = reserve(id), types = species(), file = savePath(populationFile(id)), savedAt = modified(file) / 1000;
  const { list, replaced, unseen } = readPopulations(id, file);
  const found = foundZones(id), { clock, position } = playerInfo(id), zones = {};
  for (const z of list.flatMap(s => s.herds.flatMap(h => h.zones))) {
    if (!(z in zones) && world.zones.has(z)) zones[z] = { ...world.zones.get(z), found: found.has(z) };
  }
  return {
    id, name: reserveName(id), stamp: version, species: list, zones, clock, player: position,
    replaced, added: [...unseen].map(hash => types.get(world.species.get(hash).typeId)?.key ?? 'unknown species').map(key => ({ key, name: displayName(key) })),
    savedAt, feed: changes(id, { at: savedAt, list }),
    outposts: outposts(id, world.outposts), area: world.area, border: world.border, holes: holes(id), image: mapBox(id),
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
    .map(id => ({ id, name: reserveName(id), savedAt: modified(savePath(populationFile(id))) / 1000 }))
    .sort((a, b) => b.savedAt - a.savedAt);
}
