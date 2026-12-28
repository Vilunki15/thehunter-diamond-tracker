// Usage: node server.js [--port 8765] [--no-browser]
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { serve } from './src/server.js';

const { values } = parseArgs({
  options: { port: { type: 'string', default: '8765' }, 'no-browser': { type: 'boolean', default: false } },
});

function openBrowser(url) {
  const [program, ...args] = { win32: ['cmd', '/c', 'start', '', url], darwin: ['open', url] }[process.platform] ?? ['xdg-open', url];
  spawn(program, args, { stdio: 'ignore', detached: true, windowsHide: true })
    .on('error', () => console.log('Open the address in your browser yourself.'))
    .unref();
}

const server = await serve(Number(values.port));
const url = `http://127.0.0.1:${server.address().port}/`;
console.log(`Diamond Tracker is running at ${url}`);
console.log('Close this window when you are done.');
if (!values['no-browser']) openBrowser(url);
