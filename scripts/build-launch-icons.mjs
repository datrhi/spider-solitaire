// Android owns the native launch screen. Give it padded artwork on the same
// paper background as the web splash instead of an edge-to-edge green square.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { renderPngs } from './lib/render-png.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const icon = await readFile(join(root, 'modern/icon.svg'), 'utf8');
export const jobs = [192, 512].map(size => ({
  out: join(root, `modern/launch-icon-${size}.png`),
  width: size,
  height: size,
  html: `<!doctype html><style>html,body{margin:0;width:100%;height:100%;background:#f4f2ea}body{display:grid;place-items:center}svg{width:43.75%;height:43.75%}</style>${icon}`,
}));

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  if (!(await renderPngs(jobs))) throw new Error('Install Playwright and its Chromium browser to render launch icons.');
  console.log(`Rendered ${jobs.length} Android launch icons.`);
}
