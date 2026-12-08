// Regenerate the checked-in iPhone launch images after changing the splash design.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { renderPngs } from './lib/render-png.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = join(root, 'modern/index.html');
const html = await readFile(htmlPath, 'utf8');
const style = html.match(/<style id="splash-styles">([\s\S]*?)<\/style>/)[1];
const splash = html.slice(html.indexOf('  <div id="splash"'), html.indexOf('  <main'));
const icon = (await readFile(join(root, 'modern/icon-512.png'))).toString('base64');
const template = `<!doctype html><meta charset="utf-8"><style>body{margin:0}${style}</style>${splash}`
  .replace('src="/icon-512.png"', `src="data:image/png;base64,${icon}"`);
const screens = [
  [375, 667, 2], [414, 736, 3], [375, 812, 3], [390, 844, 3],
  [414, 896, 2], [414, 896, 3], [428, 926, 3], [393, 852, 3],
  [430, 932, 3], [402, 874, 3], [440, 956, 3],
];
const links = [];
export const jobs = [];
for (const [width, height, scale] of screens) {
  for (const orientation of ['portrait', 'landscape']) {
    const w = orientation === 'portrait' ? width : height;
    const h = orientation === 'portrait' ? height : width;
    const name = `ios-${w * scale}x${h * scale}.png`;
    links.push(`  <link rel="apple-touch-startup-image" href="/splash/${name}" media="screen and (device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${scale}) and (orientation: ${orientation})">`);
    jobs.push({
      out: join(root, 'modern/splash', name),
      width: w * scale,
      height: h * scale,
      html: template.replace('</style>', `#splash{width:${w}px;height:${h}px;transform:scale(${scale});transform-origin:top left}</style>`),
    });
  }
}
await writeFile(htmlPath, html.replace(/  <!-- iOS launch images -->[\s\S]*?  <!-- \/iOS launch images -->/,
  `  <!-- iOS launch images -->\n${links.join('\n')}\n  <!-- /iOS launch images -->`));

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  if (!(await renderPngs(jobs))) throw new Error('Install Playwright and its Chromium browser to render launch images.');
  console.log(`Rendered ${jobs.length} iPhone launch images.`);
}
