// Readers for the game's file formats: ADF, RTPC, SARC and archives (.tab/.arc).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** The game's name hash (Bob Jenkins' lookup3, hashlittle). */
export function hash32(text) {
  const key = Buffer.from(text);
  let n = key.length, p = 0;
  let a = (0xDEADBEEF + n) | 0, b = a, c = a;
  const rot = (x, k) => (x << k) | (x >>> (32 - k));
  while (n > 12) {
    a = (a + key.readInt32LE(p)) | 0; b = (b + key.readInt32LE(p + 4)) | 0; c = (c + key.readInt32LE(p + 8)) | 0;
    a = (a - c) ^ rot(c, 4);  c = (c + b) | 0;
    b = (b - a) ^ rot(a, 6);  a = (a + c) | 0;
    c = (c - b) ^ rot(b, 8);  b = (b + a) | 0;
    a = (a - c) ^ rot(c, 16); c = (c + b) | 0;
    b = (b - a) ^ rot(a, 19); a = (a + c) | 0;
    c = (c - b) ^ rot(b, 4);  b = (b + a) | 0;
    p += 12;
    n -= 12;
  }
  if (n === 0) return c >>> 0;
  const tail = Buffer.alloc(12);
  key.copy(tail, 0, p);
  a = (a + tail.readInt32LE(0)) | 0; b = (b + tail.readInt32LE(4)) | 0; c = (c + tail.readInt32LE(8)) | 0;
  c = ((c ^ b) - rot(b, 14)) | 0;
  a = ((a ^ c) - rot(c, 11)) | 0;
  b = ((b ^ a) - rot(a, 25)) | 0;
  c = ((c ^ b) - rot(b, 16)) | 0;
  a = ((a ^ c) - rot(c, 4)) | 0;
  b = ((b ^ a) - rot(a, 14)) | 0;
  return ((c ^ b) - rot(b, 24)) >>> 0;
}

/** The low 32 bits of a number. The game's 64-bit ids do not always fit in a JavaScript number. */
export const u32 = v => (typeof v === 'bigint' ? Number(BigInt.asUintN(32, v)) : v >>> 0);

const toNumber = v => (v >= Number.MIN_SAFE_INTEGER && v <= Number.MAX_SAFE_INTEGER ? Number(v) : v);

const cString = (b, o) => b.toString('latin1', o, b.indexOf(0, o));

// --- ADF: saves and need zone maps -------------------------------------------

const CHAR = 0x580D0A62, STRING = 0x8955583E;
const PRIMITIVES = new Map([
  [0x0CA2821D, [1, (b, o) => b.readUInt8(o)]], [CHAR, [1, (b, o) => b.readInt8(o)]],
  [0xD13FCF93, [2, (b, o) => b.readInt16LE(o)]], [0x86D152BD, [2, (b, o) => b.readUInt16LE(o)]],
  [0x192FE633, [4, (b, o) => b.readInt32LE(o)]], [0x075E4E4F, [4, (b, o) => b.readUInt32LE(o)]],
  [0xAF41354F, [8, (b, o) => toNumber(b.readBigInt64LE(o))]],
  [0xA139E01F, [8, (b, o) => toNumber(b.readBigUInt64LE(o))]],
  [0x7515A207, [4, (b, o) => b.readFloatLE(o)]], [0xC609F663, [8, (b, o) => b.readDoubleLE(o)]],
]);

const ADF_MAGIC = Buffer.from(' FDA');
const KIND = { struct: 1, pointer: 2, array: 3, inlineArray: 4, enumeration: 8, bitfield: 9 };

/** Reads the first instance of an ADF block into plain objects and arrays. */
export function parseAdf(b) {
  if (!b.subarray(0, 4).equals(ADF_MAGIC)) throw new Error('not an ADF file');
  const [, instanceAt, typeCount, typesAt, , , nameCount, namesAt] = Array.from({ length: 8 }, (_, i) => b.readUInt32LE(8 + 4 * i));
  const names = [];
  let p = namesAt + nameCount;
  for (let i = 0; i < nameCount; i++) {
    const length = b[namesAt + i];
    names.push(b.toString('latin1', p, p + length));
    p += length + 1;
  }
  const types = new Map();
  p = typesAt;
  for (let i = 0; i < typeCount; i++) {
    const kind = b.readUInt32LE(p), size = b.readUInt32LE(p + 4), hash = b.readUInt32LE(p + 12);
    const element = b.readUInt32LE(p + 28), length = b.readUInt32LE(p + 32), count = b.readUInt32LE(p + 36);
    const members = [];
    p += 40;
    if (kind === KIND.struct) {
      for (let k = 0; k < count; k++, p += 32) {
        members.push([names[Number(b.readBigUInt64LE(p))], b.readUInt32LE(p + 8), b.readUInt32LE(p + 16) & 0xFFFFFF]);
      }
    } else if (kind === KIND.enumeration) {
      p += 12 * count;
    }
    types.set(hash, { kind, size, element, length, members });
  }
  const root = b.readUInt32LE(instanceAt + 4), base = b.readUInt32LE(instanceAt + 8);

  function readArray(type, o, n) {
    if (type === CHAR) return b.subarray(o, o + n);   // a text, which can be tens of megabytes
    const primitive = PRIMITIVES.get(type), size = primitive?.[0] ?? types.get(type)?.size ?? 8;
    return Array.from({ length: n }, (_, i) => readValue(type, o + i * size));
  }
  function readValue(hash, o) {
    const primitive = PRIMITIVES.get(hash);
    if (primitive) return primitive[1](b, o);
    if (hash === STRING) return cString(b, base + b.readUInt32LE(o));
    const type = types.get(hash);
    if (!type) return null;
    switch (type.kind) {
      case KIND.struct: return Object.fromEntries(type.members.map(([name, t, mo]) => [name, readValue(t, o + mo)]));
      case KIND.pointer: { const at = b.readUInt32LE(o); return at ? readValue(type.element, base + at) : null; }
      case KIND.array: return readArray(type.element, base + b.readUInt32LE(o), Number(b.readBigUInt64LE(o + 8)));
      case KIND.inlineArray: return readArray(type.element, o, type.length);
      case KIND.enumeration: return b.readInt32LE(o);
      case KIND.bitfield: return b.readUInt32LE(o);
      default: return null;
    }
  }
  return readValue(root, base);
}

/** Finds every ADF block in a file that holds several in a row. */
export function splitAdf(b) {
  const magic = Buffer.from(' FDA\x04'), starts = [];
  for (let p = b.indexOf(magic); p >= 0; p = b.indexOf(magic, p + 4)) starts.push(p);
  return starts.map((s, i) => b.subarray(s, starts[i + 1] ?? b.length));
}

/** Unpacks a save file (32-byte header + zlib + ADF). */
export function readSave(file) {
  const raw = zlib.inflateSync(fs.readFileSync(file).subarray(32));
  const start = raw.indexOf(ADF_MAGIC);
  if (start < 0) throw new Error('no ADF block in the save file');
  return parseAdf(raw.subarray(start));
}

// --- RTPC: settings trees ----------------------------------------------------

const FLOATS = { 4: 2, 5: 3, 6: 4, 7: 9, 8: 16 };   // vectors and matrices by property type
const FLOAT_LIST = 10;                                // its length comes first

/** Returns the root node: { hash, props: Map, children }. A 64-bit id is a BigInt. */
export function parseRtpc(b) {
  if (b.toString('latin1', 0, 4) !== 'RTPC') throw new Error('not an RTPC file');
  function readNode(o) {
    const data = b.readUInt32LE(o + 4), propCount = b.readUInt16LE(o + 8), childCount = b.readUInt16LE(o + 10);
    const props = new Map();
    for (let i = 0; i < propCount; i++) {
      const q = data + 9 * i, key = b.readUInt32LE(q), value = b.readUInt32LE(q + 4), type = b[q + 8];   // a long value is an offset
      if (type === 1) props.set(key, value);
      else if (type === 2) props.set(key, b.readFloatLE(q + 4));
      else if (type === 3) props.set(key, cString(b, value));
      else if (type in FLOATS) props.set(key, Array.from({ length: FLOATS[type] }, (_, k) => b.readFloatLE(value + 4 * k)));
      else if (type === FLOAT_LIST) props.set(key, Array.from({ length: b.readUInt32LE(value) }, (_, k) => b.readFloatLE(value + 4 + 4 * k)));
      else if (type === 13) props.set(key, b.readBigUInt64LE(value));
    }
    const q = (data + 9 * propCount + 3) & ~3;
    return { hash: b.readUInt32LE(o), props, children: Array.from({ length: childCount }, (_, i) => readNode(q + 12 * i)) };
  }
  return readNode(8);
}

export function* walk(node) {
  yield node;
  for (const child of node.children) yield* walk(child);
}

// --- SARC and archives -------------------------------------------------------

export function* sarcFiles(b) {
  const end = 16 + b.readUInt32LE(12) - 8;
  for (let p = 16; p < end;) {
    const n = b.readUInt32LE(p);
    if (n <= 0 || n >= 400) break;
    const name = b.toString('latin1', p + 4, p + 4 + n).split('\0')[0];
    const o = b.readUInt32LE(p + 4 + n), size = b.readUInt32LE(p + 8 + n);
    yield { name, data: b.subarray(o, o + size) };
    p += 12 + n;
  }
}

function unpackAaf(b) {
  if (b.toString('latin1', 0, 4) !== 'AAF\0') return b;
  const parts = [];
  let q = b.indexOf('EWAM') - 12;
  while (q >= 0 && q < b.length - 16 && b.toString('latin1', q + 12, q + 16) === 'EWAM') {
    const packed = b.readUInt32LE(q), step = b.readUInt32LE(q + 8);
    parts.push(zlib.inflateRawSync(b.subarray(q + 16, q + 16 + packed)));
    if (!step) break;
    q += step;
  }
  return Buffer.concat(parts);
}

function archiveOrder(tab) {
  const stem = path.basename(tab, '.tab'), digits = stem.replace(/\D/g, '');
  return { number: digits ? Number(digits) : -1, stem };
}

/** Fetches the named files from the game's archives. A later archive wins. Returns a Map of name → Buffer. */
export function readArchived(archiveDir, names) {
  const wanted = new Map(names.map(n => [hash32(n), n]));
  const found = new Map();
  const tabs = fs.readdirSync(archiveDir).filter(f => f.endsWith('.tab'))
    .map(file => ({ file, ...archiveOrder(file) }))
    .sort((a, b) => a.number - b.number || (a.stem < b.stem ? -1 : 1));
  for (const { file } of tabs) {
    const b = fs.readFileSync(path.join(archiveDir, file));
    for (let p = 12; p + 12 <= b.length; p += 12) {
      const name = wanted.get(b.readUInt32LE(p));
      if (name) found.set(name, { arc: file.slice(0, -4) + '.arc', offset: b.readUInt32LE(p + 4), size: b.readUInt32LE(p + 8) });
    }
  }
  const files = new Map();
  for (const [name, { arc, offset, size }] of found) {
    const fd = fs.openSync(path.join(archiveDir, arc), 'r');
    try {
      const b = Buffer.alloc(size);
      fs.readSync(fd, b, 0, size, offset);
      files.set(name, unpackAaf(b));
    } finally {
      fs.closeSync(fd);
    }
  }
  return files;
}
