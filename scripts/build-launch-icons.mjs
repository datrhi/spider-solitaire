// One artwork source for the favicon, PWA, Apple Home Screen and Web Clip.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { renderPngs } from './lib/render-png.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const icon = (await readFile(join(root, 'scripts/assets/app-icon.png'))).toString('base64');
export const jobs = [
  ['favicon.png', 32, false], ['icon-192.png', 192, false],
  ['icon-512.png', 512, false], ['icon-maskable-512.png', 512, true],
].map(([name, size, maskable]) => ({
  out: join(root, 'modern', name), width: size, height: size,
  // Padding keeps the spider and card fan within the circular mask's safe zone.
  html: `<!doctype html><style>html,body{margin:0;width:100%;height:100%;background:#176a2b}body{display:grid;place-items:center}img{display:block;width:${maskable ? 70 : 100}%;height:${maskable ? 70 : 100}%;${maskable ? 'border-radius:12%' : ''}}</style><img src="data:image/png;base64,${icon}" alt="">`,
}));

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  if (!(await renderPngs(jobs))) throw new Error('Install Playwright and its Chromium browser to render app icons.');
  console.log(`Rendered ${jobs.length} Spider Solitaire icons.`);
}
