// The game's own data: score ranges, daily schedules, need zone locations and the reserve's place on its map.
import { border } from './borders.js';
import { hash32 as h, parseAdf, parseRtpc, readArchived, sarcFiles, splitAdf, u32, walk } from './formats.js';
import { readOutposts } from './outposts.js';
import { archiveDir, NotFound } from './paths.js';
import { namedReserves } from './reserves.js';

const TILE = 32;             // metres
const GRID = 256;            // tiles per side
const CACHED_RESERVES = 4;
export const NEEDS = { 1: 'eat', 2: 'drink', 3: 'rest' };

const CLASS = 0x1473B179, NAME = 0xD31AB684, TYPE_ID = 0x19B8918C, FUR_NAME = 0xF336B29F;
// The names behind these hashes are not known.
const LOCATION = 0x7F2E9BEE, MAP_CENTRE = 0x0AA91229, AREA_MIN = 0x26CFBDD1, AREA_MAX = 0x1DA84444, SPAWN_POINTS = 0x7F199FEF;
const HALF_MAP = 8192;       // metres from the centre of the game's map to its edge
const SLOTS = Array.from({ length: 16 }, (_, i) => h(`schedule_${i}`));
const DISPLAY_NAMES = {
  eu_rabbit: 'European rabbit', eu_hare: 'European hare', eu_bison: 'European bison', prong_horn: 'Pronghorn',
  pere_davids_deer: "Père David's deer", ankole_watusi: 'Ankole-Watusi', scimitar_horned_oryx: 'Scimitar-horned oryx', rockymountain_elk: 'Rocky Mountain elk',
  sidestriped_jackal: 'Side-striped jackal', green_wing_teal: 'Green-winged teal', rio_grande_turkey: 'Rio Grande turkey',
  north_american_beaver: 'North American beaver', south_american_tapir: 'South American tapir',
  // furs
  blackgold: 'Black gold', blondfaced: 'Blond-faced', lightgreyleucistic: 'Light grey leucistic',
  melanisticcharcoal: 'Melanistic charcoal', nomarkings: 'No markings', purplegrey: 'Purple grey',
};

export function displayName(key) {
  const name = key.replaceAll('_', ' ');
  return DISPLAY_NAMES[key] ?? name.charAt(0).toUpperCase() + name.slice(1);
}

let speciesCache = null;

/**
 * The furs of one gender with their shares, in the game's own order: the order decides which fur a seed gives.
 * Great Ones have furs of their own, which are left out.
 */
function furs(node, gender) {
  const list = [...walk(node)].map(n => n.props)
    .filter(p => p.get(CLASS) === 'SAnimalTypeVisualVariation' && !p.get(h('is_great_one_specific'))
      && [0, gender].includes(p.get(h('gender')) ?? 0))
    .map(p => ({ name: (p.get(FUR_NAME) ?? '').replace('animal_visual_variation_', ''), weight: p.get(h('probability')) ?? 0 }))
    .filter(f => f.weight > 0);
  const total = list.reduce((s, f) => s + f.weight, 0);
  return list.map(f => ({ name: f.name, share: f.weight / total }));
}

/** The fur that the game draws from an animal's seed. */
export function pickFur(list, seed) {
  const roll = ((Math.imul(seed, 214013) + 2531011) >>> 16 & 0x7FFF) / 0x8000;
  let sum = 0;
  return list.find(f => (sum += f.share) >= roll) ?? list.at(-1);
}

/** Map of species key → how much the species raises the level: 0.25, 0.5 or 1. An empty cell means the value of the column "base". */
function difficulties() {
  const file = 'settings/hp_settings/animal_senses.bin';
  const doc = parseAdf(readArchived(archiveDir(), [file]).get(file));
  const sheet = doc.Sheet.find(s => String(s.Name) === 'species_data');
  const cell = (row, col) => {
    const { Type, DataIndex } = doc.Cell[sheet.CellIndex[row * sheet.Cols + col]];
    return Type === 1 ? String(doc.StringData[DataIndex]) : Type === 2 ? doc.ValueData[DataIndex] : null;
  };
  const row = Array.from({ length: sheet.Rows }, (_, r) => r).find(r => cell(r, 0) === 'species difficulty');
  const columns = Array.from({ length: sheet.Cols }, (_, c) => c).filter(c => c && cell(0, c));
  const base = cell(row, columns.find(c => cell(0, c) === 'base'));
  return new Map(columns.map(c => [cell(0, c), cell(row, c) ?? base]));
}

/**
 * Map of type id → { key, lo, hi, light, heavy, difficulty, furs }.
 * lo–hi is the species' score range and light–heavy its weight range, males and females together.
 */
export function species() {
  if (speciesCache) return speciesCache;
  let difficulty = new Map();
  try { difficulty = difficulties(); } catch { /* the levels are left out */ }
  const file = 'global/global_animal_types.bl';
  const pack = readArchived(archiveDir(), [file]).get(file);
  const { data } = [...sarcFiles(pack)].find(f => f.name.endsWith('global_animal_types.blo'));
  const result = new Map();
  for (const node of walk(parseRtpc(data))) {
    if (node.props.get(CLASS) !== 'CAnimalType') continue;
    const settings = [...walk(node)].map(n => n.props)
      .filter(p => p.get(CLASS) === 'SAnimalTypeScoringDistributionSettings'
        && ['Male_Scoring', 'Female_Scoring'].includes(p.get(NAME)));
    const range = what => {
      const ranges = settings.map(p => [p.get(h(`${what}_min`)) ?? 0, p.get(h(`${what}_max`)) ?? 0]).filter(([, max]) => max > 0);
      return ranges.length ? [Math.min(...ranges.map(r => r[0])), Math.max(...ranges.map(r => r[1]))] : [0, 0];
    };
    const [lo, hi] = range('score'), [light, heavy] = range('weight'), key = node.props.get(NAME);
    result.set(node.props.get(TYPE_ID), {
      key, lo, hi, light, heavy, difficulty: difficulty.get(key),
      furs: { 1: furs(node, 1), 2: furs(node, 2) },
    });
  }
  return (speciesCache = result);
}

/**
 * The game's medal limits: diamond 90 %, gold 60 % and silver 20 % of the species' score range, cut to two decimals.
 * The game counts with 32-bit numbers, and so must this: otherwise some limits are off by 0.01.
 */
export function medalLimits({ lo, hi }) {
  const f = Math.fround;
  const limit = q => f(Math.floor(f(f(f(f(q) * f(hi - lo)) + lo) * 100)) * f(0.01));
  return { diamond: limit(0.9), gold: limit(0.6), silver: limit(0.2) };
}

const LEVEL_LIMITS = [0.115, 0.225, 0.335, 0.445, 0.555, 0.665, 0.775, 0.885].map(Math.fround);

/**
 * The level that the game shows for an animal, 1–9. It is the average place of the weight and the score on
 * the scales of the species, times the difficulty of the species. (Great Ones are always 10.) null = not known.
 */
export function level(kg, score, { lo, hi, light, heavy, difficulty }) {
  if (!difficulty) return null;
  const f = Math.fround, place = (x, min, max) => (max > min ? Math.max(0, f(f(x - min) / f(max - min))) : 0);
  const value = f(f(f(place(kg, light, heavy) + place(score, lo, hi)) * 0.5) * difficulty);
  return 1 + LEVEL_LIMITS.filter(limit => value >= limit).length;
}

let populationKeys = null;

/** The species of a population that the reserve no longer has. The same id is used on every reserve. */
export function populationKey(hash) {
  if (!populationKeys) {
    populationKeys = new Map();
    const names = namedReserves().map(id => `settings/hp_settings/reserve_${id}.bin`);
    for (const data of readArchived(archiveDir(), names).values()) {
      for (const node of populationNodes(data)) populationKeys.set(node.hash, species().get(node.props.get(h('animal_type_id')))?.key);
    }
  }
  return populationKeys.get(hash);
}
const populationNodes = data => parseRtpc(data).children.find(n => n.hash === h('populations'))?.children ?? [];

const reserveCache = new Map();

/**
 * What the game's files tell about a reserve: { species: Map, zones: Map, outposts, spawnFile, area, border, map }.
 * `area` is the square that has the need zones, `border` the real border, and `map` the north-west corner of the game's map, both in metres.
 */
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
  const speciesHere = new Map();
  for (const node of populationNodes(files.get(`${file}.bin`))) {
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
  const place = parseRtpc(files.get(`${file}.bin`)).children.find(n => n.hash === LOCATION).props;
  const [x0, , z0] = place.get(AREA_MIN), [x1, , z1] = place.get(AREA_MAX), centre = place.get(MAP_CENTRE);   // with the signs changed
  const spawnFile = `${place.get(SPAWN_POINTS)}.bl`;
  return {
    species: speciesHere, zones, outposts: readOutposts(id, spawnFile), spawnFile,
    area: { x0, z0, x1, z1 }, border: border(id), map: { x: -centre[0] - HALF_MAP, z: -centre[2] - HALF_MAP },
  };
}
