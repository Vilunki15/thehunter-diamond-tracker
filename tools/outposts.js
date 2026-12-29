// Collects the names and the map icon ids of all outposts from the game into src/outposts.json.
// Run "npm run outposts" after a game update that adds a reserve or outposts. Takes about half a minute.
import fs from 'node:fs';
import { hash32, parseAdf, parseRtpc, readArchived, sarcFiles, walk } from '../src/formats.js';
import { reserve } from '../src/gamedata.js';
import { archiveDir } from '../src/paths.js';
import { namedReserves, reserveName } from '../src/reserves.js';

const CLASS = 0x1473B179, TRANSFORM = 0x6CA6D4B9, OBJECT_ID = 0xCFFF8405, TOOLTIP = 0xD03C9656;
const NEAR = 150;   // metres between an outpost's icon and its spawn point
const MOST = 40;    // more than any reserve has
const read = name => parseAdf(readArchived(archiveDir(), [name]).get(name));

/** The game's English text for a key. */
function texts() {
  const { Languages: [english], Text } = read('settings/hp_settings/string_ids.stringlookup');
  const offsets = new Map(english.SortedPairs.map(p => [p.Hash, p.TextOffset]));
  return key => {
    const at = offsets.get(hash32(key));
    return at === undefined ? undefined : Text.toString('utf8', at, Text.indexOf(0, at));
  };
}

/** Icon tooltip number → text key. The game has them in a spreadsheet. */
function tooltips() {
  const { Sheet: [sheet], Cell, StringData, ValueData } = read('settings/hp_settings/tooltip_icon_data.bin');
  const cell = (row, column) => {
    const { Type, DataIndex } = Cell[sheet.CellIndex[row * sheet.Cols + column]];
    return Type === 1 ? StringData[DataIndex] : Type === 2 ? ValueData[DataIndex] : null;
  };
  return new Map(Array.from({ length: sheet.Rows - 1 }, (_, i) => [cell(i + 1, 0), cell(i + 1, 2)]));
}

/** Every reserve names the packages of its outposts in a slightly different way. */
function packages(spawnFile) {
  const [, folder, place] = /^(.*\/)spawn_points_(.+)\.bl$/.exec(spawnFile);
  return [`outposts/outpost_${place}_#`, `outposts/outpost_${place}_0#`, `outposts/outpost_${place}_#_main`, `outposts/${place}_outpost_#`,
    `outposts/${place}_outpost#`, `outposts/outposts_${place}_#`, 'outposts/outpost_#', `trailheads/trailhead_${place}_#`,
    'z00/outpost_locations/outpost_location_#', 'poi_locations/outpost_locations/outpost_location_#']
    .flatMap(p => Array.from({ length: MOST }, (_, n) => `${folder}${p.replace('#', String(n).padStart(2, '0'))}.nl`));
}

const text = texts(), keys = tooltips(), result = {};
for (const id of namedReserves()) {
  const { outposts, spawnFile } = reserve(id), icons = [];
  for (const file of readArchived(archiveDir(), packages(spawnFile)).values()) {
    for (const { name, data } of sarcFiles(file)) {
      if (!name.endsWith('.blo')) continue;
      for (const { props } of walk(parseRtpc(data))) {
        const key = keys.get(props.get(TOOLTIP))?.replace(/_uppercase$/, '');
        if (props.get(CLASS) === 'CPOI' && /outpost|trailhead/.test(key)) icons.push({ key, id: props.get(OBJECT_ID), at: props.get(TRANSFORM) });
      }
    }
  }
  const distance = (o, i) => Math.hypot(o.x - i.at[12], o.z - i.at[14]), known = {};
  for (const o of outposts) {
    const icon = icons.filter(i => distance(o, i) < NEAR).sort((a, b) => distance(o, a) - distance(o, b))[0];
    if (icon) known[o.key] = [text(icon.key), icon.id.toString(16)];
  }
  // A few outposts have no icon file. Their names have the same numbers as the outposts, if those of the others do.
  const pattern = icons[0]?.key.replace(/\d+/, '#'), textKey = o => pattern?.replace('#', o.key.replace('outpost ', '').padStart(2, '0'));
  const numbered = outposts.filter(o => o.key.startsWith('outpost ')), sure = numbered.filter(o => known[o.key]);
  if (sure.every(o => text(textKey(o)) === known[o.key][0])) {
    for (const o of numbered) if (!known[o.key] && text(textKey(o))) known[o.key] = [text(textKey(o))];
  }
  result[id] = known;
  const count = Object.values(known);
  console.log(`${reserveName(id)}: ${outposts.length} outposts, ${count.length} names, ${count.filter(k => k[1]).length} icons`);
}
const lines = Object.entries(result).map(([id, known]) => `  ${JSON.stringify(id)}: {\n${Object.entries(known).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n  }`);
fs.writeFileSync(new URL('../src/outposts.json', import.meta.url), `{\n${lines.join(',\n')}\n}\n`);
