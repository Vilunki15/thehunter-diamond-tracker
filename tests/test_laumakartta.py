"""Aja: python -m unittest discover tests. Pelin tiedostoja vaativat testit ohitetaan, jos peliä ei ole."""
import glob
import hashlib
import http.client
import os
import sys
import threading
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from laumakartta import formats, gamedata, paths, saves, server  # noqa: E402

try:
    PELI = bool(paths.archive_dir() and paths.saves_dir())
except FileNotFoundError:
    PELI = False


class Laskenta(unittest.TestCase):
    def test_tiiviste_vastaa_pelin_tiedostoja(self):
        self.assertEqual(formats.hash32('populations'), 498704821)
        self.assertEqual(formats.hash32('animal_type_id'), 431526284)

    def test_mitalirajat(self):
        laji = {'lo': 63.435, 'hi': 270.728}            # kuusipeura
        rajat = gamedata.medal_limits(laji)
        self.assertEqual(rajat['timantti'], 249.99)
        self.assertEqual(saves.rate(255.0, False, laji, rajat)[0], 'timantti')
        self.assertEqual(saves.rate(226.5, False, laji, rajat)[0], 'kulta')
        self.assertEqual(saves.rate(0, False, laji, rajat), ('', 0))
        self.assertEqual(saves.rate(100, True, laji, rajat), ('great one', 100))


class Palvelin(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = server.serve(8900)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def koodi(self, polku, host='127.0.0.1', metodi='GET'):
        c = http.client.HTTPConnection('127.0.0.1', self.httpd.server_port, timeout=10)
        c.request(metodi, polku, headers={'Host': host})
        r = c.getresponse()
        r.read()
        c.close()
        return r.status

    def test_kuuntelee_vain_omaa_konetta(self):
        self.assertEqual(self.httpd.server_address[0], '127.0.0.1')

    def test_sallitut_ja_kielletyt_pyynnot(self):
        self.assertEqual(self.koodi('/'), 200)
        self.assertEqual(self.koodi('/', host='paha.example'), 403)
        self.assertEqual(self.koodi('/../config.json'), 404)
        self.assertEqual(self.koodi('/api/kartta/99'), 404)
        self.assertEqual(self.koodi('/', metodi='POST'), 501)


@unittest.skipUnless(PELI, 'peliä tai tallennuksia ei löydy')
class PelinTiedostot(unittest.TestCase):
    def test_kaikki_kartat_aukeavat_eika_mikaan_muutu(self):
        def tiiviste(polku):
            with open(polku, 'rb') as f:
                return hashlib.sha256(f.read()).hexdigest()

        def tiivisteet():
            return {f: tiiviste(f) for f in glob.glob(os.path.join(paths.saves_dir(), '*')) if os.path.isfile(f)}
        ennen = tiivisteet()
        kartat = saves.available()
        self.assertTrue(kartat)
        for k in kartat:
            with self.subTest(k['nimi']):
                d = saves.load(k['id'])
                for laji in d['lajit']:
                    puuttuu = sum(z not in d['paikat'] for l in laji['laumat'] for z in l['paikat'])
                    kaikki = sum(len(l['paikat']) for l in laji['laumat'])
                    # Kaniinit elävät koloissa. Muilta voi puuttua paikkoja, jos päivitys on muuttanut karttaa tallennuksen jälkeen.
                    if puuttuu != kaikki:
                        self.assertLess(puuttuu, 0.1 * kaikki, laji['key'])
                    for l in laji['laumat']:
                        self.assertEqual(len(l['paikat']), len(laji['rytmi']), laji['key'])
        self.assertEqual(ennen, tiivisteet())


if __name__ == '__main__':
    unittest.main()
