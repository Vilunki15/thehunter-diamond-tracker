// The live feed: which animals are new, gone or harvested. It comes from comparing the saves of a reserve with each other.

import { hash32 } from './formats.js';

const CARCASS = 3600;        // seconds: how long the game keeps a dead animal, so a harvest can come this much after the death
const MEDALS = ['diamond', 'gold', 'silver', 'bronze'];   // in the hunting log's order, and then no medal

const key = ({ species, animal: a }) => [species.key, a.male, a.kg, a.score].join();

/**
 * What has changed from one save to the next one. Both are { at, list }: the time in seconds and the species with their herds.
 * An animal is known by its species, sex, weight and score, so a move to another herd is no change.
 * A species that a game update has changed is left out, because the game makes all its animals anew.
 */
export function compare(before, after) {
  const animals = (list, other) => list.filter(s => !s.recreated && other.some(o => o.key === s.key && o.revision === s.revision))
    .flatMap(species => species.herds.flatMap(herd => herd.animals.map(animal => ({ species, herd, animal }))));
  const left = new Map(), added = [];
  for (const e of animals(before.list, after.list)) left.set(key(e), [...(left.get(key(e)) ?? []), e]);
  for (const e of animals(after.list, before.list)) if (!left.get(key(e))?.pop()) added.push(e);
  const event = kind => ({ species, herd, animal }) => ({ kind, at: after.at, since: before.at, species: species.key, name: species.name, route: herd.zones, animal });
  return [...[...left.values()].flat().map(event('gone')), ...added.map(event('new'))];
}

const SAME_SCORE = 0.06;
const logName = species => hash32(`animal_${species.replaceAll('_', '')}_name`) >>> 0;

/** The game's hunting log as { name, score, medal, at }. */
export const harvests = log => (log.HarvestHistory ?? []).map(h => ({ name: h.SpeciesName >>> 0, score: h.Score, medal: MEDALS[h.TrophyScore] ?? '', at: Number(h.Timestamp) }));

/** The harvests known so far and the new ones, from the time of the events. The game's own log has only the last 20. */
export function keepHarvests(known, log, events) {
  const id = h => [h.at, h.name, h.score].join(), old = new Set(known.map(id)), first = Math.min(...events.map(e => e.since));
  return [...known, ...log.filter(h => !old.has(id(h)))].filter(h => h.at >= first);
}

/**
 * Marks the lost animals that the player has harvested, and puts the newest change first.
 * A bad hit lowers the score in the log, so a lower score is enough when the species is the same. The closest scores go together first.
 */
export function markHarvests(events, log) {
  const pairs = events.filter(e => e.kind === 'gone').flatMap(e => log
    .filter(h => h.at >= e.since && h.at <= e.at + CARCASS)
    .map(h => ({ e, h, lost: e.animal.score - h.score }))
    .filter(({ h, lost }) => Math.abs(lost) < SAME_SCORE || (lost > 0 && h.name === logName(e.species))))
    .sort((a, b) => Math.abs(a.lost) - Math.abs(b.lost));
  const found = new Map(), used = new Set();
  for (const { e, h } of pairs) {
    if (found.has(e) || used.has(h)) continue;
    found.set(e, h);
    used.add(h);
  }
  return events.map(e => (found.has(e) ? { ...e, kind: 'harvested', medal: found.get(e).medal, at: found.get(e).at } : e)).sort((a, b) => b.at - a.at);
}
