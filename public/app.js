/* Diamond Tracker: draws where the herds are, and finds the places worth visiting. */
import { AREA_RADIUS, arrival, bearing, extendAreas, findAreas, legs, SPOT_RADIUS, slotAt, spotFinder } from './places.js';

const $ = id => document.getElementById(id);
const css = getComputedStyle(document.documentElement), color = name => css.getPropertyValue(`--${name}`).trim();
const NEED = { eat: ['Feeding', color('eat')], drink: ['Drinking', color('drink')], rest: ['Resting', color('rest')] };
const QUALITIES = ['great', 'diamond', 'fur', 'good'];       // the best first
const COLOR = { ...Object.fromEntries([...QUALITIES, 'you', 'outpost', 'route'].map(q => [q, color(q)])), border: color('border-line') };
const POINTS = { great: 10, diamond: 5, fur: 5, good: 1 };
const FEW = 5, NEXT_BEST = 10;                              // fewer wanted animals than FEW: the next best can be shown too
const TILE = 32, GRID = 256;
const BASE = color('base'), EDGE = '#0b0e0f';
const TABS = ['spots', 'areas', 'animals', 'herds'];
const LEVELS = ['trivial', 'minor', 'very easy', 'easy', 'medium', 'hard', 'very hard', 'mythical', 'legendary', 'fabled'];   // the game's names for 1–10
const DIRECTIONS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

let data = null, image = null, tab = 'spots', wholeDay = true;
let selected = null, openArea = null, openSpot = null;      // openSpot is a key, see spotKey
let entries = [], next = [], spare = 0, showNext = false;   // spare = how many next best animals there are to show
let areas = [], spots = [], finders = {}, hits = [];
let routes = [], editing = null, pointer = null;            // a route is a list of points, editing is the number of the open one, pointer is where the mouse is
const view = { x: 0, z: 0, scale: 0.1 };                    // the centre in metres, and pixels per metre
const canvas = $('canvas'), g = canvas.getContext('2d');

// --- helpers --------------------------------------------------------------

function el(tag, attributes = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attributes)) {
    if (k === 'on') e.addEventListener('click', v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  e.append(...children.filter(c => c !== null && c !== undefined));
  return e;
}
const number = (n, d = 1) => n.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
const clockText = t => { const m = Math.min(1439, Math.round(t * 60)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const hour = () => Number($('hour').value);
const filter = () => $('filter').value;                     // diamond, fur or the lowest percentage
const quality = a => (a.medal === 'great one' ? 'great' : a.medal === 'diamond' ? 'diamond' : a.fur ? 'fur' : 'good');
const bestQuality = animals => QUALITIES.find(q => animals.some(a => quality(a) === q));
function passes(a, choice) {
  if (a.medal === 'great one' || choice === '0') return true;
  if (choice === 'fur') return Boolean(a.fur);
  return a.medal === 'diamond' || a.pct >= Number(choice);   // never true for the word 'diamond'
}
const isWanted = a => passes(a, filter());
const count = (n, one, many) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
const needName = need => NEED[need]?.[0] ?? 'Unknown need';
const needColor = need => NEED[need]?.[1] ?? '#ffffff';
const herdName = herd => (herd.animals.length === 1 ? 'Loner' : `Herd of ${herd.animals.length}`);

const range = (start, end) => (end - start === 24 ? 'all day' : `${Math.floor(start)}–${Math.floor(end)}`);
const slotRange = (species, i) => range(species.schedule[i].start, species.schedule[i + 1]?.start ?? 24);
const clock = t => { const m = 5 * Math.round(12 * t); return `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`; };
/** When the herd reaches the place of slot i. The birds that fly are left out, because the pace is a walking one. */
function arrivalText(species, herd, i) {
  const times = species.recreated ? null : arrival(species.schedule, i, zoneOf(herd, (i || species.schedule.length) - 1), zoneOf(herd, i));
  return times && `arrives about ${[...new Set(times.map(clock))].join('–')}`;
}
const slotNow = species => slotAt(species.schedule, hour());
const isDuring = ({ start, end }, t) => (start < end ? t >= start && t < end : t >= start || t < end);
const zoneOf = (herd, i) => data.zones[herd.zones[i]];
const zoneNow = (species, herd) => zoneOf(herd, slotNow(species));
const zonesOf = herd => herd.zones.map(z => data.zones[z]).filter(Boolean);

const direction = (dx, dz) => DIRECTIONS[Math.round(bearing({ x: 0, z: 0 }, { x: dx, z: dz }) / 45) % 8];
function distance(p) {
  if (!data.player || !p) return '';
  const dx = p.x - data.player[0], dz = p.z - data.player[1], m = Math.hypot(dx, dz);
  return `${m < 1000 ? `${Math.round(m / 10) * 10} m` : `${number(m / 1000)} km`} ${direction(dx, dz)}`;
}
function homeOf(herd) {
  const zones = zonesOf(herd), mean = k => zones.reduce((s, z) => s + z[k], 0) / zones.length;
  return zones.length ? { x: mean('x'), z: mean('z') } : null;
}
function region(p) {
  const b = data.area, dx = (p.x - (b.x0 + b.x1) / 2) / (b.x1 - b.x0), dz = (p.z - (b.z0 + b.z1) / 2) / (b.z1 - b.z0);
  if (Math.hypot(dx, dz) < 0.14) return 'Middle of the map';
  const name = direction(dx, dz);
  return name[0].toUpperCase() + name.slice(1);
}
function describe(a) {
  const medal = { 'great one': 'Great One', diamond: 'Diamond' }[a.medal] ?? (a.pct ? percent(a) : null);
  return [medal, furText(a), levelText(a), `${number(a.kg, 2)} kg`, a.score ? `score ${number(a.score)}` : null].filter(Boolean).join(' · ');
}
const percent = a => `${Math.floor(a.pct)}%`;                // rounded down: 89.6 is not yet a diamond
const furText = a => (a.fur ? `${a.fur} (1 in ${a.odds.toLocaleString('en-GB')})` : null);
const sexSign = a => (a.male ? '\u2642\uFE0E' : '\u2640\uFE0E');      // ♂ ♀, the last part keeps them from turning into emoji
const sexIcon = a => { const name = a.male ? 'male' : 'female'; return el('span', { class: `sex ${name}`, role: 'img', 'aria-label': name, title: name }); };
const signed = a => `${sexSign(a)} ${describe(a)}`;           // for the map's hints, which are plain text
const levelText = a => (a.level ? `level ${a.level}` : null);
const mark = a => el('span', { class: `mark ${quality(a) !== 'good' ? quality(a) : a.pct && isWanted(a) ? '' : 'plain'}` });
const needsText = needs => { const t = needs.map(n => needName(n).toLowerCase()).join(', '); return t[0].toUpperCase() + t.slice(1); };
const dot = need => el('span', { class: `dot ${need}` });

// --- the wanted herds and the places --------------------------------------

const chosenSpecies = () => data.species.find(s => s.key === $('species').value);
function compute() {
  const herds = (chosenSpecies() ? [chosenSpecies()] : data.species).flatMap(species => species.herds.map(herd => ({ species, herd })));
  const collect = isIn => herds.map(({ species, herd }) => ({ species, herd, animals: herd.animals.filter(isIn) })).filter(e => e.animals.length)
    .map(e => ({ ...e, home: homeOf(e.herd), value: e.animals.reduce((s, a) => s + POINTS[quality(a)], 0) }));
  const choose = choice => {
    const isIn = a => passes(a, choice), entries = collect(isIn);
    if (choice === 'fur' || animalCount(entries) >= FEW) return { entries, next: [] };
    const rest = herds.flatMap(({ herd }) => (herd.animals.some(isIn) ? [] : herd.animals)).filter(a => a.pct > 0);
    const best = new Set(rest.sort((a, b) => b.pct - a.pct).slice(0, NEXT_BEST));
    return { entries, next: collect(a => best.has(a)).map(e => ({ ...e, value: e.animals.length, next: true })) };
  };
  const chosen = choose(filter());
  entries = chosen.entries; spare = animalCount(chosen.next); next = showNext ? chosen.next : [];
  // Any animal: first the same places as with the 80% choice, so that crowds do not hide the best animals.
  const isAny = filter() === '0', good = isAny ? choose('80') : { entries, next };
  const all = herds.flatMap(({ herd }) => herd.animals);
  for (const o of $('filter').options) o.textContent = `${o.dataset.text} (${all.filter(a => passes(a, o.value)).length.toLocaleString('en-GB')})`;
  areas = isAny ? extendAreas(findAreas(good.entries), entries) : findAreas([...entries, ...next]);
  finders = { good: spotFinder(good.entries, data.zones), next: spotFinder(good.next, data.zones), all: isAny ? spotFinder(entries, data.zones) : null };
  computeSpots();
}
const animalCount = list => list.reduce((n, e) => n + e.animals.length, 0);
function computeSpots() {
  const options = { hour: wholeDay ? null : hour(), from: data.player && { x: data.player[0], z: data.player[1] } };
  const top = s => Math.max(...s.group.map(e => e.animals[0].pct));
  const { good, next, all } = finders;
  spots = [...good(options), ...next(options).map(s => ({ ...s, part: 'next' })).sort((a, b) => top(b) - top(a))];
  if (all) {
    const n = spots.length;
    spots = all.extend(spots, options).map((s, i) => ({ ...s, part: i < n ? 'best' : 'more' }));
  }
  if (!spots.some(s => spotKey(s) === openSpot)) openSpot = null;
}
const spotKey = s => `${s.id}:${s.start}:${s.part ?? ''}`;

function speciesList(group) {
  const names = new Map();
  for (const e of group) names.set(e.species.name, (names.get(e.species.name) ?? 0) + e.animals.length);
  const texts = [...names].sort((a, b) => b[1] - a[1]).map(([name, n]) => (n > 1 ? `${name} ×${n}` : name));
  return texts.length > 6 ? `${texts.slice(0, 5).join(', ')} and ${texts.length - 5} more species` : texts.join(', ');
}
const speciesLine = group => ($('species').value ? [] : [el('br'), el('small', {}, speciesList(group))]);
/** The animal that the summary describes, when it is about one animal. */
function described(group) {
  const all = group.flatMap(e => e.animals);
  return all.length === 1 || group.every(e => e.next) ? all.reduce((a, b) => (b.pct > a.pct ? b : a)) : null;
}
const summaryLine = group => { const one = described(group); return el('small', {}, one ? sexIcon(one) : null, summary(group)); };
const summaryHint = group => { const one = described(group); return (one ? `${sexSign(one)} ` : '') + summary(group); };
function summary(group) {
  const all = group.flatMap(e => e.animals), n = q => all.filter(a => quality(a) === q).length;
  const list = items => items.filter(([k]) => k).map(([k, one, many]) => count(k, one, many)).join(', ');
  const best = [[n('great'), 'Great One', 'Great Ones'], [n('diamond'), 'diamond', 'diamonds'], [n('fur'), 'rare fur', 'rare furs']];
  const herds = count(group.length, 'herd', 'herds');
  const one = described(group);
  if (one) return describe(one) + (all.length > 1 ? ` and ${count(all.length - 1, 'other', 'others')}` : '');
  if (filter() !== '0') return `${list([...best, [n('good'), 'good one', 'good ones']])} in ${herds}`;
  const top = all.reduce((a, b) => (b.pct > a.pct ? b : a)), medals = list(best);
  return [`${count(all.length, 'animal', 'animals')} in ${herds}`, medals, !n('diamond') && !n('great') && top.pct ? `best ${percent(top)}` : ''].filter(Boolean).join(', ');
}

// --- lists ----------------------------------------------------------------

const NOTHING = 'No such animals here. Try another choice or another species.';

/** How many animals of the choice there are, and the button that shows the next best ones after them. */
function nextPart(...items) {
  if (!spare) return [];
  const n = animalCount(entries), who = chosenSpecies()?.name, kind = filter() === 'diamond' ? count(n, 'diamond', 'diamonds') : `${count(n, 'animal', 'animals')} of ${filter()}% or better`;
  const text = `${who ? `${who}: ` : ''}${n ? 'only ' : ''}${n ? kind : kind.replace(/^0/, 'no')} here now.${showNext ? ' The next best:' : ''}`;
  return [el('p', { class: 'next' }, text.replace(/^[a-z]/, c => c.toUpperCase())),
    el('button', { class: 'more', type: 'button', 'aria-expanded': showNext, on: toggleNext }, showNext ? 'Hide the next best' : `Show the next best (${spare})`), ...items];
}

function animalRow({ species, herd }, a) {
  const zone = zoneNow(species, herd);
  return el('button', { class: `item animal ${selected?.herd === herd ? 'selected' : ''}`, on: () => select(species, herd) },
    el('span', { class: 'top' }, el('span', {}, mark(a), el('b', {}, species.name), sexIcon(a)), el('small', {}, distance(zone))),
    el('small', {}, describe(a) + (zone ? '' : ' · place not known')));
}

/** The 24-hour strip: when the wanted animals are at the spot. Colour = need, height = value. */
function dayStrip(day) {
  const top = Math.max(...day.map(d => d.value)), at = t => `${100 * t / 24}%`;
  const bars = day.filter(d => d.value).map(d => el('i', {
    class: d.need, title: `${range(d.start, d.end)} ${needName(d.need).toLowerCase()}, ${count(d.herds, 'herd', 'herds')}`,
    style: `left:${at(d.start)};width:${at(d.end - d.start)};height:${Math.max(25, 100 * d.value / top)}%`,
  }));
  return el('span', { class: 'day' },
    el('span', { class: 'bars' }, ...bars, el('i', { class: 'now', style: `left:${at(hour())}` })),
    el('span', { class: 'hours', 'aria-hidden': 'true' }, ...[0, 6, 12, 18, 24].map(t => el('span', {}, String(t)))));
}

function spotItems() {
  const choice = (text, day) => el('button', { type: 'button', 'aria-pressed': wholeDay === day, on: () => { wholeDay = day; computeSpots(); update(); } }, text);
  const items = [el('div', { class: 'choice' }, choice('Best of the whole day', true), choice(`At ${clockText(hour())}`, false))];
  const all = [...entries, ...next], lost = all.length && !all.some(e => e.home);
  if (lost || spots.length || !spare) items.push(el('p', {}, lost ? 'The game does not tell where these animals live.'
    : !spots.length ? NOTHING
      : `Each spot has its animals within ${SPOT_RADIUS} m. They start walking there when the hours begin, so allow them a moment.`));
  const heading = { best: 'The best animals:', more: 'The most other animals:' };
  spots.forEach((s, i) => {
    const key = spotKey(s), open = openSpot === key;
    if (s.part === 'next' && spots[i - 1]?.part !== 'next') items.push(...nextPart());
    if (heading[s.part] && s.part !== spots[i - 1]?.part) items.push(el('p', { class: 'next' }, heading[s.part]));
    items.push(el('div', { class: 'place' },
      el('button', { class: `item ${open ? 'selected' : ''}`, 'aria-expanded': open, on: () => toggleSpot(key) },
        el('span', { class: 'top' },
          el('b', {}, el('span', { class: 'number' }, String(i + 1)), range(s.start, s.end), ' ', ...s.needs.map(dot), needsText(s.needs)),
          el('small', {}, distance(s))),
        summaryLine(s.group), ...speciesLine(s.group),
        dayStrip(s.day)),
      ...(open ? s.group.flatMap(e => e.animals.map(a => animalRow(e, a))) : [])));
  });
  if (!spots.some(s => s.part === 'next')) items.push(...nextPart());
  return items;
}

function areaItems() {
  const items = areas.length || !spare ? [] : nextPart();
  if (areas.length || !spare) items.push(el('p', {}, areas.length
    ? `Best first. A Great One is worth 10 points, a diamond or a rare fur 5 and any other animal 1.${next.length ? ' The next best animals are included.' : ''}${filter() === '0' ? ' The areas of the best animals come first, and then the ones with the most animals.' : ''}`
    : NOTHING));
  areas.forEach((a, i) => {
    const open = openArea === i;
    items.push(el('div', { class: 'place' },
      el('button', { class: `item ${open ? 'selected' : ''}`, 'aria-expanded': open, on: () => toggleArea(i) },
        el('span', { class: 'top' }, el('b', {}, el('span', { class: 'number' }, String(i + 1)), region(a)), el('small', {}, distance(a))),
        summaryLine(a.group), ...speciesLine(a.group)),
      ...(open ? a.group.flatMap(e => e.animals.map(x => animalRow(e, x))) : [])));
  });
  if (areas.length) items.push(...nextPart());
  return items;
}

function animalItems() {
  const LIMIT = 300;
  const sorted = list => list.flatMap(e => e.animals.map(a => ({ e, a })))
    .sort((p, q) => (q.a.medal === 'great one') - (p.a.medal === 'great one') || q.a.pct - p.a.pct || q.a.kg - p.a.kg);
  const rows = sorted(entries), species = chosenSpecies(), toRow = r => animalRow(r.e, r.a);
  const scale = species ? `A diamond needs a score of ${number(species.diamondScore, 2)}.${species.topLevel ? ` The highest level is ${species.topLevel} (${LEVELS[species.topLevel - 1]}).` : ''}` : 'The percentage is the place on the species\' own medal scale.';
  const text = !rows.length && !spare ? NOTHING
    : `${count(rows.length, 'animal', 'animals')}${rows.length > LIMIT ? `, the best ${LIMIT} shown` : ''}. ${scale}`;
  return [el('p', {}, text), ...rows.slice(0, LIMIT).map(toRow), ...nextPart(...sorted(next).map(toRow))];
}

function herdItems() {
  const species = chosenSpecies();
  if (!species) return [el('p', {}, 'Choose a species above to see all of its herds.')];
  const loners = species.herds.filter(h => h.animals.length === 1).length;
  const herds = [...species.herds].sort((a, b) => b.animals[0].pct - a.animals[0].pct || b.animals.length - a.animals.length);
  return [el('p', {}, `${count(species.herds.length, 'herd', 'herds')}, of which ${count(loners, 'loner', 'loners')}. Best first.`),
    ...herds.map(herd => {
      const a = herd.animals[0], furs = herd.animals.filter(x => x.fur && x !== a).map(x => el('small', { class: 'line' }, mark(x), sexIcon(x), describe(x)));
      return el('button', { class: `item ${selected?.herd === herd ? 'selected' : ''}`, on: () => select(species, herd) },
        el('span', { class: 'top' }, el('span', {}, mark(a), el('b', {}, herdName(herd)), herd.animals.length === 1 ? sexIcon(a) : ''), el('small', {}, distance(zoneNow(species, herd)))),
        el('small', {}, ...(a.pct || a.medal ? ['Best: ', herd.animals.length > 1 ? sexIcon(a) : null, describe(a)] : [`Heaviest: ${number(Math.max(...herd.animals.map(x => x.kg)))} kg`])), ...furs);
    })];
}

const note = text => el('p', { class: 'note' }, text);
const notes = species => (species?.recreated ? [note('The game may create the waterfowl herds anew when the reserve loads.')] : []);

/** Species whose saved herds the game no longer uses. */
function updateNotes() {
  const { replaced, added } = data, notes = [];
  if (replaced.length) notes.push(note(`Not shown: ${replaced.map(r => `${r.name} (${r.animals.toLocaleString('en-GB')})`).join(', ')}. A game update changed them after this save, so the game replaces these animals when you next play here.`));
  if (added.length) notes.push(note(`New here after a game update: ${added.join(', ')}. Play here once to see the herds.`));
  return notes;
}

function drawList() {
  const list = $('list'), scroll = list.scrollTop;
  const items = { spots: spotItems, areas: areaItems, animals: animalItems, herds: herdItems }[tab]();
  list.replaceChildren(...(chosenSpecies() ? notes(chosenSpecies()) : updateNotes()), ...items);
  list.scrollTop = scroll;
}

function drawHerd() {
  const panel = $('herd');
  panel.hidden = !selected;
  if (!selected) return;
  const { species, herd } = selected, now = slotNow(species);
  const rows = species.schedule.map((slot, i) => {
    const zone = zoneOf(herd, i), others = [], arrives = arrivalText(species, herd, i);
    if (zone) for (const other of species.herds) {
      if (other === herd) continue;
      const slots = other.zones.flatMap((z, k) => (z === herd.zones[i] ? [k] : []));
      if (slots.length) others.push({ other, text: `${herdName(other).toLowerCase()}, ${slots.map(k => slotRange(species, k)).join(', ')}` });
    }
    return el('tr', { class: i === now ? 'now' : '' }, el('td', {}, slotRange(species, i)), el('td', {}, needName(slot.need)),
      el('td', {}, zone ? distance(zone) || 'on the map' : 'place not known', arrives ? el('div', { class: 'dim' }, arrives) : null,
        zone?.found ? el('div', { class: 'dim' }, 'you have found this') : null,
        ...others.map(o => el('div', { class: 'dim' }, 'also ', el('button', { class: 'link', type: 'button', on: () => select(species, o.other) }, o.text)))));
  });
  panel.replaceChildren(
    el('button', { class: 'close', type: 'button', 'aria-label': 'Close', on: () => select(null) }, '×'),
    el('h2', {}, species.name), el('div', { class: 'dim' }, herdName(herd)), ...notes(species),
    el('h3', {}, 'Places through the day'), el('table', {}, el('tbody', {}, ...rows)),
    el('h3', {}, 'Animals'), el('table', {}, el('tbody', {}, ...herd.animals.map(a => el('tr', {},
      el('td', {}, mark(a), sexIcon(a), a.level ? `level ${a.level} (${LEVELS[a.level - 1]})` : '', a.atypical ? el('div', { class: 'dim' }, 'non-typical') : null, a.fur ? el('div', { class: 'dim' }, furText(a)) : null), el('td', { class: 'right' }, `${number(a.kg, 2)} kg`),
      el('td', { class: 'right' }, a.score ? number(a.score) : ''), el('td', { class: 'right' }, a.medal === 'great one' ? 'GO' : a.pct ? percent(a) : ''))))));
}

const CHANGE = { harvested: 'Harvested', gone: 'Gone', new: 'New' };
const CHANGE_HELP = { gone: 'No longer in the save, and not in your hunting log', new: 'New in the save' };
const findHerd = (key, route) => { const species = data.species.find(s => s.key === key), herd = species?.herds.find(h => h.zones.join() === route.join()); return herd && { species, herd }; };
const changeKey = c => [c.species, c.animal.kg, c.animal.score, c.kind].join();
function timeText(seconds) {
  const t = new Date(seconds * 1000), isToday = t.toDateString() === new Date().toDateString();
  return t.toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', ...(isToday ? {} : { day: 'numeric', month: 'short' }) });
}
/** The live feed. The changes that were not in the `old` one flash for a moment. */
function drawFeed(old) {
  const known = old && new Set(old.map(changeKey)), feed = data.feed ?? [];
  $('feed-list').replaceChildren(...(feed.length ? [] : [el('p', {}, 'New, lost and harvested animals appear here when the game saves.')]), ...feed.map(c => {
    const at = findHerd(c.species, c.route), a = c.animal;
    return el(at ? 'button' : 'div', { class: `item ${known && !known.has(changeKey(c)) ? 'fresh' : ''}`, title: [CHANGE_HELP[c.kind], at && 'Click to see the herd'].filter(Boolean).join('. '), on: () => at && select(at.species, at.herd) },
      el('span', { class: 'top' }, el('span', {}, mark(a), el('b', {}, c.name), sexIcon(a)), el('small', {}, el('span', { class: c.kind }, CHANGE[c.kind] + (c.medal ? `: ${c.medal}` : '')), ` ${timeText(c.at)}`)),
      el('small', {}, describe(a)));
  }));
}

// --- selections -----------------------------------------------------------

function select(species, herd) {
  selected = species ? { species, herd } : null;
  if (selected && zonesOf(herd).length) fit(zonesOf(herd), 0.5, 0.35);
  update();
}
const fitCircle = (p, r, max) => fit([{ x: p.x - r, z: p.z - r }, { x: p.x + r, z: p.z + r }], 0.9, max);
function toggleArea(i) {
  openArea = openArea === i ? null : i;
  selected = null;
  if (openArea !== null) fitCircle(areas[i], AREA_RADIUS * 1.6, 0.35);
  update();
}
function toggleSpot(key) {
  openSpot = openSpot === key ? null : key;
  selected = null;
  const spot = spots.find(s => spotKey(s) === openSpot);
  if (spot) {
    if (!isDuring(spot, hour())) setHour(spot.start);     // the map shows the animals at the spot
    fitCircle(spot, SPOT_RADIUS * 2.5, 0.5);
  }
  update();
}
function setHour(t) {
  $('hour').value = t;
  $('hour-text').textContent = clockText(hour());
}
const useGameClock = () => setHour(data?.clock ?? 12);
function hourChanged() {
  if (!data) return;
  if (!wholeDay) computeSpots();
  update();
}
function update() { drawList(); drawHerd(); draw(); }

// --- map ------------------------------------------------------------------

const toScreen = p => [(p.x - view.x) * view.scale + canvas.clientWidth / 2, (p.z - view.z) * view.scale + canvas.clientHeight / 2];
const toWorld = (px, py) => ({ x: (px - canvas.clientWidth / 2) / view.scale + view.x, z: (py - canvas.clientHeight / 2) / view.scale + view.z });

/** Moves the view to the points. `below` is the height in pixels that something covers at the bottom. */
function fit(points, part = 1, max = 1, below = 0) {
  const xs = points.map(p => p.x), zs = points.map(p => p.z);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  view.scale = Math.min(max, part * Math.min(canvas.clientWidth / Math.max(x1 - x0, 1), (canvas.clientHeight - below) / Math.max(z1 - z0, 1)));
  view.x = (x0 + x1) / 2; view.z = (z0 + z1) / 2 + below / 2 / view.scale;
}
function fitMap() {
  const b = data.area;
  fit([{ x: b.x0, z: b.z0 }, { x: b.x1, z: b.z1 }, ...(data.border ?? [])], 0.98, 1, document.querySelector('.legend').offsetHeight + 12);
}

function fillZone(zone, fill, edge) {
  const s = TILE * view.scale, own = new Set(zone.tiles), lines = new Path2D();
  g.fillStyle = fill; g.strokeStyle = edge ?? fill; g.lineWidth = edge ? 2.5 : 1.2;
  g.beginPath();
  for (const t of zone.tiles) {
    const [x, y] = toScreen({ x: zone.ox + (t % GRID) * TILE, z: zone.oz + Math.floor(t / GRID) * TILE });
    g.rect(x, y, s + 0.5, s + 0.5);
    if (!own.has(t - GRID)) { lines.moveTo(x, y); lines.lineTo(x + s, y); }
    if (!own.has(t + GRID)) { lines.moveTo(x, y + s); lines.lineTo(x + s, y + s); }
    if (!own.has(t - 1)) { lines.moveTo(x, y); lines.lineTo(x, y + s); }
    if (!own.has(t + 1)) { lines.moveTo(x + s, y); lines.lineTo(x + s, y + s); }
  }
  g.fill(); g.stroke(lines);
}
function shape(x, y, kind, r, hollow = false) {
  g.beginPath();
  if (kind === 'diamond') { g.moveTo(x, y - r * 1.25); g.lineTo(x + r * 1.1, y); g.lineTo(x, y + r * 1.25); g.lineTo(x - r * 1.1, y); }
  else if (kind === 'fur') { g.moveTo(x, y - r * 1.4); g.lineTo(x + r * 1.35, y + r); g.lineTo(x - r * 1.35, y + r); }
  else if (kind === 'great') for (let i = 0; i < 10; i++) { const k = i % 2 ? r * 0.65 : r * 1.6, a = Math.PI * i / 5; g.lineTo(x + k * Math.sin(a), y - k * Math.cos(a)); }
  else if (kind === 'outpost') { g.moveTo(x, y - r * 1.3); g.lineTo(x + r * 1.2, y - r * 0.1); g.lineTo(x + r * 1.2, y + r); g.lineTo(x - r * 1.2, y + r); g.lineTo(x - r * 1.2, y - r * 0.1); }
  else g.arc(x, y, r, 0, 7);
  g.closePath(); g.lineWidth = hollow ? 4.5 : 2; g.strokeStyle = EDGE; g.stroke();
  g.fillStyle = hollow ? EDGE : COLOR[kind]; g.fill();
  if (hollow) { g.lineWidth = 1.7; g.strokeStyle = COLOR[kind]; g.stroke(); }
}
function drawLabels(labels) {
  const taken = [];
  g.font = '600 13px "Segoe UI", system-ui, sans-serif'; g.textBaseline = 'middle';
  for (const l of labels.sort((a, b) => a.y - b.y)) {
    const w = g.measureText(l.text).width + 12, x = l.x + (l.gap ?? 12);
    let y = l.y;
    while (taken.some(v => x < v.x + v.w && x + w > v.x && Math.abs(y - v.y) < 22)) y += 4;
    taken.push({ x, y, w });
    if (y - l.y > 6) { g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(x, y); g.strokeStyle = l.color; g.lineWidth = 1; g.stroke(); }
    g.fillStyle = '#0d1011e6'; g.fillRect(x, y - 10, w, 20);
    if (l.now) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(x, y - 10, w, 20); }
    g.fillStyle = l.color; g.fillText(l.text, x + 6, y + 1);
  }
}

/** The numbered circles of the open tab: spots or areas. */
function places() {
  if (tab === 'spots') return spots.map((s, i) => ({
    ...s, radius: SPOT_RADIUS, color: needColor(s.needs[0]), strength: 0.22, open: openSpot === spotKey(s), hit: { spot: spotKey(s) },
    label: wholeDay ? range(s.start, s.end) : null,
    text: `Spot ${i + 1}: ${needsText(s.needs)} ${range(s.start, s.end)}\n${summaryHint(s.group)}\n${speciesList(s.group)}`,
  }));
  const top = Math.max(...areas.map(a => a.value));
  return areas.map((a, i) => ({
    ...a, radius: AREA_RADIUS + 250, color: '#e8a33d', strength: 0.10 + 0.22 * a.value / top, open: openArea === i, hit: { area: i },
    text: `Area ${i + 1}: ${summaryHint(a.group)}\n${speciesList(a.group)}`,
  }));
}
function drawCircle(p) {
  const [x, y] = toScreen(p);
  g.beginPath(); g.arc(x, y, p.radius * view.scale, 0, 7);
  g.globalAlpha = p.strength; g.fillStyle = p.color; g.fill(); g.globalAlpha = 1;
  g.strokeStyle = p.open ? '#fff' : p.color; g.lineWidth = p.open ? 2.5 : 1.5; g.stroke();
}
function drawNumber(p, i) {
  const [x, y0] = toScreen(p), r = p.radius * view.scale;
  const y = hits.some(h => h.entry && Math.hypot(h.x - x, h.y - (y0 - r)) < 19) ? y0 + r : y0 - r;   // not over a herd's marker
  p.badge = { x, y };
  g.beginPath(); g.arc(x, y, 12, 0, 7); g.fillStyle = '#e8a33d'; g.fill();
  g.fillStyle = '#1b1405'; g.font = '700 13px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(i + 1, x, y + 1); g.textAlign = 'left';
  hits.push({ x, y, r: 13, text: p.text, at: p, ...p.hit });
}

function draw() {
  const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = BASE; g.fillRect(0, 0, w, h);
  hits = [];
  if (!data) return;
  if (image) {
    const b = data.image, [x, y] = toScreen({ x: b.x0, z: b.z0 });
    g.globalAlpha = 0.72; g.drawImage(image, x, y, (b.x1 - b.x0) * view.scale, (b.z1 - b.z0) * view.scale); g.globalAlpha = 1;
  }
  if ($('l-border').checked && data.border) drawBorder(w, h);
  if ($('l-found').checked) drawFound();
  const shown = $('l-places').checked && !selected ? places() : [];
  shown.forEach(drawCircle);
  const spot = shown.length && tab === 'spots' ? spots.find(s => spotKey(s) === openSpot) : null;
  if (spot) for (const e of spot.group) {
    const i = slotAt(e.species.schedule, spot.start), zone = zoneOf(e.herd, i);
    if (zone) fillZone(zone, needColor(e.species.schedule[i].need) + '88');
  }
  if ($('l-outposts').checked) drawOutposts();
  if (selected) drawRoute();
  if ($('l-markers').checked) for (const e of [...entries, ...next].sort((a, b) => a.value - b.value)) {
    const zone = zoneNow(e.species, e.herd), i = slotNow(e.species);
    if (!zone || selected?.herd === e.herd) continue;
    const [x, y] = toScreen(zone), best = e.animals.slice(0, 8).map(signed), more = e.animals.length - best.length;
    g.globalAlpha = selected ? 0.45 : 1; shape(x, y, bestQuality(e.animals), 5.5); g.globalAlpha = 1;
    hits.push({ x, y, r: 10, entry: e, at: zone, text: [`${e.species.name}, ${herdName(e.herd).toLowerCase()}`, ...best, ...(more ? [`and ${more} more`] : []), `${needName(e.species.schedule[i].need)} ${slotRange(e.species, i)}`].join('\n') });
  }
  shown.forEach(drawNumber);
  drawLabels(shown.filter(p => p.label).map(p => ({ ...p.badge, gap: 15, text: p.label, color: p.color })));
  if (data.player) {
    const [x, y] = toScreen({ x: data.player[0], z: data.player[1] });
    shape(x, y, 'you', 6); hits.push({ x, y, r: 9, text: 'You (the last saved position)', at: { x: data.player[0], z: data.player[1] }, name: 'You' });
  }
  drawRoutes();
}
/** The border line, with everything outside it darker. */
function drawBorder(w, h) {
  const line = new Path2D(), outside = new Path2D();
  for (const p of data.border) line.lineTo(...toScreen(p));
  line.closePath();
  outside.addPath(line); outside.rect(0, 0, w, h);
  g.fillStyle = '#0b0e0f99'; g.fill(outside, 'evenodd');
  g.lineJoin = 'round';
  g.strokeStyle = EDGE; g.lineWidth = 5; g.stroke(line);
  g.strokeStyle = COLOR.border; g.lineWidth = 2; g.stroke(line);
  for (const p of data.holes) {
    const [x, y] = toScreen(p), cross = new Path2D(`M${x - 5} ${y - 5}l10 10m0 -10l-10 10`);
    g.strokeStyle = EDGE; g.lineWidth = 6; g.stroke(cross);
    g.strokeStyle = COLOR.border; g.lineWidth = 2.5; g.stroke(cross);
    hits.push({ x, y, r: 10, text: p.text });
  }
}
function drawOutposts() {
  for (const o of data.outposts) {
    const [x, y] = toScreen(o), closed = o.visited === false;
    shape(x, y, 'outpost', 5, closed);
    hits.push({ x, y, r: 9, at: o, text: [o.name, closed ? 'You have not visited this yet' : '', distance(o)].filter(Boolean).join('\n') });
  }
}
function drawFound() {
  const seen = new Set();
  for (const species of data.species) {
    if ($('species').value && species.key !== $('species').value) continue;
    for (const herd of species.herds) herd.zones.forEach((z, i) => {
      const zone = data.zones[z], { need } = species.schedule[i];
      if (!zone?.found || seen.has(z)) return;
      seen.add(z);
      fillZone(zone, needColor(need) + '66');
      const [x, y] = toScreen(zone);
      hits.push({ x, y, r: 9, at: zone, text: `A zone you have found\n${species.name}, ${needName(need).toLowerCase()} ${slotRange(species, i)}` });
    });
  }
}
function drawRoute() {
  const { species, herd } = selected, now = slotNow(species), slotsOf = new Map(), route = zonesOf(herd);
  herd.zones.forEach((z, i) => { if (data.zones[z]) slotsOf.set(z, [...(slotsOf.get(z) ?? []), i]); });
  if (route.length > 1) {
    g.beginPath(); [...route, route[0]].forEach((p, i) => { const [x, y] = toScreen(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.setLineDash([5, 5]); g.strokeStyle = '#ffffff88'; g.lineWidth = 1.3; g.stroke(); g.setLineDash([]);
  }
  const labels = [];
  for (const [z, slots] of slotsOf) {
    const zone = data.zones[z], { need } = species.schedule[slots[0]], isNow = slots.includes(now), [x, y] = toScreen(zone);
    fillZone(zone, needColor(need) + (isNow ? 'dd' : '88'), isNow ? '#fff' : null);
    const text = `${needName(need)} ${slots.map(i => slotRange(species, i)).join(', ')}`;
    labels.push({ x, y, color: needColor(need), now: isNow, text });
    hits.push({ x, y, r: 9, at: zone, text: `${species.name}, ${text.toLowerCase()}` });
  }
  drawLabels(labels);
}

// --- measured routes ------------------------------------------------------

const letter = i => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));
const metres = m => (Math.round(m) < 1000 ? `${Math.round(m)} m` : `${number(m / 1000, 2)} km`);
const degrees = d => `${Math.round(d) % 360}°`;
const lengthOf = points => legs(points).reduce((sum, leg) => sum + leg.length, 0);
const near = (a, b, r) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= r;

/** The routes are kept in the browser, those of each reserve on their own. */
const routesKey = () => `routes-${data.id}`;
function loadRoutes() {
  editing = pointer = null;
  try { routes = JSON.parse(localStorage.getItem(routesKey())) ?? []; } catch { routes = []; }
  drawRouteList();
}
function routesChanged() {
  try { localStorage.setItem(routesKey(), JSON.stringify(routes.filter(r => r.length > 1))); } catch { /* then they last until the page is closed */ }
  drawRouteList(); draw();
}
function editRoute(i) {
  routes = routes.filter((r, k) => k === i || r.length > 1);
  editing = i; pointer = null; $('hint').hidden = true;
  if (routes[i]?.length > 1) fit(routes[i], 0.7, 0.5);
  routesChanged();
}
function deleteRoute(i) { routes.splice(i, 1); editing = pointer = null; routesChanged(); }
function removePoint(i) { if (routes[editing].length) { routes[editing].splice(i, 1); routesChanged(); } }

/** The point under the mouse: the exact place of an outpost, a herd, a spot or you, or else just the ground. */
function pointAt(x, y) {
  const hit = hits.findLast(h => h.at && Math.hypot(h.x - x, h.y - y) <= h.r), { x: wx, z: wz } = hit?.at ?? toWorld(x, y);
  return { x: Math.round(wx * 10) / 10, z: Math.round(wz * 10) / 10, ...(hit && { name: hit.name ?? hit.text.split('\n')[0] }) };
}
/** The part of the open route under the mouse: { point } or { line }, or nothing. */
function partAt(x, y) {
  if (editing === null) return null;
  const at = routes[editing].map(toScreen), point = at.findLastIndex(p => near(p, [x, y], 10));
  if (point >= 0) return { point };
  const line = at.slice(1).findIndex(([bx, by], i) => {
    const [ax, ay] = at[i], t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1);
    return t > 0 && t < 1 && near([ax + t * (bx - ax), ay + t * (by - ay)], [x, y], 6);
  });
  return line >= 0 ? { line } : null;
}
function clickRoute(x, y) {
  const route = routes[editing], part = partAt(x, y);
  if (part?.point === route.length - 1) return;             // also the second half of a double click
  const p = part?.point !== undefined ? { ...route[part.point] } : pointAt(x, y), last = route.at(-1);
  if (last && last.x === p.x && last.z === p.z) return;
  route.push(p);
  routesChanged();
}
function dragRoute(x, y) {
  const route = routes[editing];
  if (drag.line !== undefined) { drag.point = drag.line + 1; delete drag.line; route.splice(drag.point, 0, null); }
  route[drag.point] = pointAt(x, y);
  drawRouteList(); draw();
}
function routeHint(x, y) {
  const route = routes[editing], part = partAt(x, y);
  if (part?.point !== undefined) return [`${letter(part.point)}${route[part.point].name ? `: ${route[part.point].name}` : ''}`, 'Drag to move, right-click to remove'].join('\n');
  const p = pointAt(x, y);
  if (!route.length) return [p.name, 'Click to start here'].filter(Boolean).join('\n');
  const [leg] = legs([route.at(-1), p]);
  return [p.name, `${metres(leg.length)} · ${degrees(leg.bearing)}`, route.length > 1 ? `Total ${metres(lengthOf(route) + leg.length)}` : null].filter(Boolean).join('\n');
}

function drawRouteList() {
  const panel = $('routes'), open = routes[editing], button = (text, on, more) => el('button', { type: 'button', on, ...more }, text);
  panel.className = open || routes.length ? '' : 'closed';
  canvas.classList.toggle('measuring', Boolean(open));
  if (!open) {
    panel.replaceChildren(...routes.map((r, i) => el('div', { class: 'point' },
      button(`Route ${i + 1}`, () => editRoute(i), { class: 'grow', title: 'Show and change' }), el('span', { class: 'far' }, metres(lengthOf(r))),
      button('×', () => deleteRoute(i), { class: 'x', 'aria-label': `Delete route ${i + 1}`, title: 'Delete' }))),
    button(routes.length ? 'New route' : 'Measure a route', () => editRoute(routes.push([]) - 1)));
    return;
  }
  const parts = legs(open);
  panel.replaceChildren(
    el('div', { class: 'top' }, el('span', { class: 'grow' }, `Route ${editing + 1}`), el('span', { class: 'far' }, metres(lengthOf(open)))),
    el('p', {}, open.length < 2 ? 'Click the map to add points. Outposts, herds, spots and you snap into place.' : 'Drag a point or the line to change the route.'),
    ...open.map((p, i) => el('div', { class: 'point' }, el('b', {}, letter(i)), el('span', { class: 'grow dim' }, p.name ?? ''),
      el('span', { class: 'far' }, i ? `${metres(parts[i - 1].length)} · ${degrees(parts[i - 1].bearing)}` : 'start'),
      button('×', () => removePoint(i), { class: 'x', 'aria-label': `Remove point ${letter(i)}`, title: 'Remove' }))),
    el('div', { class: 'buttons' }, button('Done', () => editRoute(null)), ...(open.length ? [button('Remove last', () => removePoint(open.length - 1))] : []), button('Delete', () => deleteRoute(editing))));
}

function drawRoutes() {
  const labels = [];
  routes.forEach((route, n) => {
    const open = n === editing, at = route.map(toScreen), line = new Path2D(), parts = legs(route);
    at.forEach(p => line.lineTo(...p));
    g.lineJoin = 'round';
    g.strokeStyle = EDGE; g.lineWidth = 6; g.stroke(line);
    g.strokeStyle = COLOR.route; g.lineWidth = open ? 3 : 2; g.stroke(line);
    if (open && pointer && at.length && !drag) {
      g.beginPath(); g.moveTo(...at.at(-1)); g.lineTo(...toScreen(pointAt(...pointer)));
      g.setLineDash([6, 5]); g.lineWidth = 2; g.stroke(); g.setLineDash([]);
    }
    if (parts.length > 1) parts.forEach((leg, i) => {
      const [a, b] = [at[i], at[i + 1]];
      if (!near(a, b, 70)) labels.push({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, gap: 6, color: COLOR.route, text: metres(leg.length) });
    });
    if (parts.length) labels.push({ x: at.at(-1)[0], y: at.at(-1)[1], gap: 13, color: COLOR.route, now: true, text: `${routes.length > 1 ? `Route ${n + 1}: ` : ''}${metres(lengthOf(route))}` });
    at.forEach(([x, y], i) => {
      g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = COLOR.route; g.fill(); g.strokeStyle = EDGE; g.lineWidth = 2; g.stroke();
      g.fillStyle = EDGE; g.font = '700 11px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter(i), x, y + 0.5); g.textAlign = 'left';
    });
  });
  drawLabels(labels);
}

// --- loading --------------------------------------------------------------

async function get(url) {
  const res = await fetch(url), body = await res.json();
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}
function status(text, error = false) { $('status').textContent = text; $('status').className = error ? 'error' : ''; }

async function load(id, keep = false) {
  if (!keep) status('Reading the save…');
  try {
    const fresh = await get(`/api/reserve/${id}`);
    let freshImage = keep ? image : null;
    if (!keep) {
      freshImage = new Image(); freshImage.src = `/map/${id}`;
      await freshImage.decode().catch(() => { freshImage = null; });
    }
    if (Number($('reserve').value) !== id) return;        // another reserve was chosen meanwhile
    const old = keep && selected ? { key: selected.species.key, route: selected.herd.zones } : null, species = $('species').value, oldFeed = keep ? data.feed : null;
    data = fresh; image = freshImage; selected = null;
    if (!keep) { openArea = null; openSpot = null; showNext = false; }
    $('species').replaceChildren(el('option', { value: '' }, 'All species'), ...data.species.map(s => el('option', { value: s.key }, s.name)));
    if (data.species.some(s => s.key === species)) $('species').value = species;
    if (old) selected = findHerd(old.key, old.route) ?? null;
    const all = data.species.flatMap(s => s.herds.flatMap(h => h.animals)), n = test => all.filter(test).length;
    status(`${count(all.length, 'animal', 'animals')} · ${count(n(a => a.medal === 'diamond'), 'diamond', 'diamonds')} · ${count(n(a => a.fur), 'rare fur', 'rare furs')} · saved ${new Date(data.savedAt * 1000).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`);
    if (!keep) { useGameClock(); fitMap(); loadRoutes(); }
    compute();
    if (openArea !== null && openArea >= areas.length) openArea = null;
    update(); drawFeed(oldFeed);
  } catch (e) { status(`This reserve could not be read: ${e.message}`, true); }
}

// --- events ---------------------------------------------------------------

function toggleNext() {
  showNext = !showNext; openArea = null; openSpot = null;
  compute(); update();
}
function filterChanged() {
  openArea = null; openSpot = null; showNext = false;
  if (!data) return;
  compute();
  const isVisible = p => { const [x, y] = toScreen(p); return x > 0 && y > 0 && x < canvas.clientWidth && y < canvas.clientHeight; };
  if (places().length && !places().some(isVisible)) fitMap();
  update();
}
$('reserve').addEventListener('change', () => load(Number($('reserve').value)));
$('species').addEventListener('change', () => { selected = null; filterChanged(); });
$('filter').addEventListener('change', filterChanged);
$('hour').addEventListener('input', () => { setHour(hour()); hourChanged(); });
$('game-clock').addEventListener('click', () => { useGameClock(); hourChanged(); });
$('whole-map').addEventListener('click', () => { if (data) { selected = null; openArea = null; openSpot = null; fitMap(); update(); } });
for (const id of ['l-places', 'l-markers', 'l-outposts', 'l-border', 'l-found']) $(id).addEventListener('change', draw);
for (const name of TABS) $(`t-${name}`).addEventListener('click', () => {
  tab = name;
  for (const t of TABS) $(`t-${t}`).setAttribute('aria-selected', t === name);
  $('list').scrollTop = 0;
  if (data) { drawList(); draw(); }
});

const guide = $('guide');
$('open-guide').addEventListener('click', async () => {
  const page = guide.querySelector('.guide');
  guide.showModal();
  if (page.childElementCount) return;
  try {
    const res = await fetch('/guide.html');
    if (!res.ok) throw new Error();
    page.innerHTML = await res.text();
  } catch { page.textContent = 'The guide could not be opened. Close the black window and start Diamond Tracker again.'; }
});
guide.addEventListener('click', e => {
  const link = e.target.closest('nav a');
  if (link) { e.preventDefault(); guide.querySelector(link.hash).scrollIntoView(); }
  else if (e.target === guide || e.target.closest('.close')) guide.close();   // the dialog itself is hit only outside its content
});

let drag = null;
const hitAt = (x, y) => hits.findLast(h => Math.hypot(h.x - x, h.y - y) <= h.r);
canvas.addEventListener('pointerdown', e => {
  if (e.button === 2) return;                               // the right button removes a point of a route
  drag = { x: e.offsetX, y: e.offsetY, moved: false, ...partAt(e.offsetX, e.offsetY) }; canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  const hint = $('hint');
  if (drag) {
    const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    if (drag.point !== undefined || drag.line !== undefined) { hint.hidden = true; dragRoute(e.offsetX, e.offsetY); return; }
    canvas.classList.add('dragging');
    view.x -= dx / view.scale; view.z -= dy / view.scale; drag.x = e.offsetX; drag.y = e.offsetY;
    hint.hidden = true; draw(); return;
  }
  const hit = hitAt(e.offsetX, e.offsetY), measuring = editing !== null, text = measuring ? routeHint(e.offsetX, e.offsetY) : hit?.text;
  if (measuring) { pointer = [e.offsetX, e.offsetY]; draw(); }
  hint.hidden = !text; canvas.style.cursor = measuring ? (partAt(e.offsetX, e.offsetY) ? 'move' : '') : hit && (hit.entry || hit.spot || hit.area !== undefined) ? 'pointer' : '';
  if (text) {
    hint.textContent = text;
    hint.style.left = Math.min(e.offsetX + 14, canvas.clientWidth - hint.offsetWidth - 6) + 'px';
    hint.style.top = Math.min(e.offsetY + 14, canvas.clientHeight - hint.offsetHeight - 6) + 'px';
  }
});
canvas.addEventListener('pointerup', e => {
  if (!drag) return;
  const { moved, point } = drag; drag = null; canvas.classList.remove('dragging');
  if (moved) { if (point !== undefined) routesChanged(); return; }
  if (editing !== null) { clickRoute(e.offsetX, e.offsetY); return; }
  const hit = hitAt(e.offsetX, e.offsetY);
  if (hit?.entry) select(hit.entry.species, hit.entry.herd);
  else if (hit?.spot) toggleSpot(hit.spot);
  else if (hit?.area !== undefined) toggleArea(hit.area);
});
canvas.addEventListener('pointercancel', () => { drag = null; canvas.classList.remove('dragging'); });
canvas.addEventListener('pointerleave', () => { $('hint').hidden = true; if (pointer) { pointer = null; draw(); } });
canvas.addEventListener('dblclick', () => { if (routes[editing]?.length > 1) editRoute(null); });
canvas.addEventListener('contextmenu', e => {
  if (editing === null) return;
  e.preventDefault();
  const part = partAt(e.offsetX, e.offsetY);
  if (part?.point !== undefined) removePoint(part.point);
});
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const before = toWorld(e.offsetX, e.offsetY);
  view.scale = Math.max(0.03, Math.min(2, view.scale * Math.exp(-e.deltaY * 0.0015)));
  const after = toWorld(e.offsetX, e.offsetY);
  view.x += before.x - after.x; view.z += before.z - after.z;
  draw();
}, { passive: false });
document.addEventListener('keydown', e => {
  if (guide.open) return;
  if (e.key === 'Escape') { if (editing !== null) editRoute(null); else if (selected) select(null); }
  else if (e.key === 'Backspace' && editing !== null) removePoint(routes[editing].length - 1);
});
new ResizeObserver(draw).observe(canvas);
new ResizeObserver(() => document.documentElement.style.setProperty('--below', `${$('bottom').offsetHeight + 36}px`)).observe($('bottom'));   // the panels end above it

// The save changes during play: check every five seconds and read it again when needed.
setInterval(async () => {
  if (!data || document.hidden) return;
  try { const { id } = data; if (await get(`/api/stamp/${id}`) !== data.stamp && data.id === id) await load(id, true); }
  catch { status('The connection was lost. Start Diamond Tracker again.', true); }
}, 5000);

try {
  const reserves = await get('/api/reserves');
  if (!reserves.length) status('No saved reserves were found.', true);
  else {
    $('reserve').replaceChildren(...reserves.map(r => el('option', { value: r.id }, r.name)));
    const wanted = new URLSearchParams(location.search).get('reserve');
    if (reserves.some(r => String(r.id) === wanted)) $('reserve').value = wanted;
    await load(Number($('reserve').value));
  }
} catch (e) { status(e.message, true); }
