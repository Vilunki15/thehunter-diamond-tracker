"""Pelaajan tallennukset yhdistettynä pelin tietoihin. Tiedostot avataan vain lukemista varten."""
import os

from . import formats, gamedata, paths
from .reserves import RESERVES

U32 = 0xFFFFFFFF
# Skannerin tekijän havainto: peli luo vesilintujen kannat usein uudelleen, kun kartta ladataan.
WATERFOWL = ('goose', 'mallard', 'teal', 'wigeon', 'duck', 'goldeneye', 'gadwall', 'pintail')


def _path(name):
    return os.path.join(paths.saves_dir(), name)


def stamp(rid):
    """Muuttuu, kun jokin kartan näkymään vaikuttava tallennus muuttuu."""
    out = []
    for name in ('animal_population_%d' % rid, 'found_need_zones_adf', 'playerinformation_adf'):
        try:
            out.append(os.stat(_path(name)).st_mtime_ns)
        except FileNotFoundError:
            out.append(0)
    return '-'.join(map(str, out))


def _optional(name):
    try:
        return formats.read_save(_path(name))
    except (OSError, ValueError, formats.zlib.error):
        return {}


def _player(rid):
    info = _optional('playerinformation_adf')
    chain = (info.get('LastPlayerPositions_Memory') or {}).get('ChainMemory') or []
    pos = next((c['Value'] for c in chain if c['Key'] == rid), None)
    if pos and not (pos['X'] or pos['Z']):
        pos = None
    return info.get('TimeOfDay'), pos and [round(pos['X']), round(pos['Z'])]


def _found(rid):
    for r in _optional('found_need_zones_adf').get('NZData') or []:
        if r['ReserveId'] == rid:
            return {z['NeedZoneId'] & U32 for z in r['NeedZoneData']}
    return set()


def rate(score, great, sp, limits):
    """Mitali ja osuus lajin asteikosta (0–100 %)."""
    span = sp['hi'] - sp['lo']
    pct = max(0, min(100, 100 * (score - sp['lo']) / span)) if span > 0 and score > 0 else 0
    if great:
        return 'great one', 100
    for medal, limit in limits.items():
        if span > 0 and score > 0 and score >= limit:
            return medal, pct
    return '', pct


def load(rid):
    """Kaikki yhden kartan tiedot selainta varten."""
    world = gamedata.reserve(rid)
    types = gamedata.species()
    doc = formats.read_save(_path('animal_population_%d' % rid))
    found = _found(rid)
    hour, player = _player(rid)
    zones, species = {}, []
    for pop in doc.get('Populations') or []:
        meta = world['species'].get(pop['NameHashId'] & U32)
        sp = types.get(meta['type_id']) if meta else None
        if not sp:
            continue
        limits = gamedata.medal_limits(sp)
        # Vanhassa kannassa pisteasteikko voi olla eri, joten mitaleita ei voi arvioida siitä.
        outdated = pop.get('Revision') != meta['revision']
        groups = []
        for g in pop['Groups']:
            animals = []
            for a in g['Animals']:
                flags = (a.get('FeatureModifiers') or {}).get('Flags', a.get('IsGreatOne', 0))
                medal, pct = ('', 0) if outdated else rate(a['Score'], bool(flags & 1), sp, limits)
                animals.append({'uros': a['Gender'] == 1, 'kg': round(a['Weight'], 2),
                                'pisteet': round(a['Score'], 1), 'mitali': medal, 'pct': round(pct, 1),
                                'atyp': bool(flags & 2)})
            animals.sort(key=lambda a: (-(a['mitali'] == 'great one'), -a['pct'], -a['kg']))
            path = [z & U32 for z in g['NeedZonePathGuids']]
            for z in path:
                if z in world['zones'] and z not in zones:
                    x, y, tiles, ox, oz = world['zones'][z]
                    zones[z] = {'x': x, 'z': y, 'ruudut': tiles, 'ox': ox, 'oz': oz, 'loydetty': z in found}
            groups.append({'elaimet': animals, 'paikat': path})
        key = sp['key'] or '?'
        species.append({
            'key': key, 'nimi': gamedata.display_name(key),
            'rytmi': [{'alku': s, 'tarve': gamedata.NEED.get(n, '?')} for s, n in meta['schedule']],
            'timanttiraja': limits['timantti'],
            'vanha': outdated,
            'vaihtuva': any(w in key for w in WATERFOWL),
            'laumat': groups,
        })
    species.sort(key=lambda s: s['nimi'])
    name, image, ox, oz, scale = RESERVES[rid]
    return {'id': rid, 'nimi': name, 'leima': stamp(rid), 'lajit': species, 'paikat': zones,
            'kello': hour, 'pelaaja': player,
            'tallennettu': os.path.getmtime(_path('animal_population_%d' % rid)),
            'kuva': {'ox': ox, 'oz': oz, 'skaala': scale} if image and paths.maps_dir() else None}


def available():
    out = []
    for rid, (name, *_rest) in RESERVES.items():
        try:
            out.append({'id': rid, 'nimi': name,
                        'tallennettu': os.path.getmtime(_path('animal_population_%d' % rid))})
        except FileNotFoundError:
            continue
    return sorted(out, key=lambda r: -r['tallennettu'])
