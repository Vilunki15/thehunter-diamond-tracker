// Run: npm test. The tests that need the game's files are skipped when the game is not installed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import zlib from 'node:zlib';
import { arrival, bearing, findRanges, legs, slotAt, SPOT_RADIUS, spotFinder } from '../public/places.js';
import { TEXTS } from '../public/texts.js';
import { compare, harvests, keepHarvests, markHarvests } from '../src/feed.js';
import { hash32, readSave, u32 } from '../src/formats.js';
import { readHistory, writeHistory } from '../src/history.js';
import { drawTile, mapBox, mapImage, png } from '../src/mapimage.js';
import { savedId } from '../src/outposts.js';
import { namedReserves, reserveName } from '../src/reserves.js';
import { level, medalLimits, pickFur, reserve, species } from '../src/gamedata.js';
import { archiveDir, historyDir, savesDir } from '../src/paths.js';
import * as saves from '../src/saves.js';
import { serve } from '../src/server.js';

const ownHistory = process.env.DIAMOND_TRACKER_HISTORY = fs.mkdtempSync(path.join(os.tmpdir(), 'diamond-tracker-'));   // the real one stays as it is
after(() => fs.rmSync(ownHistory, { recursive: true }));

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
    assert.equal(limits.diamond.toFixed(2), '249.99');
    assert.equal(saves.rate(255, false, fallowDeer, limits).medal, 'diamond');
    assert.equal(saves.rate(226.5, false, fallowDeer, limits).medal, 'gold');
    assert.deepEqual(saves.rate(0, false, fallowDeer, limits), { medal: '', pct: 0 });
    assert.deepEqual(saves.rate(100, true, fallowDeer, limits), { medal: 'great one', pct: 100 });
  });

  test('medal limits are counted with 32-bit numbers, as the game does', () => {
    const f = Math.fround, limit = (lo, hi) => Number(medalLimits({ lo: f(lo), hi: f(hi) }).diamond.toFixed(2));
    assert.equal(limit(0.8, 2.1), 1.97, 'eastern cottontail rabbit: 64-bit numbers give 1.96');
    assert.equal(limit(1.5, 5), 4.64, 'western capercaillie: 64-bit numbers give 4.65');
    assert.equal(limit(3, 4.8), 4.62, 'wild turkey');
  });

  test('the level is the one that the game gave to real animals', () => {
    // The game wrote its own value from 0 to 1 for each of these kills. It is in the comment.
    const goose = { lo: 3.2, hi: 9.2, light: 3.2, heavy: 9.2, difficulty: 0.5 }, wolf = { lo: 30, hi: 40, light: 30, heavy: 50, difficulty: 1 };
    const grizzly = { lo: 48.5, hi: 69, light: 165, heavy: 680, difficulty: 1 }, turkey = { lo: 3, hi: 4.8, light: 3.6, heavy: 11, difficulty: 0.25 };
    assert.equal(level(8.645437, 8.539018, goose), 5, '0.4494, just over the limit 0.445');
    assert.equal(level(223.47609, 50.884571, grizzly), 1, '0.1149, just under the limit 0.115');
    assert.equal(level(48.090839, 39.219063, wolf), 9, '0.9132');
    assert.equal(level(9.787288, 4.499707, turkey), 2, '0.2087');
    assert.equal(level(680, 69, grizzly), 9, 'only a Great One is 10');
    assert.equal(level(100, 0, { lo: 63, hi: 270, light: 40, heavy: 100, difficulty: 0.5 }), 3, 'a female without a score');
    assert.equal(level(100, 0, { ...grizzly, difficulty: undefined }), null);
  });

  test('the save turns the parts of an id around', () => assert.equal(savedId(0x0000765C2DA658C5n), 0x58C52DA6765C0000n));

  test('a map tile is unpacked and written as a picture', () => {
    const side = 512, tile = Buffer.alloc(side * side / 2), picture = Buffer.alloc(3 * side * side);
    tile.writeUInt16LE(0xF800, 0);            // the first block: red, blue and two colours between them
    tile.writeUInt16LE(0x001F, 2);
    tile.writeUInt32LE(0b11100100, 4);
    drawTile(tile, picture, side, 0, 0);
    assert.deepEqual([...picture.subarray(0, 15)], [255, 0, 0, 0, 0, 255, 170, 0, 85, 85, 0, 170, 0, 0, 0]);
    const file = png(picture, side, side), size = file.readUInt32BE(33), rows = zlib.inflateSync(file.subarray(41, 41 + size));
    assert.equal(file.toString('hex', file.length - 12), '0000000049454e44ae426082', 'the well-known end of a PNG file, with its checksum');
    assert.deepEqual([file.readUInt32BE(16), file.readUInt32BE(20), rows.length], [side, side, (3 * side + 1) * side]);
    assert.deepEqual([...rows.subarray(0, 7)], [0, 255, 0, 0, 0, 0, 255]);
  });

  test('the seed gives the fur, and only the rare ones are told', () => {
    const furs = [{ name: 'piebald', share: 0.005 }, { name: 'brown', share: 0.9945 }, { name: 'albino', share: 0.0005 }];
    const roll = seed => ((Math.imul(seed, 214013) + 2531011) >>> 16 & 0x7FFF) / 0x8000;
    const seedOf = isIn => { let seed = 0; while (!isIn(roll(seed))) seed++; return seed; };
    const low = seedOf(r => r < 0.005), middle = seedOf(r => r > 0.1 && r < 0.9), high = seedOf(r => r > 0.9996);
    assert.deepEqual([low, middle, high].map(s => pickFur(furs, s).name), ['piebald', 'brown', 'albino']);
    assert.deepEqual(saves.rareFur(furs, low), { fur: 'Piebald', odds: 200 });
    assert.deepEqual(saves.rareFur(furs, middle), {});
    assert.deepEqual(saves.rareFur(furs, high), { fur: 'Albino', odds: 2000 });
    assert.deepEqual(saves.rareFur(furs, undefined), {}, 'an old save may lack the seed');
    assert.deepEqual(saves.rareFur([], 1), {});
  });
});

describe('where to go', () => {
  // Two species whose schedules differ. The pond is shared, the meadows are far away.
  const zones = {
    pondA: { x: 0, z: 0 }, pondB: { x: 200, z: 0 }, meadow: { x: 2000, z: 0 }, hill: { x: 0, z: 3000 }, den: { x: 5000, z: 5000 },
  };
  const deer = { schedule: [{ start: 0, need: 'rest' }, { start: 6, need: 'drink' }, { start: 10, need: 'eat' }, { start: 20, need: 'rest' }] };
  const boar = { schedule: [{ start: 0, need: 'eat' }, { start: 8, need: 'drink' }, { start: 12, need: 'rest' }] };
  const entry = (species, route, value = 1) => ({ species, herd: { zones: route }, animals: [{ pct: 80 }], value });
  const entries = [
    entry(deer, ['hill', 'pondA', 'meadow', 'hill']),
    entry(boar, ['den', 'pondB', 'den'], 5),
    entry(deer, ['nowhere', 'nowhere', 'nowhere', 'nowhere'], 10),
  ];

  test('the slot of an hour', () => assert.deepEqual([0, 5.99, 6, 23.9].map(t => slotAt(deer.schedule, t)), [0, 0, 1, 3]));

  test('a herd arrives after its own delay and the walk', () => {
    const slots = [{ start: 0 }, { start: 4 }, { start: 20 }], a = { x: 0, z: 0 }, b = { x: 600, z: 800 };
    const round = times => times.map(t => Math.round(100 * t) / 100);
    assert.deepEqual(round(arrival(slots, 2, a, b)), [20.54, 21.04]);
    assert.deepEqual(round(arrival(slots, 0, a, b)), [0.54, 0.54]);      // no delay at midnight
    assert.equal(arrival(slots, 1, a, a), null);                         // it is there already
    assert.equal(arrival(slots, 1, undefined, b), null);
    assert.equal(arrival(slots, 0, a, { x: 0, z: 9000 }), null);         // too far for these hours
  });

  test('the live feed tells the new, lost and harvested animals', () => {
    const a = (kg, score) => ({ male: true, kg, score }), herd = (...animals) => ({ zones: [1, 2], animals });
    const boars = (...herds) => ({ key: 'wild_boar', name: 'Wild boar', herds }), ducks = (...herds) => ({ key: 'mallard', recreated: true, herds });
    const before = { at: 1000, list: [boars(herd(a(224.59, 151.2), a(50, 20), a(50, 20)), herd(a(90, 40))), ducks(herd(a(1, 5)))] };
    const after = { at: 2000, list: [boars(herd(a(50, 20), a(90, 40), a(60, 30))), ducks(herd(a(1, 6))), { key: 'red_deer', herds: [herd(a(200, 100))] }] };
    const events = compare(before, after), brief = list => list.map(e => [e.kind, e.animal.kg, e.at]);
    assert.deepEqual(brief(events), [['gone', 224.59, 2000], ['gone', 50, 2000], ['new', 60, 2000]], 'a move, waterfowl and a new species are no changes');
    const log = (...rows) => harvests({ HarvestHistory: rows.map(([Score, TrophyScore, Timestamp]) => ({ Score, TrophyScore, Timestamp })) });
    const marked = markHarvests(events, log([151.235, 0, 2100], [20, 4, 900]));
    assert.deepEqual([...brief(marked), marked[0].medal], [['harvested', 224.59, 2100], ['gone', 50, 2000], ['new', 60, 2000], 'diamond'], 'a harvest from before the earlier save is another animal');
    assert.deepEqual([compare(after, after), harvests({})], [[], []]);
  });

  test('the harvests that the live feed needs are kept, and a changed species is no news', () => {
    const h = at => ({ name: 1, score: 2.5, medal: '', at }), since = at => [{ since: at }];
    assert.deepEqual(keepHarvests([h(10), h(20)], [h(20), h(30)], since(15)), [h(20), h(30)]);
    assert.deepEqual(keepHarvests([h(10)], [h(20)], []), []);
    const save = (at, revision, kg) => ({ at, list: [{ key: 'moose', revision, herds: [{ zones: [], animals: [{ kg }] }] }] });
    assert.equal(compare(save(1, 1, 400), save(2, 1, 500)).length, 2);
    assert.equal(compare(save(1, 1, 400), save(2, 2, 500)).length, 0);
  });

  test('a harvest whose score a bad hit has lowered is found by its species', () => {
    const gone = score => ({ kind: 'gone', at: 2000, since: 1000, species: 'roe_deer', animal: { score } });
    const log = (SpeciesName, Score) => harvests({ HarvestHistory: [{ SpeciesName, Score, TrophyScore: 3, Timestamp: 1500 }] });
    const kinds = (events, l) => markHarvests(events, l).map(e => [e.kind, e.animal.score]).sort();
    assert.deepEqual(kinds([gone(60), gone(49.8)], log(2517363987, 49.15)), [['gone', 60], ['harvested', 49.8]], 'the closest one');
    assert.deepEqual(kinds([gone(49.8)], log(1670486158, 49.15)), [['gone', 49.8]], 'a wild boar is not a roe deer');
    assert.deepEqual(kinds([gone(49)], log(2517363987, 49.15)), [['gone', 49]], 'a hit never raises the score');
  });

  test('a route tells the length and the compass direction of each part', () => {
    const route = [{ x: 0, z: 0 }, { x: 0, z: -100 }, { x: 300, z: -500 }, { x: 300, z: 0 }, { x: 0, z: 0 }];
    assert.deepEqual(legs(route).map(leg => [leg.length, Math.round(leg.bearing)]), [[100, 0], [500, 37], [500, 180], [300, 270]]);
    assert.deepEqual([legs([]), legs([{ x: 1, z: 1 }])], [[], []]);
    assert.equal(bearing({ x: 5, z: 5 }, { x: 6, z: 5 }), 90);
  });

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

  test('a period has the best stays of its own hours', () => {
    const find = spotFinder(entries, zones), best = period => find({ period, limit: 1 }).map(s => [s.id, s.start, s.end]);
    assert.deepEqual(best([8, 12]), [['pondA', 8, 10]]);
    assert.deepEqual(best([12, 16]), [['den', 12, 8]]);
    assert.deepEqual(find({ period: [8, 12] })[0].places, [{ x: 0, z: 0 }, { x: 200, z: 0 }], 'where its herds are');
    assert.deepEqual(find({ period: [8, 12], skip: new Set([entries[1].herd]) }).map(s => s.id), ['meadow']);
  });

  test('a herd that is about to leave does not make a spot, unless all are leaving', () => {
    const find = spotFinder(entries.slice(0, 2), zones);
    assert.deepEqual(find({ hour: 7.9 }).map(s => s.id), ['pondA'], 'the boar leaves at 8');
    assert.deepEqual(find({ hour: 23.9 }).map(s => s.id), ['den', 'hill'], 'they stay in the same place over midnight');
    assert.deepEqual(spotFinder([entries[0]], zones)({ hour: 9.9 }).map(s => s.id), ['pondA']);
  });

  test('the areas of the whole day hold the places of the herds inside their outlines', () => {
    const box = { x0: -4096, z0: -4096, x1: 4096 }, at = (x, z) => ({ x, z }), day = [{ start: 0 }, { start: 8 }, { start: 16 }];
    const zones = { a: at(-3000, -3000), b: at(-2700, -2900), c: at(-2500, -3200), d: at(2000, 1000), e: at(2200, 1300), lost: at(99999, 0) };
    const herd = (route, value = 1) => ({ species: { schedule: day }, herd: { zones: route }, animals: [{ pct: 50 }], value });
    const { ranges, share } = findRanges([herd(['d', 'e', 'd']), herd(['a', 'b', 'c']), herd(['b', 'c', 'a'], 2), herd(['lost', 'none', 'lost'])], zones, box);
    assert.deepEqual(ranges.map(r => r.group.length), [2, 1], 'the best first, and the herds without a place are left out');
    assert.ok(share > 0.95 && share <= 1);
    const isIn = (rings, p) => rings.flatMap(ring => ring.map((a, i) => [a, ring[(i + 1) % ring.length]])).filter(([a, b]) => (a.z > p.z) !== (b.z > p.z) && p.x < a.x + (p.z - a.z) * (b.x - a.x) / (b.z - a.z)).length % 2 === 1;
    assert.deepEqual(['a', 'b', 'c', 'd', 'e'].map(k => ranges.findIndex(r => isIn(r.rings, zones[k]))), [0, 0, 0, 1, 1]);
    assert.ok(ranges.every(r => isIn(r.rings, r) && r.rings.every(ring => ring.every((p, i) => Math.hypot(p.x - ring.at(i - 1).x, p.z - ring.at(i - 1).z) < 2 * 64))), 'the lines go around without a gap');
    assert.ok(!isIn(ranges[0].rings, at(-2000, -2000)) && !isIn(ranges[1].rings, at(0, 0)));
    assert.deepEqual(findRanges([], zones, box), { ranges: [], share: 0 });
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
    for (const url of ['/', '/app.js', '/places.js', '/style.css', '/texts.js', '/help.en.html', '/help.fi.html', '/guide.en.html', '/guide.fi.html']) assert.equal(await status(url), 200, url);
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

  test('the live feed is the same when nothing has changed', () => {
    const { id } = saves.available()[0], { feed } = saves.load(id);
    assert.ok(feed.every((e, i) => ['new', 'gone', 'harvested'].includes(e.kind) && (!i || e.at <= feed[i - 1].at)));
    assert.deepEqual(saves.load(id).feed, feed);
  });

  test('the live feed is remembered after closing', async () => {
    const { id } = saves.available()[0];
    saves.load(id);
    const { last, log } = readHistory(id), [{ key, name, herds: [{ zones, animals }] }] = last.list;
    const old = { kind: 'new', at: last.at - 9e6, since: last.at - 9e6 - 60, species: key, name, route: zones, animal: { ...animals[0], kg: 0.02 } };
    animals.push({ ...animals[0], kg: 0.01 });   // an animal that was there when the tool was closed
    writeHistory(id, { last: { ...last, at: last.at - 1 }, events: [old], log });
    const { feed } = (await import('../src/saves.js?started-again')).load(id);
    assert.deepEqual(feed.map(e => [e.kind === 'new', e.animal.kg]), [[false, 0.01], [true, 0.02]]);
    assert.deepEqual(readHistory(id).events.map(e => e.animal.kg), [0.02, 0.01]);
    assert.deepEqual(fs.readdirSync(historyDir()).filter(f => !/^\d+\.json$/.test(f)), []);
    fs.writeFileSync(path.join(historyDir(), `${id}.json`), '{"last":');
    assert.deepEqual(readHistory(id), { last: null, events: [], log: [] }, 'a broken file is no obstacle');
  });

  test('every animal of the save is shown or named as replaced', () => {
    for (const { id, name } of saves.available()) {
      const doc = readSave(path.join(savesDir(), `animal_population_${id}`)), d = saves.load(id);
      const saved = doc.Populations.flatMap(p => p.Groups).reduce((n, g) => n + g.Animals.length, 0);
      const shown = d.species.flatMap(s => s.herds).reduce((n, h) => n + h.animals.length, 0);
      assert.equal(shown + d.replaced.reduce((n, r) => n + r.animals, 0), saved, name);
      assert.ok(d.replaced.every(r => r.name !== 'Unknown species'), name);
      assert.equal(new Set(doc.Populations.map(p => u32(p.NameHashId))).size, doc.Populations.length, name);
      assert.ok(d.added.length <= reserve(id).species.size, name);
    }
  });

  test('the map and the places use the same coordinates', () => {
    for (const id of namedReserves()) {
      const { area, zones, outposts } = reserve(id), box = mapBox(id), name = reserveName(id);
      assert.deepEqual([area.x1 - area.x0, area.z1 - area.z0], [8192, 8192], name);
      assert.ok(box.x0 < area.x0 && box.z0 < area.z0 && box.x1 >= area.x1 && box.z1 >= area.z1, name);
      const isIn = (b, p) => p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1;
      assert.ok(outposts.length >= 9 && outposts.every(o => isIn(box, o)), name);   // a few stand just outside the hunting area
      assert.ok([...zones.values()].every(z => isIn(area, z) && z.ox === area.x0 && z.oz === area.z0), name);
    }
  });

  test('the drinking places are on the shores of the map', () => {
    // Te Awaroa: every place must have both water and land within 60 metres, which fails if the map is out of place.
    const id = 10, box = mapBox(id), file = mapImage(id), side = file.readUInt32BE(16), rows = zlib.inflateSync(file.subarray(41, 41 + file.readUInt32BE(33)));
    const isWater = (x, z) => {
      const o = Math.floor((z - box.z0) / 4) * (3 * side + 1) + 1 + 3 * Math.floor((x - box.x0) / 4);
      return rows[o + 2] > rows[o] + 12;
    };
    const drinking = new Set(saves.load(id).species.flatMap(s => s.herds.flatMap(h => h.zones.filter((_, i) => s.schedule[i].need === 'drink'))));
    const share = shift => {
      const zones = [...drinking].map(z => reserve(id).zones.get(z)).filter(Boolean);
      const isShore = z => {
        const seen = z.tiles.flatMap(t => [0, 1, 2, 3].map(k => isWater(z.ox + (t % 256) * 32 + 8 + 16 * (k & 1) + shift, z.oz + Math.floor(t / 256) * 32 + 8 + 16 * (k >> 1))));
        return seen.includes(true) && seen.includes(false);
      };
      return zones.filter(isShore).length / zones.length;
    };
    assert.ok(share(0) > 0.8, `on the shore: ${share(0)}`);
    assert.ok(share(0) > share(200) + 0.2 && share(0) > share(-200) + 0.2, 'a map 200 metres off would show');
  });

  test('the outposts have names, and the visited ones are known', () => {
    for (const id of namedReserves().filter(i => i !== 22)) {   // most of Texas has no names yet
      const { outposts } = reserve(id), named = outposts.filter(o => o.name !== 'Outpost');
      assert.ok(named.length >= outposts.length - 1, reserveName(id));
    }
    const at = Object.fromEntries(reserve(0).outposts.map(o => [o.name, o]));
    assert.ok(at['Spreeberg Western Outpost'].x < at['Spreeberg Outpost'].x && at['Schonfeldt Eastern Outpost'].x > at['Schonfeldt Outpost'].x);
    const all = saves.available().flatMap(r => saves.load(r.id).outposts);
    assert.ok(all.some(o => o.visited) && all.every(o => [true, false, null].includes(o.visited)));
  });

  test('every animal has a level that its species can have', () => {
    const top = { 0.25: 3, 0.5: 5, 1: 9 };
    for (const { id, name } of saves.available()) {
      for (const s of saves.load(id).species) {
        assert.ok([3, 5, 9].includes(s.topLevel), `${name}: ${s.key}`);
        for (const a of s.herds.flatMap(h => h.animals)) assert.ok(a.medal === 'great one' ? a.level === 10 : a.level >= 1 && a.level <= s.topLevel, `${name}: ${s.key}`);
      }
    }
    const byKey = new Map([...species().values()].map(t => [t.key, t]));
    const animals = [...byKey.keys()].filter(key => !['homo_sapien', 'unknown'].includes(key)), { species: finnish } = TEXTS.fi;
    assert.deepEqual(animals.filter(key => !finnish[key]), [], 'every species has a Finnish name');
    assert.deepEqual(Object.keys(finnish).filter(key => !byKey.has(key)), [], 'and there are no names for unknown species');
    for (const [key, difficulty] of [['roe_deer', 0.25], ['moose', 0.5], ['black_bear', 1]]) {
      const t = byKey.get(key);
      assert.deepEqual([t.difficulty, level(t.heavy, t.hi, t)], [difficulty, top[difficulty]], key);
    }
  });

  test('the fur shares of each gender add up to one', () => {
    const lists = [...species().values()].flatMap(t => Object.values(t.furs)).filter(l => l.length);
    assert.ok(lists.length > 100);
    for (const list of lists) {
      assert.ok(Math.abs(list.reduce((s, f) => s + f.share, 0) - 1) < 1e-9);
      assert.ok(list.every(f => f.name), 'each fur has a name');
    }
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
