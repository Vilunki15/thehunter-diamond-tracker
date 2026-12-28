"""Pelin omat tiedot: lajien asteikot, päivärytmit ja paikkojen sijainnit."""
import functools
import math

from . import formats, paths

TILE = 32          # metriä
GRID = 256         # ruutua sivulla
NEED = {1: 'syö', 2: 'juo', 3: 'lepää'}

_CLASS, _NAME, _TYPE_ID = 0x1473B179, 0xD31AB684, 0x19B8918C
_h = formats.hash32
_ENGLISH = {'eu_rabbit': 'European rabbit', 'eu_hare': 'European hare', 'eu_bison': 'European bison',
            'prong_horn': 'Pronghorn', 'mexican_bobcat': 'Mexican bobcat', 'wild_hog': 'Wild hog',
            'pere_davids_deer': "Père David's deer", 'rockymountain_elk': 'Rocky Mountain elk',
            'sidestriped_jackal': 'Side-striped jackal', 'green_wing_teal': 'Green-winged teal'}


def display_name(key):
    return _ENGLISH.get(key) or key.replace('_', ' ').capitalize()


@functools.lru_cache(None)
def species():
    """{animal_type_id: {'key', 'lo', 'hi'}}. lo–hi on lajin mitaliasteikko (uros ja naaras yhdessä)."""
    name = 'global/global_animal_types'
    pack = formats.read_archived(paths.archive_dir(), [name + '.bl'])[name + '.bl']
    blob = next(pack[o:o + z] for n, o, z in formats.sarc_files(pack) if n == name + '.blo'
                or n.endswith('global_animal_types.blo'))
    out = {}
    for node in formats.walk(formats.parse_rtpc(blob)):
        if node[1].get(_CLASS) != 'CAnimalType':
            continue
        ranges = [(m[1].get(_h('score_min'), 0), m[1].get(_h('score_max'), 0))
                  for m in formats.walk(node)
                  if m[1].get(_CLASS) == 'SAnimalTypeScoringDistributionSettings'
                  and m[1].get(_NAME) in ('Male_Scoring', 'Female_Scoring')]
        ranges = [r for r in ranges if r[1] > 0]
        out[node[1].get(_TYPE_ID)] = {
            'key': node[1].get(_NAME),
            'lo': min((r[0] for r in ranges), default=0),
            'hi': max((r[1] for r in ranges), default=0),
        }
    return out


def medal_limits(sp):
    """Pelin mitalirajat: timantti 90 %, kulta 60 %, hopea 20 % lajin asteikosta."""
    return {m: math.floor(100 * (sp['lo'] + q * (sp['hi'] - sp['lo']))) / 100
            for m, q in (('timantti', .9), ('kulta', .6), ('hopea', .2))}


@functools.lru_cache(4)
def reserve(rid):
    """Kartan lajit ja kaikki tarvepaikat: {'species': {tunnus: ...}, 'zones': {tunnus: (x, z, ruudut)}}."""
    base = 'settings/hp_settings/reserve_%d' % rid
    files = formats.read_archived(paths.archive_dir(), [base + '.bin', base + '.bl'])
    root = formats.parse_rtpc(files[base + '.bin'])
    pops = next((n for n in root[2] if n[0] == _h('populations')), (0, {}, []))
    sched_ids = [_h('schedule_%d' % i) for i in range(16)]
    sp = {}
    for node in pops[2]:
        slots = {n[0]: (n[1].get(_h('start_time'), 0.0), n[1].get(_h('need_type'), 0))
                 for n in formats.walk(node) if n[0] in sched_ids}
        sp[node[0]] = {'type_id': node[1].get(_h('animal_type_id')),
                       'revision': node[1].get(_h('revision')),
                       'schedule': [slots[i] for i in sched_ids if i in slots]}
    zones = {}
    for blob in formats.split_adf(files[base + '.bl']):
        try:
            doc = formats.parse_adf(blob)
        except (ValueError, KeyError, IndexError):
            continue
        for layer in doc.get('Layers') or []:
            for a in layer['Areas']:
                tiles = a['Tiles']
                if not tiles or doc['Width'] != GRID:
                    continue
                lo, hi = a['AabbMin'], a['AabbMax']
                ox = lo[0] - TILE * min(t % GRID for t in tiles)
                oz = lo[2] - TILE * min(t // GRID for t in tiles)
                zones[a['key'] & 0xFFFFFFFF] = ((lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2, tiles, ox, oz)
    return {'species': sp, 'zones': zones}
