// Käynnistys: node server.js [--portti 8765] [--ei-selainta]
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { serve } from './src/server.js';

const { values } = parseArgs({
  options: { portti: { type: 'string', default: '8765' }, 'ei-selainta': { type: 'boolean', default: false } },
});

function avaaSelain(url) {
  const [ohjelma, ...loput] = { win32: ['cmd', '/c', 'start', '', url], darwin: ['open', url] }[process.platform] ?? ['xdg-open', url];
  spawn(ohjelma, loput, { stdio: 'ignore', detached: true, windowsHide: true })
    .on('error', () => console.log('Avaa osoite selaimessa itse.'))
    .unref();
}

const palvelin = await serve(Number(values.portti));
const url = `http://127.0.0.1:${palvelin.address().port}/`;
console.log(`Laumakartta on auki osoitteessa ${url}`);
console.log('Sulje tämä ikkuna, kun lopetat.');
if (!values['ei-selainta']) avaaSelain(url);
