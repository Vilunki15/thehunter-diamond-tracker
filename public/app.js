/* Diamond Tracker: draws where the herds are, and finds the places worth visiting. */
import { arrival, bearing, findRanges, legs, SPOT_RADIUS, slotAt, spotFinder } from './places.js';
import { TEXTS } from './texts.js';

const $ = id => document.getElementById(id);
const css = getComputedStyle(document.documentElement), color = name => css.getPropertyValue(`--${name}`).trim();
const NEED = { eat: color('eat'), drink: color('drink'), rest: color('rest') };
const QUALITIES = ['great', 'diamond', 'fur', 'good'];       // the best first
const COLOR = { ...Object.fromEntries([...QUALITIES, 'you', 'outpost', 'route'].map(q => [q, color(q)])), border: color('border-line'), area: color('accent') };
const POINTS = { great: 10, diamond: 5, fur: 5, good: 1 };
const MEDALS = ['great one', 'diamond', 'gold', 'silver'];   // the best first, as the server names them
const FEW = 5, NEXT_BEST = 10;                              // fewer wanted animals than FEW: the next best can be shown too
const CROWD = 150;                                          // more herds than this: the ordinary ones are small dots
const PERIODS = [0, 4, 8, 12, 16, 20].map(t => [t, t + 4]);  // the day plan has the best place of each
const TILE = 32, GRID = 256;
const BASE = color('base'), EDGE = '#0b0e0f';
const TABS = ['animals', 'spots', 'herds'];

let T = TEXTS.en;                                           // the texts of the chosen language
let data = null, image = null, tab = 'animals', chosen = new Set();   // chosen = the keys of the chosen species, none = all
let mode = 'now';                                           // what the map shows: now = the hotspots at the time of the clock, plan = the best place of each time, day = the areas of the whole day
let selected = null, openSpot = null;                       // openSpot is a key, see spotKey
let entries = [], next = [], spare = 0, showNext = false;   // spare = how many next best animals there are to show
let spots = [], share = 0, finders = {}, hits = [];         // spots are areas in the day mode, share = how much of the animals' time they have, in percent
let routes = [], editing = null, pointer = null;            // a route is a list of points, editing is the number of the open one, pointer is where the mouse is
const view = { x: 0, z: 0, scale: 0.1 };                    // the centre in metres, and pixels per metre
const canvas = $('canvas'), g = canvas.getContext('2d');
const layer = document.createElement('canvas'), l = layer.getContext('2d');   // the hotspots are put together here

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
/** Draws the map once for the next picture of the screen, however many times it is asked. */
let isDrawing = false;
function drawSoon() {
  if (!isDrawing) requestAnimationFrame(() => { isDrawing = false; draw(); });
  isDrawing = true;
}
/** What the browser remembers. Without permission for it, things last until the page is closed. */
const remember = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* see above */ } };
const recall = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };

const upper = text => text[0].toUpperCase() + text.slice(1);
const clockText = t => { const m = Math.min(1439, Math.round(t * 60)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const hour = () => Number($('hour').value);
const filter = () => $('filter').value;                     // diamond, fur, gold, silver or any
const quality = a => (a.medal === 'great one' ? 'great' : a.medal === 'diamond' ? 'diamond' : a.fur ? 'fur' : 'good');
const bestQuality = animals => QUALITIES.find(q => animals.some(a => quality(a) === q));
function passes(a, choice) {
  if (a.medal === 'great one' || choice === 'any') return true;
  if (choice === 'fur') return Boolean(a.fur);
  return MEDALS.includes(a.medal) && MEDALS.indexOf(a.medal) <= MEDALS.indexOf(choice);
}
const isWanted = a => passes(a, filter());
const needName = need => T.needs[need] ?? T.noNeed;
const needColor = need => NEED[need] ?? '#ffffff';
const herdName = herd => (herd.animals.length === 1 ? T.loner : T.herdOf(herd.animals.length));

const range = (start, end) => (end - start === 24 ? T.allDay : `${Math.floor(start)}–${Math.floor(end)}`);
const slotRange = (species, i) => range(species.schedule[i].start, species.schedule[i + 1]?.start ?? 24);
const clock = t => { const m = 5 * Math.round(12 * t); return `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, '0')}`; };
/** When the herd reaches the place of slot i. The birds that fly are left out, because the pace is a walking one. */
function arrivalText(species, herd, i) {
  const times = species.recreated ? null : arrival(species.schedule, i, zoneOf(herd, (i || species.schedule.length) - 1), zoneOf(herd, i));
  return times && T.arrives([...new Set(times.map(clock))].join('–'));
}
const slotNow = species => slotAt(species.schedule, hour());
const isDuring = ({ start, end }, t) => (start < end ? t >= start && t < end : t >= start || t < end);
const zoneOf = (herd, i) => data.zones[herd.zones[i]];
const zoneNow = (species, herd) => zoneOf(herd, slotNow(species));
const zonesOf = herd => herd.zones.map(z => data.zones[z]).filter(Boolean);

const direction = (dx, dz) => Math.round(bearing({ x: 0, z: 0 }, { x: dx, z: dz }) / 45) % 8;
function distance(p) {
  if (!data.player || !p) return '';
  const dx = p.x - data.player[0], dz = p.z - data.player[1], m = Math.hypot(dx, dz);
  return `${m < 1000 ? `${Math.round(m / 10) * 10} m` : `${T.num(m / 1000)} km`} ${T.directions[direction(dx, dz)]}`;
}
function region(p) {
  const b = data.area, dx = (p.x - (b.x0 + b.x1) / 2) / (b.x1 - b.x0), dz = (p.z - (b.z0 + b.z1) / 2) / (b.z1 - b.z0);
  return Math.hypot(dx, dz) < 0.14 ? T.middle : T.regions[direction(dx, dz)];
}
function describe(a) {
  return [medalText(a), furText(a), levelText(a), `${T.num(a.kg, 2)} kg`, a.score ? T.score(T.num(a.score)) : null].filter(Boolean).join(' · ');
}
const percent = a => T.percent(Math.floor(a.pct));           // rounded down: 89.6 is not yet a diamond
/** The medal and the place on the scale: Gold 71%. Below silver the server gives no medal. */
function medalText(a) {
  if (a.medal === 'great one' || a.medal === 'diamond') return T.medals[a.medal];
  return a.pct ? `${T.medals[a.medal || 'bronze']} ${percent(a)}` : null;
}
const furText = a => (a.fur ? T.odds(a.fur, T.int(a.odds)) : null);
const sexSign = a => (a.male ? '\u2642\uFE0E' : '\u2640\uFE0E');      // ♂ ♀, the last part keeps them from turning into emoji
const sexIcon = a => { const kind = a.male ? 'male' : 'female'; return el('span', { class: `sex ${kind}`, role: 'img', 'aria-label': T[kind], title: T[kind] }); };
const signed = a => `${sexSign(a)} ${describe(a)}`;           // for the map's hints, which are plain text
const levelText = a => (a.level ? T.level(a.level) : null);
const levelName = n => `${T.level(n)} (${T.levels[n - 1]})`;
const mark = a => el('span', { class: `mark ${quality(a) !== 'good' ? quality(a) : a.pct && isWanted(a) ? '' : 'plain'}` });
const needsText = needs => upper(needs.map(n => needName(n).toLowerCase()).join(', '));
const dot = need => el('span', { class: `dot ${need}` });

// --- the wanted herds and the places --------------------------------------

/** The chosen species of this reserve. None means all of them. */
const picked = () => data.species.filter(s => chosen.has(s.key));
/** The species, if exactly one is chosen. */
const onlyOne = () => { const list = picked(); return list.length === 1 ? list[0] : null; };
const shownSpecies = () => { const list = picked(); return list.length ? list : data.species; };
const isCrowd = () => filter() === 'any';

function compute() {
  const herds = shownSpecies().flatMap(species => species.herds.map(herd => ({ species, herd })));
  const collect = isIn => herds.map(({ species, herd }) => ({ species, herd, animals: herd.animals.filter(isIn) })).filter(e => e.animals.length)
    .map(e => ({ ...e, value: e.animals.reduce((s, a) => s + POINTS[quality(a)], 0) }));
  const choose = choice => {
    const isIn = a => passes(a, choice), entries = collect(isIn);
    if (choice === 'fur' || animalCount(entries) >= FEW) return { entries, next: [] };
    const rest = herds.flatMap(({ herd }) => (herd.animals.some(isIn) ? [] : herd.animals)).filter(a => a.pct > 0);
    const best = new Set(rest.sort((a, b) => b.pct - a.pct).slice(0, NEXT_BEST));
    return { entries, next: collect(a => best.has(a)).map(e => ({ ...e, value: e.animals.length, next: true })) };
  };
  const result = choose(filter());
  entries = result.entries; spare = animalCount(result.next); next = showNext ? result.next : [];
  const all = herds.flatMap(({ herd }) => herd.animals);
  for (const o of $('filter').options) o.textContent = `${T.filters[o.value]} (${T.int(all.filter(a => passes(a, o.value)).length)})`;
  const counted = withoutFlocks(entries), list = isCrowd() ? counted.map(e => ({ ...e, value: Math.sqrt(e.animals.length) })) : counted;   // ten herds of one are better than one herd of ten
  finders = { main: spotFinder(list, data.zones), next: spotFinder(next, data.zones), ranges: () => findRanges([...list, ...next], data.zones, data.area) };
  computeSpots();
}
/** With all species, ordinary waterfowl would take every hotspot, and the game may create them anew anyway. */
function withoutFlocks(list) {
  if (picked().length) return list;
  return list.map(e => (e.species.recreated ? { ...e, animals: e.animals.filter(a => quality(a) !== 'good') } : e)).filter(e => e.animals.length);
}
const animalCount = list => list.reduce((n, e) => n + e.animals.length, 0);

function computeSpots() {
  const from = data.player && { x: data.player[0], z: data.player[1] }, { main } = finders;
  const top = s => Math.max(...s.group.map(e => e.animals[0].pct)), asNext = list => list.map(s => ({ ...s, part: 'next' })).sort((a, b) => top(b) - top(a));
  if (mode === 'day') {
    const found = finders.ranges();
    share = Math.round(100 * found.share);
    spots = found.ranges.map(r => ({ ...r, id: 'area', start: cellKey(r) }));
  } else if (mode === 'now') spots = [...main({ hour: hour(), from, limit: isCrowd() ? 8 : 12 }), ...asNext(finders.next({ hour: hour(), from }))];
  else {
    // The best place of each period, the best period first. Each herd is in one place only, so that the places differ.
    const skip = new Set(), day = [], take = list => { for (const s of list) { day.push(s); for (const e of s.group) skip.add(e.herd); } };
    for (let periods = PERIODS; periods.length;) {
      const offers = periods.map(period => ({ period, spot: main({ period, from, skip, limit: 1 })[0] })).filter(o => o.spot).sort((a, b) => b.spot.value - a.spot.value);
      if (offers.length) take([offers[0].spot]);
      periods = offers.slice(1).map(o => o.period);
    }
    if (filter() === 'diamond' || filter() === 'fur') take(main({ from, skip }));   // every rare animal has a place of its own
    spots = [...day.sort((a, b) => a.start - b.start), ...asNext(finders.next({ from }))];
  }
  if (!spots.some(s => spotKey(s) === openSpot)) openSpot = null;
}
const cellKey = p => `${p.x},${p.z}`;
const spotKey = s => `${s.id}:${s.start}:${s.part ?? ''}`;

/** The name of a species, and after it the name in the language of the page: Gemsbok (keihäsantilooppi). */
const nameOf = ({ key, name }) => name + localName(key);
const localName = key => (T.species[key] ? ` (${T.species[key]})` : '');
const nameTag = ({ key, name }, rest = '') => [el('b', {}, name), localName(key) ? el('span', { class: 'dim' }, localName(key)) : null, rest ? el('b', {}, rest) : null];
function speciesList(group) {
  const numbers = new Map();
  for (const e of group) numbers.set(e.species, (numbers.get(e.species) ?? 0) + e.animals.length);
  const texts = [...numbers].sort((a, b) => b[1] - a[1]).map(([s, n]) => [nameOf(s), n]).map(([name, n]) => (n > 1 ? `${name} ×${n}` : name));
  return texts.length > 6 ? T.moreSpecies(texts.slice(0, 5).join(', '), texts.length - 5) : texts.join(', ');
}
const speciesLine = group => (onlyOne() ? [] : [el('br'), el('small', {}, speciesList(group))]);
/** The animal that the summary describes, when it is about one animal. */
function described(group) {
  const all = group.flatMap(e => e.animals);
  return all.length === 1 || group.every(e => e.next) ? all.reduce((a, b) => (b.pct > a.pct ? b : a)) : null;
}
const summaryLine = group => { const one = described(group); return el('small', {}, one ? sexIcon(one) : null, summary(group)); };
const summaryHint = group => { const one = described(group); return (one ? `${sexSign(one)} ` : '') + summary(group); };
function summary(group) {
  const all = group.flatMap(e => e.animals), n = q => all.filter(a => quality(a) === q).length, one = described(group);
  if (one) return describe(one) + (all.length > 1 ? T.andMore(T.others(all.length - 1)) : '');
  const list = items => items.filter(([k]) => k).map(([k, text]) => text(k)).join(', ');
  const best = [[n('great'), T.greats], [n('diamond'), T.diamonds], [n('fur'), T.furs]], herds = T.herdCount(group.length);
  if (!isCrowd()) return T.inHerds(list([...best, [n('good'), T.good[filter()] ?? T.animals]]), herds);
  const top = all.reduce((a, b) => (b.pct > a.pct ? b : a));
  return [T.inHerds(T.animals(all.length), herds), list(best), !n('diamond') && !n('great') && top.pct ? T.best(medalText(top)) : ''].filter(Boolean).join(', ');
}

// --- the species list -----------------------------------------------------

function showPicked() {
  const list = picked();
  $('species').textContent = !list.length ? T.page.allSpecies : onlyOne() ? nameOf(onlyOne()) : T.speciesCount(list.length);
  $('species').title = list.map(nameOf).join(', ');
  $('species-all').setAttribute('aria-pressed', !list.length);
}
function drawSpecies() {
  const wanted = s => s.herds.reduce((n, h) => n + h.animals.filter(isWanted).length, 0);
  showPicked();
  $('species-list').replaceChildren(...data.species.map(s => {
    const box = el('input', { type: 'checkbox' }), n = wanted(s);
    box.checked = chosen.has(s.key);
    box.addEventListener('change', () => { if (box.checked) chosen.add(s.key); else chosen.delete(s.key); speciesChanged(); });
    return el('label', { class: n ? '' : 'none' }, box, el('span', {}, s.name, el('small', {}, localName(s.key))), el('small', {}, T.int(n)));
  }));
}
function speciesChanged() {
  remember(`species-${data.id}`, [...chosen]);
  showPicked();
  selected = null;
  filterChanged();
}
function openSpecies(open) {
  $('species-panel').hidden = !open;
  $('species').setAttribute('aria-expanded', open);
}

// --- lists ----------------------------------------------------------------

/** How many animals of the choice there are, and the button that shows the next best ones after them. */
function nextPart(...items) {
  if (!spare) return [];
  const text = T.onlyHere(onlyOne() && nameOf(onlyOne()), T.only[filter()](animalCount(entries)));
  return [el('p', { class: 'next' }, upper(text) + (showNext ? ` ${T.nextBest}` : '')),
    el('button', { class: 'more', type: 'button', 'aria-expanded': showNext, on: toggleNext }, showNext ? T.hideNext : T.showNext(spare)), ...items];
}

function animalRow({ species, herd }, a) {
  const zone = zoneNow(species, herd);
  return el('button', { class: `item animal ${selected?.herd === herd ? 'selected' : ''}`, on: () => select(species, herd) },
    el('span', { class: 'top' }, el('span', {}, mark(a), ...nameTag(species), sexIcon(a)), el('small', {}, distance(zone))),
    el('small', {}, describe(a) + (zone ? '' : ` · ${T.placeUnknown}`)));
}

/** The 24-hour strip: when the wanted animals are at the spot. Colour = need, height = value. */
function dayStrip(day) {
  const top = Math.max(...day.map(d => d.value)), at = t => `${100 * t / 24}%`;
  const bars = day.filter(d => d.value).map(d => el('i', {
    class: d.need, title: T.stripPart(range(d.start, d.end), needName(d.need).toLowerCase(), T.herdCount(d.herds)),
    style: `left:${at(d.start)};width:${at(d.end - d.start)};height:${Math.max(25, 100 * d.value / top)}%`,
  }));
  return el('span', { class: 'day' },
    el('span', { class: 'bars' }, ...bars, el('i', { class: 'now', style: `left:${at(hour())}` })),
    el('span', { class: 'hours', 'aria-hidden': 'true' }, ...[0, 6, 12, 18, 24].map(t => el('span', {}, String(t)))));
}

function spotItems() {
  const all = [...entries, ...next], lost = all.length && !all.some(e => zonesOf(e.herd).length), items = [];
  const help = { now: () => T.spotsNow(clockText(hour()), isCrowd()), plan: () => T.spotsPlan, day: () => T.rangesHelp(share) };
  if (lost || spots.length || !spare) items.push(el('p', {}, lost ? T.noPlaces : !spots.length ? T.nothing : help[mode]()));
  if (mode === 'day' && spots.length && withoutFlocks(all).length <= CROWD) items.push(el('p', {}, T.dayDots));
  if (withoutFlocks(entries).length < entries.length) items.push(el('p', {}, T.waterfowlOut));
  spots.forEach((s, i) => {
    const key = spotKey(s), open = openSpot === key;
    if (s.part === 'next' && spots[i - 1]?.part !== 'next') items.push(...nextPart());
    const title = mode === 'day' ? [region(s)] : [range(s.start, s.end), ' ', ...s.needs.slice(0, 2).map(dot), needsText(s.needs.slice(0, 2))];
    items.push(el('div', { class: 'place' },
      el('button', { class: `item ${open ? 'selected' : ''}`, 'aria-expanded': open, on: () => toggleSpot(key) },
        el('span', { class: 'top' }, el('b', {}, el('span', { class: 'number' }, String(i + 1)), ...title), el('small', {}, distance(s))),
        summaryLine(s.group), ...speciesLine(s.group),
        s.day ? dayStrip(s.day) : null),
      ...(open ? s.group.flatMap(e => e.animals.map(a => animalRow(e, a))) : [])));
  });
  if (!spots.some(s => s.part === 'next')) items.push(...nextPart());
  return items;
}

/** The medal scale: where each medal begins, in percent. */
function scale() {
  const parts = [['bronze', 0], ['silver', 20], ['gold', 60], ['diamond', 90]];
  return el('div', { class: 'scale' }, el('div', {}, ...parts.map(([medal, from], i) => el('span', { class: medal, style: `flex:${(parts[i + 1]?.[1] ?? 100) - from}` }, medal === 'diamond' ? '◆' : T.medals[medal]))),
    el('div', {}, ...parts.map(([medal, from], i) => el('small', { style: `flex:${(parts[i + 1]?.[1] ?? 100) - from}` }, medal === 'diamond' ? T.percent(from) : String(from)))),
    el('small', {}, T.scaleHelp));
}
function animalItems() {
  const LIMIT = 300;
  const sorted = list => list.flatMap(e => e.animals.map(a => ({ e, a })))
    .sort((p, q) => (q.a.medal === 'great one') - (p.a.medal === 'great one') || q.a.pct - p.a.pct || q.a.kg - p.a.kg);
  const rows = sorted(entries), species = onlyOne(), toRow = r => animalRow(r.e, r.a);
  const text = !rows.length && !spare ? T.nothing : [T.shown(rows.length, LIMIT), species ? T.diamondNeeds(T.num(species.diamondScore, 2), species.topLevel && `${species.topLevel} (${T.levels[species.topLevel - 1]})`) : ''].join(' ');
  return [scale(), el('p', {}, text), ...rows.slice(0, LIMIT).map(toRow), ...nextPart(...sorted(next).map(toRow))];
}

function herdItems() {
  const list = picked(), one = onlyOne();
  if (!list.length) return [el('p', {}, T.chooseSpecies)];
  const herds = list.flatMap(species => species.herds.map(herd => ({ species, herd })));
  herds.sort((a, b) => b.herd.animals[0].pct - a.herd.animals[0].pct || b.herd.animals.length - a.herd.animals.length);
  return [el('p', {}, T.herdsHelp(T.herdCount(herds.length), T.loners(herds.filter(({ herd }) => herd.animals.length === 1).length))),
    ...herds.map(({ species, herd }) => {
      const a = herd.animals[0], furs = herd.animals.filter(x => x.fur && x !== a).map(x => el('small', { class: 'line' }, mark(x), sexIcon(x), describe(x)));
      return el('button', { class: `item ${selected?.herd === herd ? 'selected' : ''}`, on: () => select(species, herd) },
        el('span', { class: 'top' }, el('span', {}, mark(a), ...(one ? [el('b', {}, herdName(herd))] : nameTag(species, `, ${herdName(herd).toLowerCase()}`)), herd.animals.length === 1 ? sexIcon(a) : ''), el('small', {}, distance(zoneNow(species, herd)))),
        el('small', {}, ...(a.pct || a.medal ? [T.bestOne, herd.animals.length > 1 ? sexIcon(a) : null, describe(a)] : [T.heaviest(T.num(Math.max(...herd.animals.map(x => x.kg))))])), ...furs);
    })];
}

const note = text => el('p', { class: 'note' }, text);
const notes = species => (species?.recreated ? [note(T.waterfowl)] : []);

/** Species whose saved herds the game no longer uses. */
function updateNotes() {
  const { replaced, added } = data, notes = [];
  if (replaced.length) notes.push(note(T.replaced(replaced.map(r => `${nameOf(r)} ×${T.int(r.animals)}`).join(', '))));
  if (added.length) notes.push(note(T.added(added.map(nameOf).join(', '))));
  return notes;
}

function drawList() {
  const list = $('list'), scroll = list.scrollTop;
  const items = { spots: spotItems, animals: animalItems, herds: herdItems }[tab]();
  list.replaceChildren(...(onlyOne() ? notes(onlyOne()) : updateNotes()), ...items);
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
      el('td', {}, zone ? distance(zone) || T.onMap : T.placeUnknown, arrives ? el('div', { class: 'dim' }, arrives) : null,
        zone?.found ? el('div', { class: 'dim' }, T.found) : null,
        ...others.map(o => el('div', { class: 'dim' }, T.also, el('button', { class: 'link', type: 'button', on: () => select(species, o.other) }, o.text)))));
  });
  panel.replaceChildren(
    el('button', { class: 'close', type: 'button', 'aria-label': T.page.close, on: () => select(null) }, '×'),
    el('h2', {}, species.name, el('small', {}, localName(species.key))), el('div', { class: 'dim' }, herdName(herd)), ...notes(species),
    el('h3', {}, T.placesOfDay), el('table', {}, el('tbody', {}, ...rows)),
    el('h3', {}, T.animalsTitle), el('table', {}, el('tbody', {}, ...herd.animals.map(a => el('tr', {},
      el('td', {}, mark(a), sexIcon(a), a.level ? levelName(a.level) : '', a.atypical ? el('div', { class: 'dim' }, T.nonTypical) : null, a.fur ? el('div', { class: 'dim' }, furText(a)) : null), el('td', { class: 'right' }, `${T.num(a.kg, 2)} kg`),
      el('td', { class: 'right' }, a.score ? T.num(a.score) : ''), el('td', { class: 'right', title: T.scaleHelp }, a.medal === 'great one' ? 'GO' : a.pct ? percent(a) : ''))))));
}

const findHerd = (key, route) => { const species = data.species.find(s => s.key === key), herd = species?.herds.find(h => h.zones.join() === route.join()); return herd && { species, herd }; };
const changeKey = c => [c.species, c.animal.kg, c.animal.score, c.kind].join();
function timeText(seconds) {
  const t = new Date(seconds * 1000);
  return T.when(t, t.toDateString() === new Date().toDateString());
}
/** The live feed. The changes that were not in the `old` one flash for a moment. */
function drawFeed(old) {
  const known = old && new Set(old.map(changeKey)), feed = data.feed ?? [];
  $('feed-list').replaceChildren(...(feed.length ? [] : [el('p', {}, T.noChanges)]), ...feed.map(c => {
    const at = findHerd(c.species, c.route), a = c.animal;
    return el(at ? 'button' : 'div', { class: `item ${known && !known.has(changeKey(c)) ? 'fresh' : ''}`, title: [T.changeHelp[c.kind], at && T.seeHerd].filter(Boolean).join('. '), on: () => at && select(at.species, at.herd) },
      el('span', { class: 'top' }, el('span', {}, mark(a), ...nameTag({ key: c.species, name: c.name }), sexIcon(a)), el('small', {}, el('span', { class: c.kind }, T.changes[c.kind] + (c.medal ? `: ${T.medals[c.medal]}` : '')), ` ${timeText(c.at)}`)),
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
/** Opens a hotspot or an area, from the list or from the map. */
function toggleSpot(key) {
  const spot = spots.find(s => spotKey(s) === key);
  if (tab !== 'spots') showTab('spots');
  openSpot = openSpot === key ? null : key;
  selected = null;
  if (openSpot && spot.rings) fit(spot.rings.flat(), 0.7, 0.5);
  else if (openSpot) {
    if (!isDuring(spot, hour())) setHour(spot.start);     // the map shows the animals at the spot
    fitCircle(spot, SPOT_RADIUS * 3, 0.5);
  }
  update();
  document.querySelector('.place .selected')?.scrollIntoView({ block: 'nearest' });
}
function setHour(t) {
  $('hour').value = t;
  $('hour-text').textContent = clockText(hour());
  drawMode();
}
function drawMode() {
  $('mode').replaceChildren(...Object.entries(T.modes).map(([name, text]) => el('button', { type: 'button', 'aria-pressed': mode === name, title: T.modeHelp[name], on: () => { setMode(name); if (data) update(); } }, text(clockText(hour())))));
}
function setMode(name) {
  mode = name; openSpot = null; selected = null;
  drawMode();
  if (data) computeSpots();
}
const useGameClock = () => setHour(data?.clock ?? 12);
function hourChanged() {
  if (!data) return;
  if (mode === 'now') computeSpots(); else setMode('now');   // who moves the clock wants to see that hour
  update();
}
function showTab(name) {
  tab = name;
  for (const t of TABS) $(`t-${t}`).setAttribute('aria-selected', t === name);
  $('list').scrollTop = 0;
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

/** The numbered places on the map: the hotspots, or the areas of the whole day. */
function places() {
  return spots.map((s, i) => ({
    ...s, places: s.places ?? [], radius: SPOT_RADIUS, color: s.rings ? COLOR.area : needColor(s.needs[0]), open: openSpot === spotKey(s), hit: { spot: spotKey(s) },
    label: s.rings ? null : range(s.start, s.end), path: s.rings ? ringPath(s.rings) : null,
    text: () => [s.rings ? T.area(i + 1, region(s)) : T.hotspot(i + 1, needsText(s.needs.slice(0, 2)), range(s.start, s.end)), summaryHint(s.group), speciesList(s.group), T.clickHotspot].join('\n'),
  }));
}
function ringPath(rings) {
  const path = new Path2D();
  for (const ring of rings) { ring.forEach((p, i) => { const [x, y] = toScreen(p); if (i) path.lineTo(x, y); else path.moveTo(x, y); }); path.closePath(); }
  return path;
}
const radiusOf = p => Math.max(p.radius * view.scale, 22);
/** The shape of a place on the layer: the outline of an area, or a circle that reaches out to every place where the herds of the hotspot are. */
function blob(p, color, grow = 0) {
  const [x, y] = toScreen(p), r = radiusOf(p) + grow;
  l.fillStyle = l.strokeStyle = color;
  if (p.path) {
    l.fill(p.path);
    if (grow > 0) { l.lineJoin = 'round'; l.lineWidth = 2 * grow; l.stroke(p.path); }
    return;
  }
  l.beginPath(); l.arc(x, y, r, 0, 7); l.fill();
  l.beginPath(); l.lineCap = 'round'; l.lineWidth = Math.max(1, 1.3 * (r - grow) + 2 * grow);
  for (const q of p.places) { l.moveTo(x, y); l.lineTo(...toScreen(q)); }
  l.stroke();
}
/** Highlights the places: everything else gets darker, and each place has a bright line with a dark edge around it. */
function drawPlaces(shown, w, h) {
  if (!shown.length) return;
  const onMap = (opacity, paint) => {
    l.save(); paint(); l.restore();
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = opacity; g.drawImage(layer, 0, 0); g.restore();
    l.clearRect(0, 0, w, h);
  };
  const clip = () => { if (mode === 'day' && data.border) l.clip(borderPath()); };   // the areas end at the border
  onMap(0.4, () => { clip(); shown.forEach(p => blob(p, p.color)); });
  onMap(1, () => {
    l.fillStyle = '#0b0e0f70'; l.fillRect(0, 0, w, h);
    clip();
    shown.forEach(p => blob(p, EDGE, 6));
    shown.forEach(p => blob(p, p.open ? '#fff' : p.color, 2.5));
    l.globalCompositeOperation = 'destination-out';
    shown.forEach(p => blob(p, '#000', -1));
  });
  for (const p of shown) { const [x, y] = toScreen(p); hits.push({ x, y, r: radiusOf(p), path: p.path, text: p.text, ...p.hit }); }
}
/** Finds a side of the place for its number, where neither a big marker nor another number with its hours is in the way. */
function placeNumber(p) {
  const [cx, cy] = toScreen(p), r = radiusOf(p), sides = (p.path ? [[0, 0], [0, -28], [0, 28]] : [[0, -r], [0, r], [-r, 0], [r, 0]]).map(([dx, dy]) => [cx + dx, cy + dy]);
  const isFree = ([x, y]) => !hits.some(h => (h.badge ? Math.abs(x - h.x) < (p.label ? 82 : 28) && Math.abs(y - h.y) < 26 : h.big && near([x, y], [h.x, h.y], 19)));
  const [x, y] = sides.find(isFree) ?? sides[0];
  p.badge = { x, y };
  hits.push({ x, y, r: 14, badge: true, text: p.text, at: p, ...p.hit });
}
function drawNumber({ badge: { x, y } }, i) {
  g.beginPath(); g.arc(x, y, 13, 0, 7); g.fillStyle = '#e8a33d'; g.fill(); g.strokeStyle = EDGE; g.lineWidth = 2.5; g.stroke();
  g.fillStyle = '#1b1405'; g.font = '700 14px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(i + 1, x, y + 1); g.textAlign = 'left';
}
/** The herds at the time of the clock. In a crowd the ordinary ones are small, until you zoom in. */
function drawHerds() {
  const list = [...entries, ...next].sort((a, b) => a.value - b.value), isBig = e => bestQuality(e.animals) !== 'good' || list.length <= CROWD;
  const small = Math.max(1.8, Math.min(5.5, 14 * view.scale)), shade = Math.min(1, 0.45 + view.scale);
  for (const e of [...list.filter(e => !isBig(e)), ...list.filter(isBig)]) {
    const zone = zoneNow(e.species, e.herd), i = slotNow(e.species), big = isBig(e);
    if (!zone || selected?.herd === e.herd) continue;
    const [x, y] = toScreen(zone), r = big ? 5.5 : small;
    if (x < -9 || y < -9 || x > canvas.clientWidth + 9 || y > canvas.clientHeight + 9) continue;
    g.globalAlpha = selected ? 0.45 : big ? 1 : shade;
    if (r > 3) shape(x, y, bestQuality(e.animals), r);
    else { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = COLOR.good; g.fill(); }
    g.globalAlpha = 1;
    hits.push({ x, y, r: r + 4, big, entry: e, at: zone, text: () => herdHint(e, i) });
  }
}
/** What the map tells about a herd under the mouse. There are over a thousand herds, so each text is made only when it is needed. */
function herdHint(e, i) {
  const best = e.animals.slice(0, 8).map(signed), more = e.animals.length - best.length;
  return [`${nameOf(e.species)}, ${herdName(e.herd).toLowerCase()}`, ...best, ...(more ? [T.andMore(T.others(more)).trim()] : []), `${needName(e.species.schedule[i].need)} ${slotRange(e.species, i)}`].join('\n');
}
const textOf = hit => (typeof hit.text === 'function' ? hit.text() : hit.text);
/** All the places of the day, each in the colour of what the herd does there. */
function drawDayPlaces() {
  const list = withoutFlocks([...entries, ...next]);
  if (list.length > CROWD) return;
  for (const need of Object.keys(NEED)) {
    g.beginPath();
    for (const e of list) e.herd.zones.forEach((z, i) => { if (data.zones[z] && e.species.schedule[i].need === need) { const [x, y] = toScreen(data.zones[z]); g.moveTo(x + 4, y); g.arc(x, y, 4, 0, 7); } });
    g.fillStyle = NEED[need]; g.strokeStyle = EDGE; g.lineWidth = 2; g.stroke(); g.fill();
  }
}

function draw() {
  const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  for (const c of [canvas, layer]) if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); l.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = BASE; g.fillRect(0, 0, w, h);
  hits = [];
  if (!data) return;
  if (image) {
    const b = data.image, [x, y] = toScreen({ x: b.x0, z: b.z0 });
    g.globalAlpha = 0.72; g.drawImage(image, x, y, (b.x1 - b.x0) * view.scale, (b.z1 - b.z0) * view.scale); g.globalAlpha = 1;
  }
  const shown = $('l-places').checked && !selected ? places() : [];
  drawPlaces(shown, w, h);
  if ($('l-border').checked && data.border) drawBorder(w, h);
  if ($('l-found').checked) drawFound();
  const spot = shown.length && mode !== 'day' ? spots.find(s => spotKey(s) === openSpot) : null;
  if (spot) for (const e of spot.group) {
    const i = slotAt(e.species.schedule, spot.start), zone = zoneOf(e.herd, i);
    if (zone) fillZone(zone, needColor(e.species.schedule[i].need) + '88');
  }
  if ($('l-outposts').checked) drawOutposts();
  if (selected) drawRoute();
  if ($('l-markers').checked && mode === 'day' && !selected) drawDayPlaces();
  else if ($('l-markers').checked && (mode === 'now' || openSpot || selected)) drawHerds();   // the places of the day plan are from different hours
  shown.forEach(placeNumber);
  drawLabels(shown.filter(p => p.label).map(p => ({ ...p.badge, gap: 17, text: p.label, color: p.color, now: p.open })));
  shown.forEach(drawNumber);
  if (data.player) {
    const [x, y] = toScreen({ x: data.player[0], z: data.player[1] });
    shape(x, y, 'you', 6); hits.push({ x, y, r: 9, text: T.youHint, at: { x: data.player[0], z: data.player[1] }, name: T.you });
  }
  drawRoutes();
}
function borderPath() {
  const line = new Path2D();
  for (const p of data.border) line.lineTo(...toScreen(p));
  line.closePath();
  return line;
}
/** The border line, with everything outside it darker. */
function drawBorder(w, h) {
  const line = borderPath(), outside = new Path2D();
  outside.addPath(line); outside.rect(0, 0, w, h);
  g.fillStyle = '#0b0e0f99'; g.fill(outside, 'evenodd');
  g.lineJoin = 'round';
  g.strokeStyle = EDGE; g.lineWidth = 5; g.stroke(line);
  g.strokeStyle = COLOR.border; g.lineWidth = 2; g.stroke(line);
  for (const p of data.holes) {
    const [x, y] = toScreen(p), cross = new Path2D(`M${x - 5} ${y - 5}l10 10m0 -10l-10 10`);
    g.strokeStyle = EDGE; g.lineWidth = 6; g.stroke(cross);
    g.strokeStyle = COLOR.border; g.lineWidth = 2.5; g.stroke(cross);
    hits.push({ x, y, r: 10, text: T.server[p.text] ?? p.text });
  }
}
function drawOutposts() {
  for (const o of data.outposts) {
    const [x, y] = toScreen(o), closed = o.visited === false;
    shape(x, y, 'outpost', 5, closed);
    hits.push({ x, y, r: 9, at: o, text: [o.name, closed ? T.notVisited : '', distance(o)].filter(Boolean).join('\n') });
  }
}
function drawFound() {
  const seen = new Set();
  for (const species of shownSpecies()) {
    for (const herd of species.herds) herd.zones.forEach((z, i) => {
      const zone = data.zones[z], { need } = species.schedule[i];
      if (!zone?.found || seen.has(z)) return;
      seen.add(z);
      fillZone(zone, needColor(need) + '66');
      const [x, y] = toScreen(zone);
      hits.push({ x, y, r: 9, at: zone, text: `${T.foundZone}\n${nameOf(species)}, ${needName(need).toLowerCase()} ${slotRange(species, i)}` });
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
    hits.push({ x, y, r: 9, at: zone, text: `${nameOf(species)}, ${text.toLowerCase()}` });
  }
  drawLabels(labels);
}

// --- measured routes ------------------------------------------------------

const letter = i => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));
const metres = m => (Math.round(m) < 1000 ? `${Math.round(m)} m` : `${T.num(m / 1000, 2)} km`);
const degrees = d => `${Math.round(d) % 360}°`;
const lengthOf = points => legs(points).reduce((sum, leg) => sum + leg.length, 0);
const near = (a, b, r) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= r;

/** The routes are kept in the browser, those of each reserve on their own. */
const routesKey = () => `routes-${data.id}`;
function loadRoutes() {
  editing = pointer = null;
  routes = recall(routesKey()) ?? [];
  drawRouteList();
}
function routesChanged() {
  remember(routesKey(), routes.filter(r => r.length > 1));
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
  return { x: Math.round(wx * 10) / 10, z: Math.round(wz * 10) / 10, ...(hit && { name: hit.name ?? textOf(hit).split('\n')[0] }) };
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
  if (part?.point !== undefined) return [`${letter(part.point)}${route[part.point].name ? `: ${route[part.point].name}` : ''}`, T.dragPoint].join('\n');
  const p = pointAt(x, y);
  if (!route.length) return [p.name, T.startHere].filter(Boolean).join('\n');
  const [leg] = legs([route.at(-1), p]);
  return [p.name, `${metres(leg.length)} · ${degrees(leg.bearing)}`, route.length > 1 ? T.total(metres(lengthOf(route) + leg.length)) : null].filter(Boolean).join('\n');
}

function drawRouteList() {
  const panel = $('routes'), open = routes[editing], button = (text, on, more) => el('button', { type: 'button', on, ...more }, text);
  panel.className = open || routes.length ? '' : 'closed';
  canvas.classList.toggle('measuring', Boolean(open));
  if (!open) {
    panel.replaceChildren(...routes.map((r, i) => el('div', { class: 'point' },
      button(T.route(i + 1), () => editRoute(i), { class: 'grow', title: T.showRoute }), el('span', { class: 'far' }, metres(lengthOf(r))),
      button('×', () => deleteRoute(i), { class: 'x', 'aria-label': T.deleteRoute(i + 1), title: T.delete }))),
    button(routes.length ? T.newRoute : T.measure, () => editRoute(routes.push([]) - 1)));
    return;
  }
  const parts = legs(open);
  panel.replaceChildren(
    el('div', { class: 'top' }, el('span', { class: 'grow' }, T.route(editing + 1)), el('span', { class: 'far' }, metres(lengthOf(open)))),
    el('p', {}, open.length < 2 ? T.routeHelp : T.routeDrag),
    ...open.map((p, i) => el('div', { class: 'point' }, el('b', {}, letter(i)), el('span', { class: 'grow dim' }, p.name ?? ''),
      el('span', { class: 'far' }, i ? `${metres(parts[i - 1].length)} · ${degrees(parts[i - 1].bearing)}` : T.start),
      button('×', () => removePoint(i), { class: 'x', 'aria-label': T.removePoint(letter(i)), title: T.remove }))),
    el('div', { class: 'buttons' }, button(T.done, () => editRoute(null)), ...(open.length ? [button(T.removeLast, () => removePoint(open.length - 1))] : []), button(T.delete, () => deleteRoute(editing))));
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
    if (parts.length) labels.push({ x: at.at(-1)[0], y: at.at(-1)[1], gap: 13, color: COLOR.route, now: true, text: routes.length > 1 ? T.routeTotal(n + 1, metres(lengthOf(route))) : metres(lengthOf(route)) });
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
const said = e => T.server[e.message] ?? e.message;         // the server speaks English
function showSummary() {
  const all = data.species.flatMap(s => s.herds.flatMap(h => h.animals)), n = test => all.filter(test).length;
  status([T.animals(all.length), T.diamonds(n(a => a.medal === 'diamond')), T.furs(n(a => a.fur)), T.saved(new Date(data.savedAt * 1000))].join(' · '));
}

async function load(id, keep = false) {
  if (!keep) status(T.reading);
  try {
    const fresh = await get(`/api/reserve/${id}`);
    let freshImage = keep ? image : null;
    if (!keep) {
      freshImage = new Image(); freshImage.src = `/map/${id}`;
      await freshImage.decode().catch(() => { freshImage = null; });
    }
    if (Number($('reserve').value) !== id) return;        // another reserve was chosen meanwhile
    const old = keep && selected ? { key: selected.species.key, route: selected.herd.zones } : null, oldFeed = keep ? data.feed : null;
    data = fresh; image = freshImage; selected = null;
    if (!keep) { openSpot = null; showNext = false; }
    if (!keep) chosen = new Set(recall(`species-${id}`) ?? []);
    drawSpecies();
    if (old) selected = findHerd(old.key, old.route) ?? null;
    showSummary();
    if (!keep) { useGameClock(); fitMap(); loadRoutes(); }
    compute();
    update(); drawFeed(oldFeed);
  } catch (e) { status(T.unreadable(said(e)), true); }
}

// --- events ---------------------------------------------------------------

function toggleNext() {
  showNext = !showNext; openSpot = null;
  compute(); update();
}
function filterChanged() {
  openSpot = null; showNext = false;
  if (!data) return;
  compute();
  const isVisible = p => { const [x, y] = toScreen(p); return x > 0 && y > 0 && x < canvas.clientWidth && y < canvas.clientHeight; };
  if (places().length && !places().some(isVisible)) fitMap();
  update();
}
$('reserve').addEventListener('change', () => load(Number($('reserve').value)));
$('filter').addEventListener('change', () => { if (data) drawSpecies(); filterChanged(); });
$('species').addEventListener('click', () => { if (data) openSpecies($('species-panel').hidden); });
$('species-all').addEventListener('click', () => { chosen.clear(); speciesChanged(); drawSpecies(); openSpecies(false); });
document.addEventListener('pointerdown', e => { if (!$('species-panel').contains(e.target) && e.target !== $('species')) openSpecies(false); });
let waiting = false;                                        // the slider can move many times for one picture
$('hour').addEventListener('input', () => {
  setHour(hour());
  if (!waiting) requestAnimationFrame(() => { waiting = false; hourChanged(); });
  waiting = true;
});
$('game-clock').addEventListener('click', () => { useGameClock(); hourChanged(); });
$('whole-map').addEventListener('click', () => { if (data) { selected = null; openSpot = null; fitMap(); update(); } });
for (const id of ['l-places', 'l-markers', 'l-outposts', 'l-border', 'l-found']) $(id).addEventListener('change', draw);
for (const name of TABS) $(`t-${name}`).addEventListener('click', () => { showTab(name); if (data) update(); });

const guide = $('guide');
/** Opens the instructions or the field guide. Both have a page for each language. */
async function openPage(name) {
  const page = guide.querySelector('.guide');
  guide.setAttribute('aria-label', T.page[name]);
  page.replaceChildren();
  guide.showModal();
  try {
    const res = await fetch(`/${name}.${document.documentElement.lang}.html`);
    if (!res.ok) throw new Error();
    page.innerHTML = await res.text();
  } catch { page.textContent = T.noPage; }
}
for (const name of ['help', 'guide']) $(`open-${name}`).addEventListener('click', () => openPage(name));
guide.addEventListener('click', e => {
  const link = e.target.closest('nav a');
  if (link) { e.preventDefault(); guide.querySelector(link.hash).scrollIntoView(); }
  else if (e.target === guide || e.target.closest('.close')) guide.close();   // the dialog itself is hit only outside its content
});

let drag = null;
const hitAt = (x, y) => hits.findLast(h => (h.path ? g.isPointInPath(h.path, x * devicePixelRatio, y * devicePixelRatio) : Math.hypot(h.x - x, h.y - y) <= h.r));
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
    hint.hidden = true; drawSoon(); return;
  }
  const hit = hitAt(e.offsetX, e.offsetY), measuring = editing !== null, text = measuring ? routeHint(e.offsetX, e.offsetY) : hit && textOf(hit);
  if (measuring) { pointer = [e.offsetX, e.offsetY]; drawSoon(); }
  hint.hidden = !text; canvas.style.cursor = measuring ? (partAt(e.offsetX, e.offsetY) ? 'move' : '') : hit && (hit.entry || hit.spot) ? 'pointer' : '';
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
  drawSoon();
}, { passive: false });
document.addEventListener('keydown', e => {
  if (guide.open) return;
  if (e.key === 'Escape') { if (!$('species-panel').hidden) { openSpecies(false); $('species').focus(); } else if (editing !== null) editRoute(null); else if (selected) select(null); }
  else if (e.key === 'Backspace' && editing !== null) removePoint(routes[editing].length - 1);
});
new ResizeObserver(draw).observe(canvas);
new ResizeObserver(() => document.documentElement.style.setProperty('--below', `${$('bottom').offsetHeight + 36}px`)).observe($('bottom'));   // the panels end above it

// The save changes during play: check every five seconds and read it again when needed.
setInterval(async () => {
  if (!data || document.hidden) return;
  try { const { id } = data; if (await get(`/api/stamp/${id}`) !== data.stamp && data.id === id) await load(id, true); }
  catch { status(T.lost, true); }
}, 5000);

/** Changes the language of everything on the page. The browser remembers it. */
function setLanguage(code) {
  T = TEXTS[code];
  document.documentElement.lang = code;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = T.page[e.dataset.t];
  for (const e of document.querySelectorAll('[data-t-title]')) e.title = T.page[e.dataset.tTitle];
  for (const e of document.querySelectorAll('[data-t-label]')) e.setAttribute('aria-label', T.page[e.dataset.tLabel]);
  for (const o of $('filter').options) o.textContent = T.filters[o.value];
  $('language').replaceChildren(...Object.entries(TEXTS).map(([c, t]) => el('button', { type: 'button', lang: c, title: t.name, 'aria-pressed': c === code, on: () => { remember('language', c); setLanguage(c); } }, c.toUpperCase())));
  drawMode();
  if (!data) { $('species').textContent = T.page.allSpecies; return; }
  showSummary(); drawSpecies(); compute(); update(); drawFeed(); drawRouteList();
}
setLanguage(recall('language') in TEXTS ? recall('language') : 'en');

try {
  const reserves = await get('/api/reserves');
  if (!reserves.length) status(T.noReserves, true);
  else {
    $('reserve').replaceChildren(...reserves.map(r => el('option', { value: r.id }, r.name)));
    const wanted = new URLSearchParams(location.search).get('reserve');
    if (reserves.some(r => String(r.id) === wanted)) $('reserve').value = wanted;
    await load(Number($('reserve').value));
  }
} catch (e) { status(said(e), true); }
