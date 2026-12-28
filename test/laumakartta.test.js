// Aja: npm test. Pelin tiedostoja vaativat testit ohitetaan, jos peliä ei ole.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { hash32, u32 } from '../src/formats.js';
import { medalLimits } from '../src/gamedata.js';
import { archiveDir, savesDir } from '../src/paths.js';
import * as saves from '../src/saves.js';
import { serve } from '../src/server.js';

const peli = (() => { try { return Boolean(archiveDir() && savesDir()); } catch { return false; } })();

describe('laskenta', () => {
  test('tiiviste vastaa pelin tiedostoja', () => {
    assert.equal(hash32('populations'), 498704821);
    assert.equal(hash32('animal_type_id'), 431526284);
  });

  test('64-bittisestä tunnuksesta jää alin puolisko', () => {
    assert.equal(u32(0xFFFFFFFF89ABCDEFn), 0x89ABCDEF);
    assert.equal(u32(0x89ABCDEF), 0x89ABCDEF);
  });

  test('mitalirajat', () => {
    const kuusipeura = { lo: 63.435, hi: 270.728 }, rajat = medalLimits(kuusipeura);
    assert.equal(rajat.timantti, 249.99);
    assert.equal(saves.rate(255, false, kuusipeura, rajat).mitali, 'timantti');
    assert.equal(saves.rate(226.5, false, kuusipeura, rajat).mitali, 'kulta');
    assert.deepEqual(saves.rate(0, false, kuusipeura, rajat), { mitali: '', pct: 0 });
    assert.deepEqual(saves.rate(100, true, kuusipeura, rajat), { mitali: 'great one', pct: 100 });
  });
});

describe('palvelin', () => {
  let palvelin;
  before(async () => { palvelin = await serve(8900); });
  after(() => palvelin.close());

  const koodi = (polku, { host = '127.0.0.1', method = 'GET' } = {}) => new Promise((ok, virhe) => {
    http.request({ host: '127.0.0.1', port: palvelin.address().port, path: polku, method, headers: { host }, agent: false },
      r => { r.resume(); ok(r.statusCode); }).on('error', virhe).end();
  });

  test('kuuntelee vain omaa konetta', () => assert.equal(palvelin.address().address, '127.0.0.1'));

  test('sallitut ja kielletyt pyynnöt', async () => {
    assert.equal(await koodi('/'), 200);
    assert.equal(await koodi('/', { host: 'paha.example' }), 403);
    assert.equal(await koodi('/', { host: 'localhost.paha.example' }), 403);
    assert.equal(await koodi('/../config.json'), 404);
    assert.equal(await koodi('/constructor'), 404);
    assert.equal(await koodi('/api/kartta/99'), 404);
    assert.equal(await koodi('/', { method: 'POST' }), 405);
  });

  test('varattu portti vaihtuu seuraavaan', async () => {
    const toinen = await serve(palvelin.address().port);
    assert.notEqual(toinen.address().port, palvelin.address().port);
    toinen.close();
  });
});

describe('pelin tiedostot', { skip: !peli && 'peliä tai tallennuksia ei löydy' }, () => {
  const tiivisteet = () => fs.readdirSync(savesDir(), { withFileTypes: true }).filter(f => f.isFile())
    .map(f => [f.name, createHash('sha256').update(fs.readFileSync(path.join(savesDir(), f.name))).digest('hex')]);

  test('kaikki kartat aukeavat eikä mikään muutu', () => {
    const ennen = tiivisteet(), kartat = saves.available();
    assert.ok(kartat.length);
    for (const { id, nimi } of kartat) {
      const d = saves.load(id);
      assert.ok(d.lajit.length, nimi);
      for (const laji of d.lajit) {
        const reitit = laji.laumat.flatMap(l => l.paikat), puuttuu = reitit.filter(z => !(z in d.paikat)).length;
        // Kaniinit elävät koloissa. Muilta voi puuttua paikkoja, jos päivitys on muuttanut karttaa tallennuksen jälkeen.
        assert.ok(puuttuu === reitit.length || puuttuu < 0.1 * reitit.length, `${nimi}: ${laji.key}`);
        for (const l of laji.laumat) assert.equal(l.paikat.length, laji.rytmi.length, `${nimi}: ${laji.key}`);
      }
    }
    assert.deepEqual(tiivisteet(), ennen);
  });
});
