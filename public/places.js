// Finds the areas and the spots worth visiting, and measures routes. Pure functions: the page and the tests both use them.
// An entry is one herd that has wanted animals: { species, herd, animals, value, home }.

export const AREA_RADIUS = 800;   // metres
export const SPOT_RADIUS = 250;   // metres: a distance you can watch and shoot from one stand
const MIN_STAY = 2;                 // hours: a herd has to walk in first, so a shorter visit is not worth a plan
const DAY = 24;
const LEAVES_WITHIN = 0.5;          // hours: each herd has its own delay, which the game draws again every time it starts
const WALK = 0.00054;               // hours of game time per metre: about 2 metres in a real second, stops included

/** The compass direction in degrees: 0 is north, 90 east. North is towards smaller z. */
export const bearing = (from, to) => (Math.atan2(to.x - from.x, from.z - to.z) * 180 / Math.PI + 360) % 360;
/** The straight parts of a route: the length in metres and the compass direction of each. */
export const legs = points => points.slice(1).map((p, i) => ({ length: Math.hypot(p.x - points[i].x, p.z - points[i].z), bearing: bearing(points[i], p) }));

/** The index of the schedule slot that is on at hour t. */
export function slotAt(schedule, t) {
  let i = 0;
  schedule.forEach((slot, k) => { if (slot.start <= t) i = k; });
  return i;
}

/** The earliest and the latest hour when a herd arrives for slot i, or null if it does not have to walk. */
export function arrival(schedule, i, from, to) {
  if (!from || !to || from === to) return null;
  const { start } = schedule[i], end = schedule[i + 1]?.start ?? DAY, first = start + WALK * Math.hypot(to.x - from.x, to.z - from.z);
  return first < end ? [first, first + (start ? LEAVES_WITHIN : 0)] : null;   // at midnight every herd leaves at once
}

/** For each point, the indices of the points within the radius, itself included. */
function neighbours(points, radius) {
  const cells = new Map(), cell = v => Math.floor(v / radius);
  points.forEach((p, i) => {
    const key = `${cell(p.x)},${cell(p.z)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(i);
  });
  return points.map(p => {
    const near = [];
    for (let cx = cell(p.x) - 1; cx <= cell(p.x) + 1; cx++) {
      for (let cz = cell(p.z) - 1; cz <= cell(p.z) + 1; cz++) {
        for (const i of cells.get(`${cx},${cz}`) ?? []) {
          if (Math.hypot(points[i].x - p.x, points[i].z - p.z) <= radius) near.push(i);
        }
      }
    }
    return near;
  });
}

const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
const bestFirst = (a, b) => b.value - a.value || b.animals[0].pct - a.animals[0].pct;

/** Greedy grouping by home: the best circle first, its herds out, then the next one. */
export function findAreas(entries, limit = 10) {
  const homes = entries.filter(e => e.home), near = neighbours(homes.map(e => e.home), AREA_RADIUS);
  const free = homes.map(() => true), areas = [];
  while (areas.length < limit) {
    let best = null;
    homes.forEach((_, i) => {
      if (!free[i]) return;
      const value = sum(near[i], k => (free[k] ? homes[k].value : 0));
      if (!best || value > best.value) best = { i, value };
    });
    if (!best || (best.value < 2 && areas.length)) break;   // a single good animal does not make an area
    const members = near[best.i].filter(k => free[k]);
    for (const k of members) free[k] = false;
    const group = members.map(k => homes[k]).sort(bestFirst);
    areas.push({ value: best.value, group, x: sum(group, e => e.home.x) / group.length, z: sum(group, e => e.home.z) / group.length });
  }
  return areas;
}

/** Puts all other herds that live in the areas into them, and then adds the areas of the herds that are left. */
export function extendAreas(areas, entries) {
  const used = new Set(areas.flatMap(a => a.group.map(e => e.herd))), first = areas.map(a => {
    const own = new Set(a.group.map(e => e.herd));
    const group = entries.filter(e => own.has(e.herd) || (!used.has(e.herd) && e.home && Math.hypot(e.home.x - a.x, e.home.z - a.z) <= AREA_RADIUS)).sort(bestFirst);
    for (const e of group) used.add(e.herd);
    return { ...a, group, value: sum(group, e => e.value) };
  });
  return [...first, ...findAreas(entries.filter(e => !used.has(e.herd)))];
}

/** Prepares the search for spots. zones: zone id → { x, z }. */
export function spotFinder(entries, zones) {
  // No herd changes place inside a span: the spans run from one schedule change to the next.
  const starts = [...new Set([0, ...entries.flatMap(e => e.species.schedule.map(s => s.start))])].sort((a, b) => a - b);
  const spanCount = starts.length, endOf = s => starts[s + 1] ?? DAY;
  const index = new Map(), stands = [];
  // where[e][s] = the stand index of herd e during span s, or -1 when the game does not give the place
  const where = entries.map(e => starts.map(t => {
    const id = e.herd.zones[slotAt(e.species.schedule, t)], zone = zones[id];
    if (!zone) return -1;
    if (!index.has(id)) { index.set(id, stands.length); stands.push({ id, x: zone.x, z: zone.z }); }
    return index.get(id);
  }));
  const near = neighbours(stands, SPOT_RADIUS);
  const visitors = Array.from({ length: stands.length * spanCount }, () => []);
  where.forEach((row, e) => row.forEach((stand, s) => { if (stand >= 0) visitors[stand * spanCount + s].push(e); }));
  const visitorsNear = (stand, s) => near[stand].flatMap(k => visitors[k * spanCount + s]);

  /** The hours around span s when every one of these herds stays near the stand. May run past midnight. */
  function stay(stand, s, herds) {
    const close = new Set(near[stand]), allHere = k => herds.every(e => close.has(where[e][k]));
    let first = s, last = s, count = 1;
    while (count < spanCount && allHere((last + 1) % spanCount)) { last = (last + 1) % spanCount; count++; }
    while (count < spanCount && allHere((first + spanCount - 1) % spanCount)) { first = (first + spanCount - 1) % spanCount; count++; }
    const spans = Array.from({ length: count }, (_, k) => (first + k) % spanCount);
    if (count === spanCount) return { start: 0, end: DAY, hours: DAY, spans };
    const start = starts[first], end = endOf(last);
    return { start, end, hours: (end - start + DAY) % DAY || DAY, spans };
  }

  /** Whether herd e still stays long enough when span s begins. A slot shorter than that counts from its start. */
  function staysOn(e, s) {
    const { schedule } = entries[e].species, i = slotAt(schedule, starts[s]), end = schedule[i + 1]?.start ?? DAY;
    const pastMidnight = i === schedule.length - 1 && where[e][0] === where[e][s] ? schedule[1]?.start ?? DAY : 0;
    return end + pastMidnight - starts[s] >= Math.min(MIN_STAY, end - schedule[i].start);
  }

  const needAt = (e, s) => entries[e].species.schedule[slotAt(entries[e].species.schedule, starts[s])].need;

  /** The needs of these herds during the spans. The first one describes the visit best. */
  function needs(herds, spans) {
    const values = new Map();
    for (const e of herds) for (const s of spans) values.set(needAt(e, s), (values.get(needAt(e, s)) ?? 0) + entries[e].value * (endOf(s) - starts[s]));
    return [...values].sort((a, b) => b[1] - a[1]).map(([need]) => need);
  }

  /** What the spot offers through the day. Spans with the same herds and need are joined. */
  function day(stand) {
    const parts = [];
    starts.forEach((start, s) => {
      const herds = visitorsNear(stand, s), need = needs(herds, [s])[0] ?? null, key = `${need} ${[...herds].sort((a, b) => a - b)}`;
      if (parts.at(-1)?.key === key) parts.at(-1).end = endOf(s);
      else parts.push({ key, start, end: endOf(s), herds: herds.length, value: sum(herds, e => entries[e].value), need });
    });
    return parts.map(({ key, ...part }) => part);
  }

  /**
   * The best spots, each herd in one spot only. hour: what is there at that hour; null: the best stays of the whole day.
   * Equal spots: the longer stay first, then the one nearer to the player. skip: herds that have a spot already.
   */
  function find({ hour = null, limit = 12, from = null, skip = new Set() } = {}) {
    const spans = hour === null ? starts.map((_, s) => s) : [starts.findLastIndex(t => t <= hour)];
    const counts = where.map((row, e) => row.map((stand, s) => stand >= 0 && (hour !== null || staysOn(e, s))));
    const weight = new Float64Array(stands.length * spanCount);
    const weigh = (e, sign) => where[e].forEach((stand, s) => { if (counts[e][s]) weight[stand * spanCount + s] += sign * entries[e].value; });
    const used = new Set(entries.flatMap((entry, e) => (skip.has(entry.herd) ? [e] : []))), spots = [];
    entries.forEach((_, e) => { if (!used.has(e)) weigh(e, 1); });
    while (spots.length < limit) {
      let top = 0, ties = [];
      for (let stand = 0; stand < stands.length; stand++) {
        for (const s of spans) {
          let value = 0;
          for (const k of near[stand]) value += weight[k * spanCount + s];
          if (value > top) { top = value; ties = [[stand, s]]; } else if (value === top && top > 0) ties.push([stand, s]);
        }
      }
      if (!ties.length) break;
      let best = null;
      for (const [stand, s] of ties) {
        const { id, x, z } = stands[stand], herds = visitorsNear(stand, s).filter(e => counts[e][s] && !used.has(e));
        const spot = { ...stay(stand, s, herds), stand, herds, id, x, z, away: from ? Math.hypot(x - from.x, z - from.z) : 0 };
        if (!best || spot.hours > best.hours || (spot.hours === best.hours && spot.away < best.away)) best = spot;
      }
      for (const e of best.herds) { used.add(e); weigh(e, -1); }
      const { id, x, z, start, end, stand, spans: hours } = best;
      spots.push({
        id, x, z, start, end, value: top, needs: needs(best.herds, hours), day: day(stand),
        group: best.herds.map(e => entries[e]).sort(bestFirst),
      });
    }
    return spots;
  }

  /** Keeps these spots, adds the other herds that are there for the whole stay, and then finds spots for the herds that are left. */
  function extend(spots, options) {
    const used = new Set(spots.flatMap(s => s.group.map(e => e.herd)));
    const first = spots.map(spot => {
      const stand = index.get(spot.id), close = new Set(near[stand]), own = new Set(spot.group.map(e => e.herd)), { start, end } = spot;
      const during = starts.map((_, s) => s).filter(s => (start < end ? starts[s] >= start && endOf(s) <= end : starts[s] >= start || endOf(s) <= end));
      const group = entries.filter(({ herd }, e) => own.has(herd) || (!used.has(herd) && during.every(s => close.has(where[e][s])))).sort(bestFirst);
      for (const e of group) used.add(e.herd);
      return { ...spot, group, day: day(stand) };
    });
    return [...first, ...find({ ...options, skip: used })];
  }

  return Object.assign(find, { extend });
}
