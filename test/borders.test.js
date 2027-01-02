// The borders, the field guide and the search for the game.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { TEXTS } from '../public/texts.js';
import { border, corners, holes } from '../src/borders.js';
import { reserve } from '../src/gamedata.js';
import { mapBox } from '../src/mapimage.js';
import { archiveDir, epicGames, ROOT } from '../src/paths.js';
import { namedReserves, reserveName } from '../src/reserves.js';

const hasGame = (() => { try { return Boolean(archiveDir()); } catch { return false; } })();

function isInside({ x, z }, line) {
  let inside = false;
  line.forEach((a, i) => {
    const b = line.at(i - 1);
    if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  });
  return inside;
}

test('a region is turned and then moved', () => {
  const quarterTurn = [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1000, 50, 2000, 1];
  assert.deepEqual(corners([100, 7, 0, 0.5, 0, 7, 100, 0.5], quarterTurn), [{ x: 1000, z: 2100 }, { x: 900, z: 2000 }]);
});

const page = f => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');

test('the contents of the guide lead to its sections', () => {
  for (const code of Object.keys(TEXTS)) {
    const guide = page(`guide.${code}.html`), all = pattern => [...guide.matchAll(pattern)].map(m => m[1]);
    assert.deepEqual(all(/<a href="#([\w-]+)">/g), all(/<section id="([\w-]+)">/g), code);
  }
});

test('every language has the same texts and pages', () => {
  const kinds = (texts, path = '') => Object.entries(texts).flatMap(([key, t]) => (path === '' && ['server', 'species'].includes(key) ? []
    : t && typeof t === 'object' && !Array.isArray(t) ? kinds(t, `${path}${key}.`) : [`${path}${key} ${Array.isArray(t) ? t.length : typeof t} ${typeof t === 'function' ? t.length : ''}`])).sort();
  const tags = f => [...page(f).matchAll(/<(\/?\w+)( id="[\w-]+")?/g)].map(m => m[0]);
  for (const [code, texts] of Object.entries(TEXTS)) {
    assert.deepEqual(kinds(texts), kinds(TEXTS.en), code);
    for (const name of ['guide', 'help']) assert.deepEqual(tags(`${name}.${code}.html`), tags(`${name}.en.html`), `${name} ${code}`);
  }
  const used = [...page('index.html').matchAll(/data-t(?:-\w+)?="(\w+)"/g)].map(m => m[1]);
  assert.ok(used.length > 30 && used.every(key => TEXTS.en.page[key]), 'the page has no text without a translation');
  const code = page('app.js'), names = [...code.matchAll(/\bT\.(\w+)/g)].map(m => m[1]);
  assert.ok(names.length > 80 && names.every(key => key in TEXTS.en), names.find(key => !(key in TEXTS.en)));
});

test('the game of the Epic Games launcher is found', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'epic-')), dir = path.join(root, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  t.after(() => fs.rmSync(root, { recursive: true }));
  assert.deepEqual(epicGames(root), []);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.item'), JSON.stringify({ DisplayName: 'theHunter: Call of the Wild™', InstallLocation: 'D:\\Epic\\Hunter' }));
  fs.writeFileSync(path.join(dir, 'b.item'), JSON.stringify({ DisplayName: 'Generation Zero', InstallLocation: 'D:\\Epic\\Zero' }));
  fs.writeFileSync(path.join(dir, 'c.item'), '{ broken');
  assert.deepEqual(epicGames(root), ['D:\\Epic\\Hunter']);
});

describe('the borders in the game files', { skip: !hasGame && 'the game was not found' }, () => {
  test('the outposts and the places of the animals are inside', () => {
    for (const id of namedReserves()) {
      const { zones, outposts } = reserve(id), line = border(id), name = reserveName(id);
      assert.ok(line?.length > 10, name);
      assert.ok(outposts.every(o => isInside(o, line)), name);
      const outside = [...zones.values()].filter(z => !isInside(z, line)).length;
      assert.ok(outside < 0.005 * zones.size, `${name}: ${outside} of ${zones.size} outside`);   // a border that is not turned right leaves out up to half
    }
  });

  test('the whole border fits on the map', () => {
    for (const id of namedReserves()) {
      const box = mapBox(id);
      assert.ok(border(id).every(p => p.x > box.x0 && p.x < box.x1 && p.z > box.z0 && p.z < box.z1), reserveName(id));
      assert.ok(holes(id).every(p => isInside(p, border(id))), reserveName(id));
    }
  });

  test('an unknown reserve has no border', () => assert.equal(border(999), null));
});
