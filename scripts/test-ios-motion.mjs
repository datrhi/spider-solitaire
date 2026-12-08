// Run the production build and its browser checks in Safari on an installed iPhone simulator.
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createStaticServer } from './dev.mjs';

const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8' });
const { devices } = JSON.parse(simctl('list', 'devices', 'available', '--json'));
const phones = Object.entries(devices)
  .filter(([runtime]) => runtime.includes('.iOS-'))
  .flatMap(([runtime, entries]) => entries.filter(d => d.name.startsWith('iPhone')).map(d => ({ ...d, runtime })));
const phone = phones.find(d => d.name === 'iPhone 14 Plus') ?? phones.find(d => d.name.endsWith('Plus')) ?? phones[0];
if (!phone) throw new Error('No iPhone simulator is installed');
console.log(`Testing ${phone.name}, ${phone.runtime}`);
execFileSync('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', phone.udid]);
simctl('bootstatus', phone.udid, '-b');
// Start Safari before asking LaunchServices to route the test URL.
simctl('launch', phone.udid, 'com.apple.mobilesafari');

const assetServer = createStaticServer({ dist: true });
const page = await readFile(new URL('../tests/animation-check.html', import.meta.url));
const result = Promise.withResolvers();
const server = createServer(async (req, res) => {
  if (req.url.startsWith('/__check?')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
  } else if (req.method === 'POST' && req.url === '/__result') {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.end('OK');
    result.resolve(body);
  } else {
    assetServer.emit('request', req, res);
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const timeout = setTimeout(() => result.reject(new Error('Timed out waiting for Safari')), 120_000);
try {
  // Safari can request the page before openurl returns. Keep the HTTP server responsive.
  const [, body] = await Promise.all([
    promisify(execFile)('xcrun', ['simctl', 'openurl', phone.udid,
      `http://127.0.0.1:${server.address().port}/__check?run=ios`], { timeout: 120_000 }),
    result.promise,
  ]);
  const rows = JSON.parse(body);
  console.table(rows);
  if (!rows.every(row => row.passed) || rows.at(-1)?.name !== 'All checks') {
    throw new Error('iPhone animation checks failed');
  }
} finally {
  clearTimeout(timeout);
  server.close();
  server.closeAllConnections();
}
