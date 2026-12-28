"""Pieni paikallinen palvelin. Kuuntelee vain tätä konetta ja vastaa vain GET-pyyntöihin."""
import json
import os
import re
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from . import paths, saves
from .reserves import RESERVES

WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'web')
STATIC = {'/': ('index.html', 'text/html'), '/app.js': ('app.js', 'text/javascript'),
          '/style.css': ('style.css', 'text/css')}


class Handler(BaseHTTPRequestHandler):
    server_version = 'laumakartta'

    def do_GET(self):
        host = (self.headers.get('Host') or '').rsplit(':', 1)[0]
        if host not in ('127.0.0.1', 'localhost'):
            return self.send_error(403)
        path = self.path.split('?')[0]
        try:
            if path in STATIC:
                name, mime = STATIC[path]
                return self._file(os.path.join(WEB, name), mime + '; charset=utf-8')
            if path == '/api/kartat':
                return self._json(saves.available())
            m = re.fullmatch(r'/(api/kartta|api/leima|kuva)/(\d{1,2})', path)
            if m and int(m[2]) in RESERVES:
                rid = int(m[2])
                if m[1] == 'api/leima':
                    return self._json(saves.stamp(rid))
                if m[1] == 'api/kartta':
                    return self._json(saves.load(rid))
                image, folder = RESERVES[rid][1], paths.maps_dir()
                if image and folder:
                    return self._file(os.path.join(folder, image), 'image/png')
            self.send_error(404)
        except FileNotFoundError as e:
            self._json({'virhe': str(e)}, 404)
        except ConnectionError:
            pass
        except Exception as e:  # näytetään käyttäjälle eikä kaadeta palvelinta
            traceback.print_exc()
            self._json({'virhe': '%s: %s' % (type(e).__name__, e)}, 500)

    def _file(self, path, mime):
        with open(path, 'rb') as f:
            self._send(f.read(), mime)

    def _json(self, data, code=200):
        self._send(json.dumps(data, ensure_ascii=False).encode(), 'application/json; charset=utf-8', code)

    def _send(self, body, mime, code=200):
        self.send_response(code)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-cache')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False   # Windowsissa uudelleenkäyttö päästäisi kaksi palvelinta samaan porttiin


def serve(port):
    for p in [*range(port, port + 10), 0]:
        try:
            return Server(('127.0.0.1', p), Handler)
        except OSError:
            continue
    raise OSError('Vapaata porttia ei löytynyt.')
