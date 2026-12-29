// The real borders of the reserves. The game has them as hand-drawn polygons, one for each reserve.
import { parseRtpc, readArchived, sarcFiles, walk } from './formats.js';
import { archiveDir } from './paths.js';

const CLASS = 0x1473B179, NAME = 0xD31AB684, TRANSFORM = 0x6CA6D4B9;
const RESERVE_ID = 0x43718E05, POINTS = 0x1C1D51A9;   // the names behind these hashes are not known
// Up to four reserves share a world. The last ones do not exist yet: a game update may add them.
const WORLDS = ['base', ...Array.from({ length: 11 }, (_, i) => `world${i + 2}`)];

/** Places inside the border that the game counts as outside it. */
const HOLES = { 6: [{ x: -10900, z: -11795, text: 'Railway, probably a tunnel\nThe game counts this as outside the reserve' }] };
export const holes = id => HOLES[id] ?? [];

/** The corners of a region in the game's coordinates. Some regions are turned, so moving them is not enough. */
export function corners(points, m) {
  return Array.from({ length: Math.floor(points.length / 4) }, (_, i) => {
    const x = points[4 * i], z = points[4 * i + 2];   // four numbers for each corner; the second is the height
    return { x: Math.round(x * m[0] + z * m[8] + m[12]), z: Math.round(x * m[2] + z * m[10] + m[14]) };
  });
}

let borders = null;

/** The border of a reserve as a list of { x, z }, or null if the game's files do not tell it. */
export function border(id) {
  borders ??= readBorders();
  return borders.get(id) ?? null;
}

function readBorders() {
  const result = new Map();
  for (const pack of readArchived(archiveDir(), WORLDS.map(w => `worlds/${w}/global/global.bl`)).values()) {
    const file = [...sarcFiles(pack)].find(f => f.name.endsWith('/global.blo'));
    if (!file) continue;
    for (const { props } of walk(parseRtpc(file.data))) {
      // Smaller regions can carry the id of a reserve too, so the name decides.
      if (props.get(CLASS) !== 'CRegion' || !/^reserve_\d+$/.test(props.get(NAME) ?? '')) continue;
      const line = corners(props.get(POINTS) ?? [], props.get(TRANSFORM));
      if (line.length > 2) result.set(props.get(RESERVE_ID), line);
    }
  }
  return result;
}
