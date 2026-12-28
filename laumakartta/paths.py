"""Etsii pelin, tallennukset ja karttakuvat koneelta. config.json ohittaa automaattisen haun."""
import glob
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAME = os.path.join('steamapps', 'common', 'theHunterCotW')


def _config():
    try:
        with open(os.path.join(ROOT, 'config.json'), encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def _steam_libraries():
    steam = []
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Valve\Steam') as k:
            steam.append(winreg.QueryValueEx(k, 'SteamPath')[0])
    except (ImportError, OSError):
        pass
    steam.append(r'C:\Program Files (x86)\Steam')
    for base in steam:
        yield base
        try:
            with open(os.path.join(base, 'steamapps', 'libraryfolders.vdf'), encoding='utf-8') as f:
                for path in re.findall(r'"path"\s+"([^"]+)"', f.read()):
                    yield path.replace('\\\\', '\\')
        except OSError:
            continue


def archive_dir():
    game = _config().get('game_dir')
    for d in [game] if game else [os.path.join(lib, GAME) for lib in _steam_libraries()]:
        a = os.path.join(d, 'archives_win64')
        if os.path.isdir(a):
            return a
    raise FileNotFoundError('Peliä ei löytynyt. Lisää config.json-tiedostoon "game_dir".')


def saves_dir():
    d = _config().get('saves_dir')
    if d:
        return d
    home = os.path.expanduser('~')
    found = []
    for docs in ('Documents', os.path.join('OneDrive', 'Documents'), os.path.join('OneDrive', 'Tiedostot')):
        for p in glob.glob(os.path.join(home, docs, 'Avalanche Studios', 'COTW', 'Saves', '*')):
            pops = glob.glob(os.path.join(p, 'animal_population_*'))
            if pops:
                found.append((max(os.path.getmtime(x) for x in pops), p))
    if not found:
        raise FileNotFoundError('Tallennuksia ei löytynyt. Lisää config.json-tiedostoon "saves_dir".')
    return max(found)[1]


def maps_dir():
    """Karttakuvat tulevat Animal Population Scannerin kansiosta. Ilman niitä tausta on tyhjä."""
    for d in (_config().get('maps_dir'),
              os.path.join(os.path.dirname(ROOT), 'AnimalPopulationScanner', 'data', 'Maps')):
        if d and os.path.isdir(d):
            return d
    return None
