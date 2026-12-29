// The outposts of a reserve: their places, their names, and the ids that tell which ones the player has visited.
import fs from 'node:fs';
import { parseRtpc, readArchived, sarcFiles, walk } from './formats.js';
import { archiveDir } from './paths.js';

const CLASS = 0x1473B179, NAME = 0xD31AB684, TRANSFORM = 0x6CA6D4B9, OBJECT_ID = 0xCFFF8405;
const OTHER_NAMES = { trailhead: 'Trailhead', shooting_range: 'Shooting range' };

/** Reserve → outpost → [name, the id of its map icon]. The game keeps these in big files, so tools/outposts.js collects them. */
const KNOWN = JSON.parse(fs.readFileSync(new URL('./outposts.json', import.meta.url), 'utf8'));

/** The save has the same id with its four 16-bit parts in the opposite order. */
export const savedId = id => [0n, 16n, 32n, 48n].reduce((sum, shift) => sum << 16n | (id >> shift & 0xFFFFn), 0n);

/** What a spawn point and the trigger that unlocks it have in common, for example "outpost 4". */
function keyOf(name) {
  const [, kind, n] = /(?:^|_)(outpost|op|trailhead)_(\d+)/.exec(name) ?? /^(mm)(\d+)_(?:unlock_)?spawn_point$/.exec(name) ?? /(shooting_range)()/.exec(name) ?? [];
  return kind && `${kind === 'op' ? 'outpost' : kind} ${Number(n)}`;
}

/** A list of { key, name, x, z, trigger, icon }. The last two are ids as the save has them, or null. `file` has the reserve's spawn points. */
export function readOutposts(id, file) {
  const pack = readArchived(archiveDir(), [file]).get(file);
  const tree = pack && [...sarcFiles(pack)].find(f => f.name.endsWith('.blo'));
  if (!tree) return [];
  const points = [], triggers = new Map();
  for (const { props } of walk(parseRtpc(tree.data))) {
    const type = props.get(CLASS), key = keyOf(props.get(NAME) ?? '');
    if (!key) continue;   // also the point where a new player starts
    if (type === 'CPlayerSpawnPoint') points.push({ key, at: props.get(TRANSFORM) });
    else if (type === 'CCollectable') triggers.set(key, savedId(props.get(OBJECT_ID)));
  }
  return points.map(({ key, at }) => {
    const [name, icon] = KNOWN[id]?.[key] ?? [];
    return {
      key, name: name ?? OTHER_NAMES[key.split(' ')[0]] ?? 'Outpost', x: Math.round(at[12]), z: Math.round(at[14]),
      trigger: triggers.get(key) ?? null, icon: icon ? savedId(BigInt(`0x${icon}`)) : null,
    };
  });
}
