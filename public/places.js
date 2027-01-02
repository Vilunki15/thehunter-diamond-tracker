// Finds the spots worth visiting and the areas where the herds move, and measures routes. Pure functions: the page and the tests both use them.
// An entry is one herd that has wanted animals: { species, herd, animals, value }.

const CELL = 64, BLUR = 4, PAD = 16;   // for the areas: metres in a cell, and cells in the blur and around the map
export const SPOT_RADIUS = 250;   // metres: a distance you can watch and shoot from one stand
const MIN_STAY = 2;                 // hours: a herd has to walk in first, so a shorter visit is not worth a plan
const LEAVING = 0.5;                // hours: a herd that leaves sooner than this does not make a spot any more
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

/**
 * The areas where the herds move during the whole day, whatever the hour. Every place of every herd counts by its hours and value.
 * The places are blurred into a landscape, and the areas are what rises above the water: as low as possible, but so that
 * they have about 90% of the whole and no more than a sixth of the map. box: the map's { x0, z0, x1 }.
 * Returns { ranges, share }: the best first, each with its outline as rings of points, and the part of the whole that is inside them.
 */
export function findRanges(entries, zones, box, limit = 10) {
  const side = Math.ceil((box.x1 - box.x0) / CELL) + 2 * PAD, toCell = v => Math.round(v / CELL) + PAD, cellOf = p => toCell(p.z - box.z0) * side + toCell(p.x - box.x0);
  const isInside = p => [p.x - box.x0, p.z - box.z0].every(v => toCell(v) >= 0 && toCell(v) < side);
  const places = entries.map(({ species: { schedule }, herd, value }) => herd.zones.flatMap((id, i) => {
    const zone = zones[id];
    return zone && isInside(zone) ? [{ cell: cellOf(zone), weight: value * ((schedule[i + 1]?.start ?? DAY) - schedule[i].start) / DAY }] : [];
  }));
  let land = new Float64Array(side * side);
  for (const { cell, weight } of places.flat()) land[cell] += weight;
  const reach = 3 * BLUR, bell = Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-((k - reach) ** 2) / (2 * BLUR ** 2)));
  for (const step of [1, side]) {                            // sideways, and then up and down
    const next = new Float64Array(land.length);
    land.forEach((v, c) => {
      if (!v) return;
      const at = step === 1 ? c % side : Math.floor(c / side);
      for (let k = Math.max(-reach, -at); k <= Math.min(reach, side - 1 - at); k++) next[c + k * step] += v * bell[k + reach];
    });
    land = next;
  }
  const order = [...land.keys()].filter(c => land[c] > 0).sort((a, b) => land[b] - land[a]), all = sum(order, c => land[c]);
  let water = Infinity, have = 0;
  for (const c of order.slice(0, ((side - 2 * PAD) ** 2) / 6)) { if (have >= 0.9 * all) break; have += land[c]; water = land[c]; }

  const owner = new Int32Array(land.length).fill(-1), islands = [];
  for (const c of order) {                                   // from the highest cell down, so each island begins from its top
    if (land[c] < water) break;
    if (owner[c] >= 0) continue;
    const cells = [c];
    owner[c] = islands.length;
    for (const at of cells) for (const n of [at - 1, at + 1, at - side, at + side]) if (land[n] >= water && owner[n] < 0) { owner[n] = owner[c]; cells.push(n); }
    islands.push({ top: c, cells, value: 0, group: [] });
  }
  entries.forEach((entry, e) => {                            // a herd belongs to the area where it spends the most time
    const hours = new Map();
    for (const { cell, weight } of places[e]) if (owner[cell] >= 0) hours.set(owner[cell], (hours.get(owner[cell]) ?? 0) + weight);
    for (const [i, weight] of hours) islands[i].value += weight;
    if (hours.size) islands[[...hours].reduce((a, b) => (b[1] > a[1] ? b : a))[0]].group.push(entry);
  });
  const ranges = islands.filter(i => i.group.length).sort((a, b) => b.value - a.value).slice(0, limit).map(({ top, value, group }) => ({
    value, group: group.sort(bestFirst), ...toWorld(top % side, Math.floor(top / side)), rings: outline(land, side, water, owner, owner[top]).map(ring => ring.map(([x, y]) => toWorld(x, y))),
  }));
  function toWorld(x, y) { return { x: box.x0 + (x - PAD) * CELL, z: box.z0 + (y - PAD) * CELL }; }
  return { ranges, share: Math.min(1, sum(ranges, r => r.value) / (sum(places.flat(), p => p.weight) || 1)) };
}

/** The shoreline of one island: where the land crosses the water between neighbouring cells. Marching squares, the island on the right-hand side. */
function outline(land, side, water, owner, island) {
  const height = c => (owner[c] === island ? land[c] : Math.min(land[c], water * 0.999)), isLand = c => owner[c] === island;
  const WAYS = [[], [[3, 2]], [[2, 1]], [[3, 1]], [[1, 0]], [[3, 2], [1, 0]], [[2, 0]], [[3, 0]], [[0, 3]], [[0, 2]], [[0, 3], [2, 1]], [[0, 1]], [[1, 3]], [[1, 2]], [[2, 3]], []];
  const next = new Map();                                    // an edge between two cells → the edge where the line goes on
  for (let y = 0; y < side - 1; y++) for (let x = 0; x < side - 1; x++) {
    const c = y * side + x, edges = [2 * c, 2 * (c + 1) + 1, 2 * (c + side), 2 * c + 1];   // top, right, bottom, left
    const kind = 8 * isLand(c) + 4 * isLand(c + 1) + 2 * isLand(c + side + 1) + isLand(c + side);
    for (const [from, to] of WAYS[kind]) next.set(edges[from], edges[to]);
  }
  const rings = [];
  for (const start of next.keys()) {
    const ring = [];
    for (let edge = start; next.has(edge);) {
      const a = edge >> 1, down = edge % 2, b = a + (down ? side : 1), t = (water - height(a)) / (height(b) - height(a)), x = a % side, y = Math.floor(a / side);
      ring.push(down ? [x, y + t] : [x + t, y]);
      const to = next.get(edge);
      next.delete(edge);
      edge = to;
    }
    if (ring.length > 2) rings.push(ring);
  }
  return rings;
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
   * The best spots, each herd in one spot only. hour: what is there at that hour, or else the best stays of the period.
   * Equal spots: the longer stay first, then the one nearer to the player. skip: herds that have a spot already.
   * The places of a spot are the ones where its herds are.
   */
  return function find({ hour = null, period = [0, DAY], limit = 12, from = null, skip = new Set() } = {}) {
    const isIn = s => Math.min(endOf(s), period[1]) - Math.max(starts[s], period[0]) >= Math.min(MIN_STAY, endOf(s) - starts[s]);
    const spans = hour === null ? [...starts.keys()].filter(isIn) : [starts.findLastIndex(t => t <= hour)];
    const leaves = (_, e) => {
      const { schedule } = entries[e].species, end = schedule[slotAt(schedule, hour) + 1]?.start ?? (where[e][0] === where[e].at(-1) ? Infinity : DAY);
      return end - hour < LEAVING;
    };
    const allLeave = hour !== null && entries.every(leaves);
    const counts = where.map((row, e) => row.map((stand, s) => stand >= 0 && (hour === null ? staysOn(e, s) : allLeave || !leaves(null, e))));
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
        const spot = { ...stay(stand, s, herds), stand, span: s, herds, id, x, z, away: from ? Math.hypot(x - from.x, z - from.z) : 0 };
        if (!best || spot.hours > best.hours || (spot.hours === best.hours && spot.away < best.away)) best = spot;
      }
      for (const e of best.herds) { used.add(e); weigh(e, -1); }
      const { id, x, z, start, end, stand, span, spans: hours } = best;
      spots.push({
        id, x, z, start, end, value: top, needs: needs(best.herds, hours), day: day(stand),
        group: best.herds.map(e => entries[e]).sort(bestFirst),
        places: [...new Set(best.herds.map(e => where[e][span]))].map(k => ({ x: stands[k].x, z: stands[k].z })),
      });
    }
    return spots;
  };
}
