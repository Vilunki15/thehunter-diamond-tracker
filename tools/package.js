// Makes a zip that works on a Windows computer without Node.js: npm run package
// The zip has this tool and the official node.exe. Nothing of this computer's settings or saves goes in.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../src/paths.js';

const NODE = { version: 'v26.15.1', sha256: 'd2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e' };   // from nodejs.org/dist/<version>/SHASUMS256.txt
const FILES = ['server.js', 'start.bat', 'package.json', 'README.md', 'src', 'public'];
const DIST = path.join(ROOT, 'dist'), NAME = 'DiamondTracker', FOLDER = path.join(DIST, NAME);
const TAR = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');   // comes with Windows, and knows zip files

const READ_ME = `Diamond Tracker for theHunter: Call of the Wild

1. Extract the whole zip first: right-click it and choose "Extract All".
2. Double-click start.bat. The map opens in your browser.
   Windows may warn about a file from the internet. Choose "More info" and "Run anyway".
3. Close the black window when you are done.

Suomeksi: pura ensin koko zip (oikea hiiren nappi ja "Pura kaikki"), ja kaksoisklikkaa sitten start.bat.
Kartta aukeaa selaimeen. Kielen voi vaihtaa kartan vasemmasta yläkulmasta: FI.

Nothing needs to be installed. The tool only reads the game's files and your saves, and never changes them.
It shows the animals of your own saves, so you need the game on this computer.
If the game or the saves are not found, see "Settings" in README.md.

This is an unofficial tool made by a fan, and it is free.
Parts of the materials used are property of Fatalist Development or its affiliates. All rights reserved.
This material is not approved or endorsed by Fatalist Development AB or any of its affiliates.
`;

async function nodeZip() {
  const name = `node-${NODE.version}-win-x64`, file = path.join(DIST, `${name}.zip`);
  console.log(`Downloading ${name}...`);
  const answer = await fetch(`https://nodejs.org/dist/${NODE.version}/${name}.zip`);
  if (!answer.ok) throw new Error(`nodejs.org answered ${answer.status}`);
  const zip = Buffer.from(await answer.arrayBuffer());
  if (createHash('sha256').update(zip).digest('hex') !== NODE.sha256) throw new Error('The downloaded Node.js is not the expected one. Try again.');
  fs.writeFileSync(file, zip);
  return { file, name };
}

fs.mkdirSync(DIST, { recursive: true });
const { file, name } = await nodeZip();
fs.rmSync(FOLDER, { recursive: true, force: true });
fs.mkdirSync(path.join(FOLDER, 'node'), { recursive: true });
for (const f of FILES) fs.cpSync(path.join(ROOT, f), path.join(FOLDER, f), { recursive: true });
execFileSync(TAR, ['-xf', file, '-C', path.join(FOLDER, 'node'), '--strip-components', '1', `${name}/node.exe`, `${name}/LICENSE`]);
fs.rmSync(file);   // only node.exe and its license are needed from it
fs.writeFileSync(path.join(FOLDER, 'READ ME FIRST.txt'), READ_ME.replaceAll('\n', '\r\n'));

const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')), zip = path.join(DIST, `${NAME}-${version}.zip`);
fs.rmSync(zip, { force: true });
execFileSync(TAR, ['-a', '-cf', zip, '-C', DIST, NAME]);
fs.rmSync(FOLDER, { recursive: true });
console.log(`${zip}\n${(fs.statSync(zip).size / 1e6).toFixed(0)} MB`);
