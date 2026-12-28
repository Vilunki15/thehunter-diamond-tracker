// Pelin tiedostomuotojen lukijat: ADF, RTPC, SARC ja arkistot (.tab/.arc).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** Pelin nimitiiviste (Bob Jenkinsin lookup3, hashlittle). */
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
  const loppu = Buffer.alloc(12);
  key.copy(loppu, 0, p);
  a = (a + loppu.readInt32LE(0)) | 0; b = (b + loppu.readInt32LE(4)) | 0; c = (c + loppu.readInt32LE(8)) | 0;
  c = ((c ^ b) - rot(b, 14)) | 0;
  a = ((a ^ c) - rot(c, 11)) | 0;
  b = ((b ^ a) - rot(a, 25)) | 0;
  c = ((c ^ b) - rot(b, 16)) | 0;
  a = ((a ^ c) - rot(c, 4)) | 0;
  b = ((b ^ a) - rot(a, 14)) | 0;
  return ((c ^ b) - rot(b, 24)) >>> 0;
}

/** Luvun alimmat 32 bittiä. Pelin 64-bittiset tunnukset eivät aina mahdu JavaScriptin Numberiin. */
export const u32 = v => (typeof v === 'bigint' ? Number(BigInt.asUintN(32, v)) : v >>> 0);

const kokonaisluku = v => (v >= Number.MIN_SAFE_INTEGER && v <= Number.MAX_SAFE_INTEGER ? Number(v) : v);

/** NUL-merkkiin päättyvä merkkijono. */
function teksti(b, o) {
  return b.toString('latin1', o, b.indexOf(0, o));
}

// --- ADF: tallennukset ja paikkakartat -------------------------------------

const PERUS = new Map([
  [0x0CA2821D, [1, (b, o) => b.readUInt8(o)]], [0x580D0A62, [1, (b, o) => b.readInt8(o)]],
  [0xD13FCF93, [2, (b, o) => b.readInt16LE(o)]], [0x86D152BD, [2, (b, o) => b.readUInt16LE(o)]],
  [0x192FE633, [4, (b, o) => b.readInt32LE(o)]], [0x075E4E4F, [4, (b, o) => b.readUInt32LE(o)]],
  [0xAF41354F, [8, (b, o) => kokonaisluku(b.readBigInt64LE(o))]],
  [0xA139E01F, [8, (b, o) => kokonaisluku(b.readBigUInt64LE(o))]],
  [0x7515A207, [4, (b, o) => b.readFloatLE(o)]], [0xC609F663, [8, (b, o) => b.readDoubleLE(o)]],
]);

const ADF = Buffer.from(' FDA');

/** Lukee ADF-lohkon ensimmäisen instanssin olioiksi ja taulukoiksi. */
export function parseAdf(b) {
  if (!b.subarray(0, 4).equals(ADF)) throw new Error('ei ADF-tiedosto');
  const [, io, tc, to, , , nc, no] = Array.from({ length: 8 }, (_, i) => b.readUInt32LE(8 + 4 * i));
  const nimet = [];
  let p = no + nc;
  for (let i = 0; i < nc; i++) {
    const pituus = b[no + i];
    nimet.push(b.toString('latin1', p, p + pituus));
    p += pituus + 1;
  }
  const tyypit = new Map();
  p = to;
  for (let i = 0; i < tc; i++) {
    const laji = b.readUInt32LE(p), koko = b.readUInt32LE(p + 4), tunnus = b.readUInt32LE(p + 12);
    const alkio = b.readUInt32LE(p + 28), pituus = b.readUInt32LE(p + 32), maara = b.readUInt32LE(p + 36);
    const jasenet = [];
    p += 40;
    if (laji === 1) {
      for (let k = 0; k < maara; k++, p += 32) {
        jasenet.push([nimet[Number(b.readBigUInt64LE(p))], b.readUInt32LE(p + 8), b.readUInt32LE(p + 16) & 0xFFFFFF]);
      }
    } else if (laji === 8) {
      p += 12 * maara;
    }
    tyypit.set(tunnus, { laji, koko, alkio, pituus, jasenet });
  }
  const juuri = b.readUInt32LE(io + 4), kanta = b.readUInt32LE(io + 8);

  function taulukko(t, o, n) {
    const perus = PERUS.get(t), koko = perus ? perus[0] : tyypit.get(t).koko;
    return Array.from({ length: n }, (_, i) => arvo(t, o + i * koko));
  }
  function arvo(t, o) {
    const perus = PERUS.get(t);
    if (perus) return perus[1](b, o);
    const tyyppi = tyypit.get(t);
    if (!tyyppi) return null;
    switch (tyyppi.laji) {
      case 1: return Object.fromEntries(tyyppi.jasenet.map(([nimi, jt, jo]) => [nimi, arvo(jt, o + jo)]));
      case 2: { const a = b.readUInt32LE(o); return a ? arvo(tyyppi.alkio, kanta + a) : null; }
      case 3: return taulukko(tyyppi.alkio, kanta + b.readUInt32LE(o), Number(b.readBigUInt64LE(o + 8)));
      case 4: return taulukko(tyyppi.alkio, o, tyyppi.pituus);
      case 8: return b.readInt32LE(o);
      case 9: return b.readUInt32LE(o);
      default: return null;
    }
  }
  return arvo(juuri, kanta);
}

/** Etsii kaikki peräkkäiset ADF-lohkot isommasta tiedostosta. */
export function splitAdf(b) {
  const alku = Buffer.from(' FDA\x04'), kohdat = [];
  for (let p = b.indexOf(alku); p >= 0; p = b.indexOf(alku, p + 4)) kohdat.push(p);
  return kohdat.map((k, i) => b.subarray(k, kohdat[i + 1] ?? b.length));
}

/** Purkaa pelin tallennustiedoston (32 tavun otsikko + zlib + ADF). */
export function readSave(tiedosto) {
  const raaka = zlib.inflateSync(fs.readFileSync(tiedosto).subarray(32));
  const alku = raaka.indexOf(ADF);
  if (alku < 0) throw new Error('tallennuksessa ei ole ADF-lohkoa');
  return parseAdf(raaka.subarray(alku));
}

// --- RTPC: asetuspuut -------------------------------------------------------

/** Palauttaa juurisolmun: { tunnus, arvot: Map, lapset }. */
export function parseRtpc(b) {
  if (b.toString('latin1', 0, 4) !== 'RTPC') throw new Error('ei RTPC-tiedosto');
  function solmu(o) {
    const data = b.readUInt32LE(o + 4), arvoja = b.readUInt16LE(o + 8), lapsia = b.readUInt16LE(o + 10);
    const arvot = new Map();
    for (let i = 0; i < arvoja; i++) {
      const q = data + 9 * i, tyyppi = b[q + 8];
      if (tyyppi === 1) arvot.set(b.readUInt32LE(q), b.readUInt32LE(q + 4));
      else if (tyyppi === 2) arvot.set(b.readUInt32LE(q), b.readFloatLE(q + 4));
      else if (tyyppi === 3) arvot.set(b.readUInt32LE(q), teksti(b, b.readUInt32LE(q + 4)));
    }
    const q = (data + 9 * arvoja + 3) & ~3;
    return { tunnus: b.readUInt32LE(o), arvot, lapset: Array.from({ length: lapsia }, (_, i) => solmu(q + 12 * i)) };
  }
  return solmu(8);
}

export function* walk(solmu) {
  yield solmu;
  for (const lapsi of solmu.lapset) yield* walk(lapsi);
}

// --- SARC ja arkistot -------------------------------------------------------

export function* sarcFiles(b) {
  const loppu = 16 + b.readUInt32LE(12) - 8;
  for (let p = 16; p < loppu;) {
    const n = b.readUInt32LE(p);
    if (n <= 0 || n >= 400) break;
    const nimi = b.toString('latin1', p + 4, p + 4 + n).split('\0')[0];
    const o = b.readUInt32LE(p + 4 + n), koko = b.readUInt32LE(p + 8 + n);
    yield { nimi, data: b.subarray(o, o + koko) };
    p += 12 + n;
  }
}

function unpackAaf(b) {
  if (b.toString('latin1', 0, 4) !== 'AAF\0') return b;
  const osat = [];
  let q = b.indexOf('EWAM') - 12;
  while (q >= 0 && q < b.length - 16 && b.toString('latin1', q + 12, q + 16) === 'EWAM') {
    const pakattu = b.readUInt32LE(q), askel = b.readUInt32LE(q + 8);
    osat.push(zlib.inflateRawSync(b.subarray(q + 16, q + 16 + pakattu)));
    if (!askel) break;
    q += askel;
  }
  return Buffer.concat(osat);
}

const jarjestys = tab => {
  const runko = path.basename(tab, '.tab'), numerot = runko.replace(/\D/g, '');
  return [numerot ? Number(numerot) : -1, runko];
};

/** Hakee nimetyt tiedostot pelin arkistoista. Myöhempi arkisto voittaa. Palauttaa Mapin nimi → Buffer. */
export function readArchived(arkistot, nimet) {
  const halutut = new Map(nimet.map(n => [hash32(n), n]));
  const loydetyt = new Map();
  const tabit = fs.readdirSync(arkistot).filter(f => f.endsWith('.tab'))
    .map(f => ({ f, j: jarjestys(f) }))
    .sort((a, b) => a.j[0] - b.j[0] || (a.j[1] < b.j[1] ? -1 : 1));
  for (const { f } of tabit) {
    const b = fs.readFileSync(path.join(arkistot, f));
    for (let p = 12; p + 12 <= b.length; p += 12) {
      const nimi = halutut.get(b.readUInt32LE(p));
      if (nimi) loydetyt.set(nimi, { arc: f.slice(0, -4) + '.arc', kohta: b.readUInt32LE(p + 4), koko: b.readUInt32LE(p + 8) });
    }
  }
  const tulos = new Map();
  for (const [nimi, { arc, kohta, koko }] of loydetyt) {
    const fd = fs.openSync(path.join(arkistot, arc), 'r');
    try {
      const b = Buffer.alloc(koko);
      fs.readSync(fd, b, 0, koko, kohta);
      tulos.set(nimi, unpackAaf(b));
    } finally {
      fs.closeSync(fd);
    }
  }
  return tulos;
}
