// Run: npm test. The tests that need the game's files are skipped when the game is not installed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { findAreas, slotAt, SPOT_RADIUS, spotFinder } from '../public/places.js';
import { hash32, u32 } from '../src/formats.js';
import { medalLimits } from '../src/gamedata.js';
import { archiveDir, savesDir } from '../src/paths.js';
import * as saves from '../src/saves.js';
import { serve } from '../src/server.js';

const hasGame = (() => { try { return Boolean(archiveDir() && savesDir()); } catch { return false; } })();

describe('calculations', () => {
  test('the hash matches the game files', () => {
    assert.equal(hash32('populations'), 498704821);
    assert.equal(hash32('animal_type_id'), 431526284);
  });

  test('a 64-bit id keeps its low half', () => {
    assert.equal(u32(0xFFFFFFFF89ABCDEFn), 0x89ABCDEF);
    assert.equal(u32(0x89ABCDEF), 0x89ABCDEF);
  });

  test('medal limits', () => {
    const fallowDeer = { lo: 63.435, hi: 270.728 }, limits = medalLimits(fallowDeer);
    assert.equal(limits.diamond, 249.99);
    assert.equal(saves.rate(255, false, fallowDeer, limits).medal, 'diamond');
    assert.equal(saves.rate(226.5, false, fallowDeer, limits).medal, 'gold');
    assert.deepEqual(saves.rate(0, false, fallowDeer, limits), { medal: '', pct: 0 });
    assert.deepEqual(saves.rate(100, true, fallowDeer, limits), { medal: 'great one', pct: 100 });
  });
});

describe('where to go', () => {
  // Two species whose schedules differ. The pond is shared, the meadows are far away.
  const zones = {
    pondA: { x: 0, z: 0 }, pondB: { x: 200, z: 0 }, meadow: { x: 2000, z: 0 }, hill: { x: 0, z: 3000 }, den: { x: 5000, z: 5000 },
  };
  const deer = { schedule: [{ start: 0, need: 'rest' }, { start: 6, need: 'drink' }, { start: 10, need: 'eat' }, { start: 20, need: 'rest' }] };
  const boar = { schedule: [{ start: 0, need: 'eat' }, { start: 8, need: 'drink' }, { start: 12, need: 'rest' }] };
  const entry = (species, route, value = 1) => ({ species, herd: { zones: route }, animals: [{ pct: 80 }], value, home: null });
  const entries = [
    entry(deer, ['hill', 'pondA', 'meadow', 'hill']),
    entry(boar, ['den', 'pondB', 'den'], 5),
    entry(deer, ['nowhere', 'nowhere', 'nowhere', 'nowhere'], 10),
  ];

  test('the slot of an hour', () => assert.deepEqual([0, 5.99, 6, 23.9].map(t => slotAt(deer.schedule, t)), [0, 0, 1, 3]));

  test('the best spot is where and when the herds meet', () => {
    const [spot, ...rest] = spotFinder(entries, zones)();
    assert.deepEqual([spot.start, spot.end, spot.value, spot.group.length, spot.needs], [8, 10, 6, 2, ['drink']]);
    assert.equal(rest.length, 0, 'each herd is in one spot only, and unknown places are left out');
    assert.deepEqual(spot.day.filter(d => d.value).map(d => [d.start, d.end, d.herds]), [[6, 8, 1], [8, 10, 2], [10, 12, 1]]);
  });

  test('a visit shorter than two hours is not worth a plan', () => {
    const early = entry({ schedule: [{ start: 0, need: 'rest' }, { start: 9, need: 'drink' }] }, ['den', 'pondB'], 5);
    const [spot] = spotFinder([entries[0], early], zones)();   // together at the pond for one hour only, 9-10
    assert.deepEqual([spot.value, spot.group.length], [5, 1]);
    assert.equal(spotFinder([entries[0], early], zones)({ hour: 9.5 })[0].value, 6);
  });

  test('at a given hour only the animals of that hour count', () => {
    const spots = spotFinder(entries, zones)({ hour: 6.5 });
    assert.deepEqual(spots.map(s => [s.id, s.start, s.end, s.value]), [['den', 12, 8, 5], ['pondA', 6, 10, 1]]);
    assert.deepEqual(spots[0].needs, ['rest', 'eat'], 'the needs cover the whole stay, the longest first');
  });

  test('a stay can run past midnight, and the nearer of equal spots wins', () => {
    const pair = [entry(deer, ['hill', 'pondA', 'meadow', 'hill']), entry(deer, ['meadow', 'pondA', 'hill', 'meadow'])];
    const find = spotFinder(pair, zones);
    const near = find({ hour: 22, from: { x: 1900, z: 0 } });
    assert.deepEqual(near.map(s => [s.id, s.start, s.end]), [['meadow', 20, 6], ['hill', 20, 6]]);
    assert.equal(find({ hour: 22, from: { x: 0, z: 2900 } })[0].id, 'hill');
  });

  test('areas gather the homes around the best herd', () => {
    const at = (x, value) => ({ ...entry(deer, [], value), home: { x, z: 0 } });
    const areas = findAreas([at(0, 1), at(700, 5), at(1400, 1), at(9000, 5), at(20000, 1)]);
    assert.deepEqual(areas.map(a => [a.x, a.value, a.group.length]), [[700, 7, 3], [9000, 5, 1]]);
  });
});

describe('server', () => {
  let server;
  before(async () => { server = await serve(8900); });
  after(() => server.close());

  const status = (url, { host = '127.0.0.1', method = 'GET' } = {}) => new Promise((ok, fail) => {
    http.request({ host: '127.0.0.1', port: server.address().port, path: url, method, headers: { host }, agent: false },
      r => { r.resume(); ok(r.statusCode); }).on('error', fail).end();
  });

  test('listens to this computer only', () => assert.equal(server.address().address, '127.0.0.1'));

  test('allowed and refused requests', async () => {
    for (const url of ['/', '/app.js', '/places.js', '/style.css']) assert.equal(await status(url), 200, url);
    assert.equal(await status('/', { host: 'evil.example' }), 403);
    assert.equal(await status('/', { host: 'localhost.evil.example' }), 403);
    assert.equal(await status('/../config.json'), 404);
    assert.equal(await status('/constructor'), 404);
    assert.equal(await status('/api/reserve/99'), 404);
    assert.equal(await status('/', { method: 'POST' }), 405);
  });

  test('a taken port moves to the next one', async () => {
    const second = await serve(server.address().port);
    assert.notEqual(second.address().port, server.address().port);
    second.close();
  });
});

describe('the game files', { skip: !hasGame && 'the game or its saves were not found' }, () => {
  const digests = () => fs.readdirSync(savesDir(), { withFileTypes: true }).filter(f => f.isFile())
    .map(f => [f.name, createHash('sha256').update(fs.readFileSync(path.join(savesDir(), f.name))).digest('hex')]);

  test('every reserve opens, and nothing changes', () => {
    const before = digests(), reserves = saves.available();
    assert.ok(reserves.length);
    for (const { id, name } of reserves) {
      const d = saves.load(id);
      assert.ok(d.species.length, name);
      for (const species of d.species) {
        const route = species.herds.flatMap(h => h.zones), missing = route.filter(z => !(z in d.zones)).length;
        // Rabbits live in burrows. Others may miss a zone if an update has changed the map after the save.
        assert.ok(missing === route.length || missing < 0.1 * route.length, `${name}: ${species.key}`);
        for (const h of species.herds) assert.equal(h.zones.length, species.schedule.length, `${name}: ${species.key}`);
      }
    }
    assert.deepEqual(digests(), before);
  });

  test('the herds of a spot really are there during its hours', () => {
    const d = saves.load(saves.available()[0].id);
    const entries = d.species.flatMap(species => species.herds.map(herd => ({ species, herd, animals: herd.animals, value: herd.animals.length })));
    const spots = spotFinder(entries, d.zones)();
    assert.ok(spots.length);
    for (const s of spots) {
      for (let t = s.start + 0.5; t < s.end + (s.end <= s.start ? 24 : 0); t++) {
        for (const { species, herd } of s.group) {
          const zone = d.zones[herd.zones[slotAt(species.schedule, t % 24)]];
          assert.ok(Math.hypot(zone.x - s.x, zone.z - s.z) <= SPOT_RADIUS, `${species.key} at ${t % 24}`);
        }
      }
    }
  });
});
