// The live feed: which animals are new, gone or harvested. It comes from comparing the saves of a reserve with each other.

const CARCASS = 3600;        // seconds: how long the game keeps a dead animal, so a harvest can come this much after the death
const MEDALS = ['diamond', 'gold', 'silver', 'bronze'];   // in the hunting log's order, and then no medal

const key = ({ species, animal: a }) => [species.key, a.male, a.kg, a.score].join();

/**
 * What has changed from one save to the next one. Both are { at, list }: the time in seconds and the species with their herds.
 * An animal is known by its species, sex, weight and score, so a move to another herd is no change.
 */
export function compare(before, after) {
  const animals = (list, other) => list.filter(s => !s.recreated && other.some(o => o.key === s.key))
    .flatMap(species => species.herds.flatMap(herd => herd.animals.map(animal => ({ species, herd, animal }))));
  const left = new Map(), added = [];
  for (const e of animals(before.list, after.list)) left.set(key(e), [...(left.get(key(e)) ?? []), e]);
  for (const e of animals(after.list, before.list)) if (!left.get(key(e))?.pop()) added.push(e);
  const event = kind => ({ species, herd, animal }) => ({ kind, at: after.at, since: before.at, species: species.key, name: species.name, route: herd.zones, animal });
  return [...[...left.values()].flat().map(event('gone')), ...added.map(event('new'))];
}

/** The game's hunting log as { score, medal, at }. */
export const harvests = log => (log.HarvestHistory ?? []).map(h => ({ score: h.Score, medal: MEDALS[h.TrophyScore] ?? '', at: Number(h.Timestamp) }));

/** Marks the lost animals that the player has harvested, and puts the newest change first. */
export function markHarvests(events, log) {
  const free = [...log];
  return events.map(e => {
    const i = e.kind !== 'gone' ? -1 : free.findIndex(h => Math.abs(h.score - e.animal.score) < 0.06 && h.at >= e.since && h.at <= e.at + CARCASS);
    if (i < 0) return e;
    const [{ medal, at }] = free.splice(i, 1);
    return { ...e, kind: 'harvested', medal, at };
  }).sort((a, b) => b.at - a.at);
}
