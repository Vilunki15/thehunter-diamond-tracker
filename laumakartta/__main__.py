"""Käynnistys: python -m laumakartta [--ei-selainta] [--portti 8765]"""
import argparse
import webbrowser

from .server import serve

ap = argparse.ArgumentParser(prog='laumakartta', description='Näyttää COTW-laumojen paikat kartalla.')
ap.add_argument('--portti', type=int, default=8765)
ap.add_argument('--ei-selainta', action='store_true', help='älä avaa selainta')
args = ap.parse_args()

httpd = serve(args.portti)
url = 'http://127.0.0.1:%d/' % httpd.server_port
print('Laumakartta on auki osoitteessa', url)
print('Sulje tämä ikkuna, kun lopetat.')
if not args.ei_selainta:
    webbrowser.open(url)
try:
    httpd.serve_forever()
except KeyboardInterrupt:
    pass
