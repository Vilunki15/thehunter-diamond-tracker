"""Pelin tiedostomuotojen lukijat: ADF, RTPC, SARC ja arkistot (.tab/.arc)."""
import glob
import os
import struct
import zlib

M32 = 0xFFFFFFFF


def hash32(text):
    """Pelin nimitiiviste (Bob Jenkinsin lookup3, hashlittle)."""
    key = text.encode()
    n = len(key)
    a = b = c = (0xDEADBEEF + n) & M32
    rot = lambda x, k: ((x << k) | (x >> (32 - k))) & M32
    p = 0
    while n > 12:
        x, y, z = struct.unpack_from('<III', key, p)
        a = (a + x) & M32; b = (b + y) & M32; c = (c + z) & M32
        a = ((a - c) & M32) ^ rot(c, 4);  c = (c + b) & M32
        b = ((b - a) & M32) ^ rot(a, 6);  a = (a + c) & M32
        c = ((c - b) & M32) ^ rot(b, 8);  b = (b + a) & M32
        a = ((a - c) & M32) ^ rot(c, 16); c = (c + b) & M32
        b = ((b - a) & M32) ^ rot(a, 19); a = (a + c) & M32
        c = ((c - b) & M32) ^ rot(b, 4);  b = (b + a) & M32
        p += 12
        n -= 12
    if n == 0:
        return c
    x, y, z = struct.unpack('<III', key[p:].ljust(12, b'\0'))
    a = (a + x) & M32; b = (b + y) & M32; c = (c + z) & M32
    c = ((c ^ b) - rot(b, 14)) & M32
    a = ((a ^ c) - rot(c, 11)) & M32
    b = ((b ^ a) - rot(a, 25)) & M32
    c = ((c ^ b) - rot(b, 16)) & M32
    a = ((a ^ c) - rot(c, 4)) & M32
    b = ((b ^ a) - rot(a, 14)) & M32
    return ((c ^ b) - rot(b, 24)) & M32


# --- ADF: tallennukset ja paikkakartat -------------------------------------

_PRIM = {
    0x0CA2821D: ('B', 1), 0x580D0A62: ('b', 1), 0xD13FCF93: ('h', 2), 0x86D152BD: ('H', 2),
    0x192FE633: ('i', 4), 0x075E4E4F: ('I', 4), 0xAF41354F: ('q', 8), 0xA139E01F: ('Q', 8),
    0x7515A207: ('f', 4), 0xC609F663: ('d', 8),
}


def parse_adf(b):
    """Lukee ADF-lohkon ensimmäisen instanssin sanakirjoiksi ja listoiksi."""
    if b[:4] != b' FDA':
        raise ValueError('ei ADF-tiedosto')
    _, io, tc, to, _, _, nc, no = struct.unpack_from('<8I', b, 8)
    names, p = [], no + nc
    for ln in b[no:no + nc]:
        names.append(b[p:p + ln].decode('latin1'))
        p += ln + 1
    types, p = {}, to
    for _ in range(tc):
        kind, size, _, th, _, _, elem, length = struct.unpack_from('<IIIIQIII', b, p)
        count = struct.unpack_from('<I', b, p + 36)[0]
        p += 40
        members = []
        if kind == 1:
            for _ in range(count):
                n, t, _, o, _, _ = struct.unpack_from('<QIIIIQ', b, p)
                members.append((names[n], t, o & 0xFFFFFF))
                p += 32
        elif kind == 8:
            p += 12 * count
        types[th] = (kind, size, elem, length, members)
    _, root, base, _ = struct.unpack_from('<IIII', b, io)

    def size_of(t):
        return _PRIM[t][1] if t in _PRIM else types[t][1]

    def array(t, o, n):
        if t in _PRIM:
            return list(struct.unpack_from('<%d%s' % (n, _PRIM[t][0]), b, o))
        s = size_of(t)
        return [value(t, o + i * s) for i in range(n)]

    def value(t, o):
        if t in _PRIM:
            return struct.unpack_from('<' + _PRIM[t][0], b, o)[0]
        if t not in types:
            return None
        kind, _, elem, length, members = types[t]
        if kind == 1:
            return {n: value(mt, o + mo) for n, mt, mo in members}
        if kind == 2:
            a = struct.unpack_from('<I', b, o)[0]
            return value(elem, base + a) if a else None
        if kind == 3:
            a, _, n = struct.unpack_from('<IIQ', b, o)
            return array(elem, base + a, n)
        if kind == 4:
            return array(elem, o, length)
        if kind == 8:
            return struct.unpack_from('<i', b, o)[0]
        if kind == 9:
            return struct.unpack_from('<I', b, o)[0]
        return None

    return value(root, base)


def split_adf(b):
    """Etsii kaikki peräkkäiset ADF-lohkot isommasta tiedostosta."""
    starts, p = [], b.find(b' FDA\x04')
    while p >= 0:
        starts.append(p)
        p = b.find(b' FDA\x04', p + 4)
    for i, s in enumerate(starts):
        yield b[s:starts[i + 1] if i + 1 < len(starts) else len(b)]


def read_save(path):
    """Purkaa pelin tallennustiedoston (32 tavun otsikko + zlib + ADF)."""
    with open(path, 'rb') as f:
        raw = zlib.decompressobj().decompress(f.read()[32:])
    return parse_adf(raw[raw.index(b' FDA'):])


# --- RTPC: asetuspuut -------------------------------------------------------

def parse_rtpc(b):
    """Palauttaa juurisolmun muodossa (nimitiiviste, ominaisuudet, lapset)."""
    if b[:4] != b'RTPC':
        raise ValueError('ei RTPC-tiedosto')

    def node(o):
        h, data, pc, cc = struct.unpack_from('<IIHH', b, o)
        props = {}
        for i in range(pc):
            k, v, t = struct.unpack_from('<IIB', b, data + 9 * i)
            if t == 0:
                continue
            if t == 2:
                v = struct.unpack('<f', struct.pack('<I', v))[0]
            elif t == 3:
                v = b[v:b.index(b'\0', v)].decode('latin1')
            elif t != 1:
                continue
            props[k] = v
        q = (data + 9 * pc + 3) & ~3
        return h, props, [node(q + 12 * i) for i in range(cc)]

    return node(8)


def walk(node):
    yield node
    for child in node[2]:
        yield from walk(child)


# --- SARC ja arkistot -------------------------------------------------------

def sarc_files(b):
    toc = struct.unpack_from('<I', b, 12)[0]
    p = 16
    while p < 16 + toc - 8:
        n = struct.unpack_from('<I', b, p)[0]
        if not 0 < n < 400:
            break
        name = b[p + 4:p + 4 + n].split(b'\0')[0].decode('latin1')
        o, z = struct.unpack_from('<II', b, p + 4 + n)
        yield name, o, z
        p += 12 + n


def _unpack_aaf(b):
    if b[:4] != b'AAF\0':
        return b
    q, out = b.index(b'EWAM') - 12, []
    while q < len(b) - 16 and b[q + 12:q + 16] == b'EWAM':
        packed, _, step = struct.unpack_from('<III', b, q)
        out.append(zlib.decompressobj(-15).decompress(b[q + 16:q + 16 + packed]))
        if not step:
            break
        q += step
    return b''.join(out)


def read_archived(archive_dir, names):
    """Hakee nimetyt tiedostot pelin arkistoista. Myöhempi arkisto voittaa."""
    want = {hash32(n): n for n in names}
    found = {}
    for tab in sorted(glob.glob(os.path.join(archive_dir, '*.tab')), key=_archive_order):
        with open(tab, 'rb') as f:
            b = f.read()
        for key, name in want.items():
            pat, p = struct.pack('<I', key), 12
            while (p := b.find(pat, p)) >= 0:
                if p % 4 == 0 and (p - 12) % 12 == 0:
                    found[name] = (tab[:-4] + '.arc',) + struct.unpack_from('<II', b, p + 4)
                    break
                p += 1
    out = {}
    for name, (arc, offset, size) in found.items():
        with open(arc, 'rb') as f:
            f.seek(offset)
            out[name] = _unpack_aaf(f.read(size))
    return out


def _archive_order(path):
    stem = os.path.splitext(os.path.basename(path))[0]
    digits = ''.join(c for c in stem if c.isdigit())
    return (int(digits) if digits else -1, stem)
