// The game's own map of a reserve as a PNG picture, put together from the game's map tiles.
import zlib from 'node:zlib';
import { readArchived } from './formats.js';
import { reserve } from './gamedata.js';
import { archiveDir } from './paths.js';

const SIDE = 8, PIXELS = 512, METRES = 2048;   // the middle zoom level: 8 × 8 tiles, 4 metres per pixel
const MARGIN = 512, EDGE = 200;                // metres of map around the hunting area and around the border
const HEADER = 128;                            // bytes before the pixels of a tile

/** The tiles that cover the hunting area and the border: { left, top, right, bottom } as tile numbers. */
function tilesOf({ area, border, map }) {
  const tile = (metres, start) => Math.max(0, Math.min(SIDE - 1, Math.floor((metres - start) / METRES)));
  const xs = (border ?? []).map(p => p.x), zs = (border ?? []).map(p => p.z);
  return {
    left: tile(Math.min(area.x0 - MARGIN, ...xs.map(x => x - EDGE)), map.x), right: tile(Math.max(area.x1 + MARGIN, ...xs.map(x => x + EDGE)) - 1, map.x),
    top: tile(Math.min(area.z0 - MARGIN, ...zs.map(z => z - EDGE)), map.z), bottom: tile(Math.max(area.z1 + MARGIN, ...zs.map(z => z + EDGE)) - 1, map.z),
  };
}

/** Where the picture lies in the game's coordinates, in metres. */
export function mapBox(id) {
  const { map } = reserve(id), t = tilesOf(reserve(id));
  return {
    x0: map.x + t.left * METRES, x1: map.x + (t.right + 1) * METRES,
    z0: map.z + t.top * METRES, z1: map.z + (t.bottom + 1) * METRES,
  };
}

/** Unpacks a BC1 tile into the picture. Each block of 4 × 4 pixels has two colours, and two between them. */
export function drawTile(tile, picture, width, left, top) {
  const colours = new Uint8Array(12);
  let p = 0;
  for (let y = 0; y < PIXELS; y += 4) {
    for (let x = 0; x < PIXELS; x += 4, p += 8) {
      const a = tile.readUInt16LE(p), b = tile.readUInt16LE(p + 2), choices = tile.readUInt32LE(p + 4);
      for (const [k, shift, max] of [[0, 11, 31], [1, 5, 63], [2, 0, 31]]) {
        const u = (a >> shift & max) * 255 / max, v = (b >> shift & max) * 255 / max;
        colours[k] = u;
        colours[3 + k] = v;
        colours[6 + k] = a > b ? (2 * u + v) / 3 : (u + v) / 2;
        colours[9 + k] = a > b ? (u + 2 * v) / 3 : 0;
      }
      for (let i = 0; i < 16; i++) {
        const c = 3 * (choices >>> 2 * i & 3), o = 3 * ((top + y + (i >> 2)) * width + left + x + (i & 3));
        picture[o] = colours[c]; picture[o + 1] = colours[c + 1]; picture[o + 2] = colours[c + 2];
      }
    }
  }
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(b) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** A PNG file from the red, green and blue bytes of each pixel. */
export function png(picture, width, height) {
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length);
    b.write(type, 4, 'latin1');
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
    return b;
  };
  const header = Buffer.alloc(13), line = 3 * width, rows = Buffer.alloc((line + 1) * height);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8);                       // 8 bits per colour, no transparency
  for (let y = 0; y < height; y++) picture.copy(rows, y * (line + 1) + 1, y * line, (y + 1) * line);
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}

/** The map picture of a reserve, or null if the game has none. */
export function mapImage(id) {
  const { left, top, right, bottom } = tilesOf(reserve(id)), wanted = new Map();
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) wanted.set(`textures/ui/map_reserve_${id}/zoom2/${y * SIDE + x}.ddsc`, [x - left, y - top]);
  }
  const files = readArchived(archiveDir(), [...wanted.keys()]);
  if (!files.size) return null;
  const width = PIXELS * (right - left + 1), height = PIXELS * (bottom - top + 1), picture = Buffer.alloc(3 * width * height);
  for (const [name, tile] of files) {
    const [x, y] = wanted.get(name);
    drawTile(tile.subarray(HEADER), picture, width, x * PIXELS, y * PIXELS);
  }
  return png(picture, width, height);
}
