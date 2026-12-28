// The game's own data: score ranges, daily schedules and need zone locations.
import { hash32 as h, parseAdf, parseRtpc, readArchived, sarcFiles, splitAdf, u32, walk } from './formats.js';
import { archiveDir, NotFound } from './paths.js';

const TILE = 32;             // metres
const GRID = 256;            // tiles per side
const CACHED_RESERVES = 4;
export const NEEDS = { 1: 'eat', 2: 'drink', 3: 'rest' };

const CLASS = 0x1473B179, NAME = 0xD31AB684, TYPE_ID = 0x19B8918C;
const SLOTS = Array.from({ length: 16 }, (_, i) => h(`schedule_${i}`));
const DISPLAY_NAMES = {
  eu_rabbit: 'European rabbit', eu_hare: 'European hare', eu_bison: 'European bison', prong_horn: 'Pronghorn',
  pere_davids_deer: "Père David's deer", rockymountain_elk: 'Rocky Mountain elk',
  sidestriped_jackal: 'Side-striped jackal', green_wing_teal: 'Green-winged teal',
};

export function displayName(key) {
  const name = key.replaceAll('_', ' ');
  return DISPLAY_NAMES[key] ?? name.charAt(0).toUpperCase() + name.slice(1);
}

let speciesCache = null;

/** Map of type id → { key, lo, hi }. lo–hi is the species' score range, males and females together. */
export function species() {
  if (speciesCache) return speciesCache;
  const file = 'global/global_animal_types.bl';
  const pack = readArchived(archiveDir(), [file]).get(file);
  const { data } = [...sarcFiles(pack)].find(f => f.name.endsWith('global_animal_types.blo'));
  const result = new Map();
  for (const node of walk(parseRtpc(data))) {
    if (node.props.get(CLASS) !== 'CAnimalType') continue;
    const ranges = [...walk(node)].map(n => n.props)
      .filter(p => p.get(CLASS) === 'SAnimalTypeScoringDistributionSettings'
        && ['Male_Scoring', 'Female_Scoring'].includes(p.get(NAME)))
      .map(p => [p.get(h('score_min')) ?? 0, p.get(h('score_max')) ?? 0])
      .filter(([, max]) => max > 0);
    result.set(node.props.get(TYPE_ID), {
      key: node.props.get(NAME),
      lo: ranges.length ? Math.min(...ranges.map(r => r[0])) : 0,
      hi: ranges.length ? Math.max(...ranges.map(r => r[1])) : 0,
    });
  }
  return (speciesCache = result);
}

/** The game's medal limits: diamond 90 %, gold 60 % and silver 20 % of the species' score range. */
export function medalLimits({ lo, hi }) {
  const limit = q => Math.floor(100 * (lo + q * (hi - lo))) / 100;
  return { diamond: limit(0.9), gold: limit(0.6), silver: limit(0.2) };
}

const reserveCache = new Map();

/** The species and all need zones of a reserve: { species: Map, zones: Map }. */
export function reserve(id) {
  const result = reserveCache.get(id) ?? readReserve(id);
  reserveCache.delete(id);
  reserveCache.set(id, result);
  if (reserveCache.size > CACHED_RESERVES) reserveCache.delete(reserveCache.keys().next().value);
  return result;
}

function readReserve(id) {
  const file = `settings/hp_settings/reserve_${id}`;
  const files = readArchived(archiveDir(), [`${file}.bin`, `${file}.bl`]);
  if (files.size < 2) throw new NotFound('the game files do not have this reserve');
  const populations = parseRtpc(files.get(`${file}.bin`)).children.find(n => n.hash === h('populations'));
  const speciesHere = new Map();
  for (const node of populations?.children ?? []) {
    const slots = new Map([...walk(node)].filter(n => SLOTS.includes(n.hash))
      .map(n => [n.hash, { start: n.props.get(h('start_time')) ?? 0, need: n.props.get(h('need_type')) ?? 0 }]));
    speciesHere.set(node.hash, {
      typeId: node.props.get(h('animal_type_id')),
      revision: node.props.get(h('revision')),
      schedule: SLOTS.filter(s => slots.has(s)).map(s => slots.get(s)),
    });
  }
  const zones = new Map();
  for (const block of splitAdf(files.get(`${file}.bl`))) {
    let doc;
    try { doc = parseAdf(block); } catch { continue; }   // the package holds other ADF files too
    if (doc?.Width !== GRID) continue;
    for (const area of (doc.Layers ?? []).flatMap(layer => layer.Areas)) {
      const tiles = area.Tiles;
      if (!tiles?.length) continue;
      const [x0, , z0] = area.AabbMin, [x1, , z1] = area.AabbMax;
      zones.set(u32(area.key), {
        x: (x0 + x1) / 2, z: (z0 + z1) / 2, tiles,
        ox: x0 - TILE * Math.min(...tiles.map(t => t % GRID)),
        oz: z0 - TILE * Math.min(...tiles.map(t => Math.floor(t / GRID))),
      });
    }
  }
  return { species: speciesHere, zones };
}
