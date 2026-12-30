// Remembers the live feed when the tool is closed: one small file for each reserve, in the tool's own folder `history`.
import fs from 'node:fs';
import path from 'node:path';
import { historyDir } from './paths.js';

const fileOf = id => path.join(historyDir(), `${id}.json`);
let warned = false;

/** What is known of a reserve: the last save seen { at, list }, the changes before it and the harvests that belong to them. */
export function readHistory(id) {
  try {
    const { last, events, log } = JSON.parse(fs.readFileSync(fileOf(id), 'utf8'));
    if (last.at > 0 && [last.list, events, log].every(Array.isArray)) return { last, events, log };
  } catch { /* no file yet, or a broken one: start from the game's own backups */ }
  return { last: null, events: [], log: [] };
}

/** Writes the file whole or not at all. Without it the feed still works until the tool is closed. */
export function writeHistory(id, { last, events, log }) {
  const list = last.list.filter(s => !s.recreated).map(({ key, name, revision, herds }) => ({ key, name, revision, herds }));
  const file = fileOf(id), unfinished = `${file}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(unfinished, JSON.stringify({ last: { at: last.at, list }, events, log }));
    fs.renameSync(unfinished, file);
  } catch (e) {
    if (!warned) console.error(`The live feed is not remembered after closing: ${e.message}`);
    warned = true;
    fs.rmSync(unfinished, { force: true });
  }
}
