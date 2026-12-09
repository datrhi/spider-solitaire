import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, cp, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

let browser, server, origin, temporary, deployment = 'A', fault = '', slow = false, assetDelay = 0;
const builds = {}, requests = [];
const root = resolve(import.meta.dirname, '../..');
const type = { js: 'text/javascript', css: 'text/css', html: 'text/html', wasm: 'application/wasm', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/manifest+json', json: 'application/json' };
before(async () => {
  temporary = await mkdtemp(join(tmpdir(), 'spider-pwa-'));
  for (const [i, name] of ['A', 'B', 'C', 'D'].entries()) {
    execFileSync(process.execPath, ['scripts/build-modern.mjs'], { cwd: root, env: { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_RUN_NUMBER: String(100+i), GITHUB_RUN_ATTEMPT: '1' } });
    await cp(join(root, 'dist'), join(temporary, name), { recursive: true });
    builds[name] = JSON.parse(await readFile(join(temporary, name, 'version.json')));
  }
  await cp(join(temporary, 'A'), join(temporary, 'Legacy'), { recursive: true });
  server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://test').pathname;
    requests.push({ deployment, path });
    if (path === '/legacy.html') {
      res.setHeader('Content-Type', 'text/html');
      res.end(`<html><body>Legacy client<script>
        const controlled = Boolean(navigator.serviceWorker.controller);
        navigator.serviceWorker.addEventListener('controllerchange', () => { if (controlled) sessionStorage.setItem('legacy-reloaded', 'yes'); });
        navigator.serviceWorker.register('/sw.js');
      </script></body></html>`); return;
    }
    if (deployment === 'Legacy' && path === '/sw.js') {
      res.setHeader('Content-Type', 'text/javascript'); res.setHeader('Cache-Control', 'no-store');
      // The deployed generation uses these exact unconditional lifecycle policies.
      res.end(`const CACHE='spider-club-legacy';const FILES=['/'];
        self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
        self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('spider-club-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
        self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>caches.match('/')));});`); return;
    }
    if (slow && !path.startsWith('/builds/')) await new Promise(resolve => setTimeout(resolve, 2500));
    if (assetDelay && path.startsWith('/builds/')) await new Promise(resolve => setTimeout(resolve, assetDelay));
    if (fault && path.includes(fault)) { res.writeHead(503).end('interrupted download'); return; }
    try {
      if (path.endsWith('/index.html')) { res.writeHead(307, { Location: path.slice(0,-10) }).end(); return; }
      const file = join(temporary, deployment, path, path.endsWith('/') ? 'index.html' : '');
      if (!(await stat(file)).isFile()) throw Error('not a file');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', type[path.split('.').at(-1)] || (path.endsWith('/') ? 'text/html' : 'application/octet-stream'));
      res.end(await readFile(file));
    } catch { res.writeHead(404).end('not found'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, ...(process.env.PWA_CHROMIUM ? { executablePath: process.env.PWA_CHROMIUM } : {}), args: ['--no-sandbox'] });
}, { timeout: 60000 });
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); if (temporary) await rm(temporary, { recursive: true, force: true }); });
const running = page => page.locator('meta[name="spider-build"]').getAttribute('content');
async function opened(page) {
  await page.waitForFunction(() => !document.body.hasAttribute('aria-busy'));
  if (await page.locator('#home-screen').isVisible()) {
    if (await page.locator('#continue-game').isEnabled()) await page.locator('#continue-game').click();
    else { await page.locator('#home-new-game').click(); await page.locator('#apply-difficulty').click(); }
  }
  await page.waitForFunction(() => localStorage.getItem('spider-club-game-v1'));
}
async function installed(page) {
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
}
async function ready(page, url = origin) {
  await page.goto(url); await opened(page); await installed(page);
  await page.reload(); await opened(page);
  // Record an interaction before the delayed update manager starts.
  await page.locator('#hint').click();
  await page.waitForFunction(() => !document.querySelector('#check-updates').disabled);
}
async function check(page) {
  await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration()).update(); });
}
async function waiting(page) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting))) break;
    await page.waitForTimeout(100);
  }
  await page.locator('#app-info-badge').waitFor({ state: 'visible' });
}
async function saved(page) { return page.evaluate(() => JSON.parse(sessionStorage.getItem('spider-club-game-v1') || localStorage.getItem('spider-club-game-v1'))); }
async function message(page, workerName, data) {
  return page.evaluate(async ({workerName, data}) => {
    const worker = (await navigator.serviceWorker.getRegistration())[workerName];
    return new Promise(resolve => { const channel = new MessageChannel(); channel.port1.onmessage = event => resolve(event.data); worker.postMessage(data, [channel.port2]); });
  }, { workerName, data });
}

test('production PWA lifecycle: offline shell, atomic update, failure, multi-client and migration', { timeout: 180000 }, async t => {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  let failed = false;
  async function scenario(name, fn) {
    await t.test(name, { skip: failed }, async () => { try { await fn(); } catch (error) { failed = true; throw error; } });
  }
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') console.error('PAGE',msg.text()); });
  await scenario('first install precaches complete WASM, dataset, CSS, icons and shell', async () => {
    deployment = 'A'; await ready(page);
    assert.equal(await running(page), builds.A.build);
    const keys = await page.evaluate(async () => (await (await caches.open((await caches.keys()).find(key => key.startsWith('spider-club-build-')))).keys()).map(key => key.url));
    assert(keys.some(key => key.endsWith(`/builds/${builds.A.build}/`)));
    for (const suffix of ['spider.wasm','spider-deals-data.js','app.css','icon-512.png','manifest.webmanifest']) assert(keys.some(key => key.endsWith(suffix)), suffix);
    assert(keys.every(key => key.includes(`/builds/${builds.A.build}/`) || key.includes('/__pwa_')));
  });
  let beforeSave;
  await scenario('offline cold launch restores an unfinished game and can deal, undo and start a new game', async () => {
    await page.locator('.sp-stock .ct-card:not(.ct-covered)').last().click();
    await page.waitForFunction(() => document.querySelector('#moves').textContent === '1');
    beforeSave = await saved(page);
    await context.setOffline(true); await page.reload(); await opened(page);
    assert.deepEqual((await saved(page)).replay, beforeSave.replay);
    assert.equal(await page.locator('#moves').textContent(), '1');
    await page.locator('#undo').click();
    await page.waitForFunction(() => document.querySelector('#moves').textContent === '2');
    await page.locator('#new-game').click(); await page.locator('#home-new-game').click(); await page.locator('#apply-difficulty').click(); await page.locator('#confirm-dialog [value="confirm"]').click();
    await page.waitForFunction(() => document.querySelector('#moves').textContent === '0');
    assert.notEqual((await saved(page)).replay.seed, beforeSave.replay.seed);
    await context.setOffline(false);
  });
  await scenario('cached shell startup never waits for a slow network', async () => {
    slow = true;
    const shellRequests = requests.filter(request => request.path === '/').length;
    await page.reload({ waitUntil: 'domcontentloaded' }); await opened(page);
    // Prove independence from network navigation without a machine-speed threshold.
    assert.equal(requests.filter(request => request.path === '/').length, shellRequests);
    slow = false;
    await page.locator('#hint').click(); await page.waitForFunction(() => !document.querySelector('#check-updates').disabled);
  });
  await scenario('new deployment shows a persistent About badge without opening a popup', async () => {
    deployment = 'B'; await check(page); await waiting(page);
    assert.equal(await running(page), builds.A.build);
    assert((await page.locator('#available-version').textContent()).includes(builds.B.version));
    assert.equal(await page.locator('#about-dialog').isVisible(), false);
    assert.equal(await page.locator('#update-notice').count(), 0);
    await page.locator('#app-info').click();
    await page.locator('#about-dialog .close').click();
    await check(page);
    assert.equal(await page.locator('#app-info-badge').isVisible(), true);
    assert.equal(await running(page), builds.A.build);
    await page.locator('.sp-stock .ct-card:not(.ct-covered)').last().click(); await page.waitForFunction(() => document.querySelector('#moves').textContent === '1');
    beforeSave = await saved(page);
  });
  const peer = await context.newPage();
  peer.on('pageerror', error => errors.push(error.message));
  await scenario('manual update reloads only the requesting tab; old tab retains versioned resources', async () => {
    await ready(peer);
    await peer.locator('#app-info').click();
    await peer.locator('#about-update').click();
    await peer.waitForFunction(build => document.querySelector('meta[name="spider-build"]').content === build, builds.B.build);
    await opened(peer);
    await peer.locator('#hint').click();
    await peer.waitForFunction(() => !document.querySelector('#check-updates').disabled);
    assert.equal(await running(page), builds.A.build);
    await context.setOffline(true);
    const oldWasm = await page.evaluate(async build => (await fetch(`/builds/${build}/cores/spider.wasm`)).status, builds.A.build);
    assert.equal(oldWasm, 200);
    assert.deepEqual((await saved(peer)).replay, beforeSave.replay);
    await context.setOffline(false);
    assert.equal(await page.evaluate(() => document.querySelector('meta[name="spider-build"]').content), builds.A.build);
  });
  await scenario('failed and interrupted installation preserves active build and removes partial cache', async () => {
    deployment = 'C'; fault = 'spider.wasm'; await check(peer);
    for (let i = 0; i < 150; i++) {
      if (!await peer.evaluate(async () => (await navigator.serviceWorker.getRegistration()).installing !== null)) break;
      await peer.waitForTimeout(100);
    }
    assert.equal(await running(peer), builds.B.build);
    assert.equal(await peer.locator('#app-info-badge').isVisible(), false);
    assert.equal(await peer.evaluate(async () => (await navigator.serviceWorker.getRegistration()).waiting), null);
    assert.equal(await peer.evaluate(async build => (await caches.keys()).includes(`spider-club-build-${build}`), builds.C.build), false);
    fault = '';
  });
  await scenario('manual apply waits for stable board, saves replay and reloads exactly once', async () => {
    await check(peer); await waiting(peer);
    await peer.locator('#undo').click();
    await peer.waitForFunction(() => document.querySelector('#moves').textContent === '2');
    beforeSave = await saved(peer);
    let navigations = 0;
    peer.on('request', request => { if (request.isNavigationRequest() && request.frame() === peer.mainFrame()) navigations++; });
    await peer.locator('#app-info').click();
    await peer.locator('#about-update').click(); await peer.waitForFunction(build => document.querySelector('meta[name="spider-build"]').content === build, builds.C.build);
    await opened(peer);
    await peer.locator('#hint').click();
    await peer.waitForFunction(() => !document.querySelector('#check-updates').disabled);
    assert.deepEqual((await saved(peer)).replay, beforeSave.replay);
    await peer.waitForTimeout(2200);
    assert.equal(navigations, 1);
    assert.match(await peer.locator('#about-dialog .app-details').textContent(), /0\.1\.0\+build\.102\.1/);
    assert.equal(await running(page), builds.A.build);
  });
  await scenario('intentional New Game boundary applies waiting build and consumes action once', async () => {
    deployment = 'D'; await check(peer); await waiting(peer);
    await peer.locator('#app-info').click();
    await peer.locator('#automatic-updates').uncheck();
    await peer.locator('#about-dialog .close').click();
    await peer.reload(); await opened(peer);
    await peer.waitForFunction(() => !document.querySelector('#check-updates').disabled);
    assert.equal(await running(peer), builds.C.build);
    await peer.locator('#app-info').click();
    assert.equal(await peer.locator('#automatic-updates').isChecked(), false);
    await peer.locator('#about-dialog .close').click();
    await peer.locator('#new-game').click(); await peer.locator('#home-new-game').click(); await peer.locator('#apply-difficulty').click(); await peer.locator('#confirm-dialog [value="confirm"]').click();
    await peer.waitForFunction(() => document.querySelector('#moves').textContent === '0');
    assert.equal(await running(peer), builds.C.build);
    assert.equal(await peer.locator('#update-feedback').isVisible(), false);
    await peer.locator('#app-info').click();
    await peer.locator('#automatic-updates').check();
    await peer.locator('#about-dialog .close').click();
    assert.equal(await running(peer), builds.C.build);
    // Changing the preference does not apply mid-game; the next boundary does.
    await peer.locator('#new-game').click(); await peer.locator('#home-new-game').click(); await peer.locator('#apply-difficulty').click();
    await peer.locator('#update-feedback').waitFor({ state: 'visible' });
    assert.match(await peer.locator('#update-feedback-title').textContent(), /tự động/);
    assert.equal(await peer.locator('#update-progress').isVisible(), true);
    await peer.waitForFunction(build => document.querySelector('meta[name="spider-build"]').content === build, builds.D.build); await opened(peer);
    await peer.locator('#update-feedback').waitFor({ state: 'visible' });
    assert.equal(await peer.locator('#update-feedback-title').textContent(), 'Đã cập nhật ứng dụng');
    assert((await peer.locator('#update-feedback-detail').textContent()).includes(builds.D.version));
    assert.equal(await peer.locator('#update-progress').isVisible(), false);
    const fresh = await saved(peer);
    assert.equal(fresh.replay.actions.length, 0);
    assert.notEqual(fresh.replay.seed, beforeSave.replay.seed);
    await peer.reload(); await opened(peer);
    assert.equal((await saved(peer)).replay.seed, fresh.replay.seed);
    assert.equal(await peer.evaluate(() => sessionStorage.getItem('spider-club-update')), null);
  });
  await scenario('cleanup keeps pinned old generation with two unused generations; old WASM works offline', async () => {
    await peer.waitForTimeout(2000);
    await message(peer, 'active', { type: 'CLEANUP' });
    const cachesAfter = await peer.evaluate(() => caches.keys());
    assert(cachesAfter.includes(`spider-club-build-${builds.A.build}`));
    assert(cachesAfter.includes(`spider-club-build-${builds.D.build}`));
    assert(cachesAfter.filter(key => key.startsWith('spider-club-build-')).length <= 4);
    await context.setOffline(true);
    assert.equal(await page.evaluate(async build => (await fetch(`/builds/${build}/cores/spider.wasm`)).status, builds.A.build), 200);
    await context.setOffline(false);
  }).catch(error => { throw error; });
  assert.deepEqual(errors, []);
  await context.close();
});

test('migration refuses activation while an unidentified legacy client is open', { timeout: 60000 }, async () => {
  deployment = 'Legacy';
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  try {
    const legacy = await context.newPage(); await legacy.goto(`${origin}/legacy.html`); await installed(legacy);
    await legacy.reload();
    deployment = 'A';
    const current = await context.newPage(); await current.goto(origin); await opened(current);
    await current.locator('#hint').click(); await waiting(current);
    await current.locator('#app-info').click();
    await current.locator('#about-update').click();
    await current.waitForFunction(() => document.querySelector('#update-status').textContent.includes('tab Spider'));
    assert.equal(await legacy.evaluate(() => sessionStorage.getItem('legacy-reloaded')), null);
    assert.equal((await message(current, 'waiting', { type: 'INFO' })).ready, true);
    await legacy.close();
    await Promise.all([
      current.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      current.locator('#about-update').click(),
    ]);
    await opened(current);
    await context.setOffline(true); await current.reload(); await opened(current);
    assert.equal(await running(current), builds.A.build);
  } finally { await context.close(); }
});

test('reopening with a downloaded update applies it without discarding the saved game', { timeout: 60000 }, async () => {
  deployment = 'A'; fault = ''; slow = false;
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  try {
    const page = await context.newPage(); await ready(page, `${origin}/?deal=93&suits=1`);
    await page.locator('.sp-stock .ct-card:not(.ct-covered)').last().click(); await page.waitForFunction(() => document.querySelector('#moves').textContent === '1');
    const previous = await saved(page);
    deployment = 'B'; await check(page); await waiting(page);
    await page.reload();
    await page.waitForFunction(build => document.querySelector('meta[name="spider-build"]')?.content === build, builds.B.build);
    await opened(page);
    assert.deepEqual((await saved(page)).replay, previous.replay);
    await page.waitForTimeout(2000);
    assert.equal(await running(page), builds.B.build);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('spider-club-update')), null);
  } finally { await context.close(); }
});

test('manual downloads require an explicit action, report verified progress and precede manual application', { timeout: 60000 }, async () => {
  deployment = 'A'; fault = ''; slow = false; assetDelay = 0;
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage(); await ready(page);
    await page.locator('.sp-stock .ct-card:not(.ct-covered)').last().click(); await page.waitForFunction(() => document.querySelector('#moves').textContent === '1');
    const previous = await saved(page);
    await page.locator('#app-info').click();
    await page.locator('#automatic-downloads').uncheck();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('spider-club-update-preferences'))?.download === false);
    assert.equal(await page.locator('#automatic-updates').isEnabled(), false);
    assert.equal(await page.locator('#automatic-updates').isChecked(), false);
    await page.locator('#about-dialog .close').click();
    await page.reload(); await opened(page);
    await page.waitForFunction(() => !document.querySelector('#check-updates').disabled);
    deployment = 'B';
    const requestStart = requests.length;
    await page.locator('#app-info').click(); await page.locator('#check-updates').click();
    await page.waitForFunction(() => !document.querySelector('#download-update').hidden);
    assert.equal(await page.locator('#about-update').isVisible(), false);
    assert.equal(await page.locator('#app-info-badge').isVisible(), true);
    // A browser-initiated update must also obey the persisted worker gate.
    await check(page);
    await page.waitForFunction(async () => !(await navigator.serviceWorker.getRegistration()).installing);
    assert.equal(requests.slice(requestStart).filter(request => request.path.startsWith(`/builds/${builds.B.build}/`)).length, 0);
    assert.equal(await running(page), builds.A.build);
    assert.equal(await page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting)), false);
    // Interrupted manual downloads keep the old build and provide an explicit retry.
    fault = 'spider.wasm'; await page.locator('#download-update').click();
    await page.waitForFunction(() => document.querySelector('#update-status').textContent.includes('Chưa tải'));
    assert.equal(await page.locator('#download-update').isEnabled(), true);
    assert.equal(await page.locator('#about-update').isVisible(), false);
    assert.equal(await running(page), builds.A.build);
    fault = ''; assetDelay = 60;
    await page.locator('#download-update').click();
    await page.waitForFunction(() => {
      const progress = document.querySelector('#update-download');
      return !progress.hidden && progress.value > 0 && progress.value < progress.max;
    });
    assert.match(await page.locator('#update-status').textContent(), /tài nguyên · \d+%/);
    assert.equal(await page.locator('#about-update').isVisible(), false);
    await page.locator('#about-update').waitFor({ state: 'visible' });
    assetDelay = 0;
    assert.equal(await page.locator('#download-update').isVisible(), false);
    assert.equal(await page.locator('#automatic-updates').isEnabled(), false);
    assert.equal(await running(page), builds.A.build);
    await page.locator('#about-update').click();
    await page.waitForFunction(build => document.querySelector('meta[name="spider-build"]')?.content === build, builds.B.build);
    await opened(page);
    assert.deepEqual((await saved(page)).replay, previous.replay);
    await page.locator('#app-info').click();
    assert.equal(await page.locator('#automatic-downloads').isChecked(), false);
    assert.equal(await page.locator('#automatic-updates').isEnabled(), false);
  } finally { fault = ''; assetDelay = 0; await context.close(); }
});

test('iOS Web Clip has its own install guide, matching icon and Safari handoff', async () => {
  deployment = 'A';
  const profile = await readFile(join(temporary, 'A/spider-club.mobileconfig'), 'utf8');
  assert.match(profile, /<key>Label<\/key><string>Spider Solitaire<\/string>/);
  const icon = profile.match(/<key>Icon<\/key><data>([^<]+)<\/data>/)[1];
  assert.deepEqual(Buffer.from(icon, 'base64'), await readFile(join(root, 'modern/icon-512.png')));
  assert.match(profile, /com.hieuintech.spider.webclip-profile/);
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
  for (const platform of ['desktop', 'android', 'safari', 'ipad', 'chrome-ios', 'standalone']) {
    const ios = ['safari', 'ipad', 'chrome-ios', 'standalone'].includes(platform);
    const userAgent = platform === 'android' ? 'Mozilla/5.0 (Linux; Android 15) Chrome/130.0 Mobile Safari/537.36'
      : platform === 'chrome-ios' ? safari.replace('Version/18.0', 'CriOS/130.0') : ios ? safari : undefined;
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, userAgent, hasTouch: ios });
    try {
      if (platform === 'standalone') await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
      if (platform === 'ipad') await context.addInitScript(() => {
        Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15' });
        Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
        Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
      });
      const page = await context.newPage();
      await page.goto(origin + '/?deal=93&suits=1'); await opened(page);
      assert.equal(await page.locator('#webclip-install').isVisible(), ios, platform);
      if (!ios) continue;
      assert.equal(await page.locator('#install').isVisible(), false);
      await page.locator('#webclip-install').click();
      assert.equal(await page.locator('#webclip-dialog').isVisible(), true);
      assert.equal(await page.locator('#about-dialog').isVisible(), false);
      assert.equal(await page.locator('.webclip-steps > li').count(), 4);
      assert.equal(await page.locator('#webclip-dialog').evaluate(el => el.scrollWidth <= el.clientWidth), true);
      const handoff = platform === 'chrome-ios' || platform === 'standalone';
      assert.equal(await page.locator('#webclip-open-safari').isVisible(), handoff);
      assert.equal(await page.locator('#webclip-download').isVisible(), !handoff);
      if (!handoff) {
        // Chromium cannot reproduce iOS's profile handler; exercise the real
        // click listener while keeping the document available for assertions.
        await page.locator('#webclip-download').evaluate(el => el.addEventListener('click', event => event.preventDefault()));
        await page.locator('#webclip-download').click();
        await page.waitForFunction(() => sessionStorage.getItem('spider-webclip-install-pending') === '1');
        assert.match(await page.locator('#webclip-status').textContent(), /mở Cài đặt/);
        await page.reload(); await opened(page);
        assert.equal(await page.locator('#webclip-dialog').isVisible(), true);
      }
      await page.locator('#webclip-dialog .close').click();
      assert.equal(await page.locator('#webclip-dialog').isVisible(), false);
      if (platform === 'safari') {
        await page.goto(origin + '/?install=webclip&deal=93&suits=1'); await opened(page);
        assert.equal(await page.locator('#webclip-dialog').isVisible(), true);
        await page.mouse.click(1, 1);
        assert.equal(await page.locator('#webclip-dialog').isVisible(), false);
      }
    } finally { await context.close(); }
  }
});


test('reference table fits phones and landscape; all ranks including 10 share a baseline and size', async () => {
  deployment = 'A';
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    for (const [width, height] of [[320,568], [390,844], [430,932], [844,390], [1440,900]]) {
      await page.setViewportSize({ width, height });
      await page.goto(origin + '/?deal=93&suits=1'); await opened(page);
      const bounds = await page.evaluate(() => {
        const felt = document.querySelector('.sp-felt').getBoundingClientRect();
        const stock = document.querySelector('.sp-stock').getBoundingClientRect();
        const tableau = document.querySelector('.sp-tableau').getBoundingClientRect();
        const cards = [...document.querySelectorAll('.ct-card:not(.ct-covered)')].map(el => el.getBoundingClientRect());
        return {
          fits: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight,
          stockAbove: stock.bottom <= tableau.top,
          outside: cards.filter(r => r.left < felt.left - 1 || r.right > felt.right + 1 || r.bottom > felt.bottom + 1).length,
        };
      });
      assert.equal(bounds.fits, true, `${width}x${height}: page fits`);
      assert.equal(bounds.stockAbove, true, 'stock stays above the tableau');
      assert.equal(bounds.outside, 0, `${width}x${height}: cards stay on the table`);
      const ranks = await page.evaluate(async () => {
        const build = document.querySelector('meta[name="spider-build"]').content;
        const { cardArt } = await import(`/builds/${build}/art.js`);
        const gallery = document.createElement('div');
        gallery.style.cssText = 'position:fixed;top:0;left:0;display:flex;visibility:hidden';
        for (let rank = 0; rank < 13; rank++) {
          const card = document.createElement('div'); card.style.width = '70px';
          card.innerHTML = cardArt(rank + 39); gallery.append(card);
        }
        document.body.append(gallery);
        const result = [...gallery.querySelectorAll('.card-rank')].map(el => {
          const box = el.getBBox();
          return { rank: el.textContent, size: getComputedStyle(el).fontSize, x: el.getAttribute('x'), y: el.getAttribute('y'), right: box.x + box.width };
        });
        gallery.remove(); return result;
      });
      for (const rank of ranks) {
        assert.equal(rank.size, ranks[0].size, `${rank.rank}: same type size`);
        assert.equal(rank.x, ranks[0].x, `${rank.rank}: same left edge`);
        assert.equal(rank.y, ranks[0].y, `${rank.rank}: same baseline`);
        assert(rank.right < 47, `${rank.rank}: no overlap with the small suit`);
      }
    }
    await page.locator('#table-settings').click();
    assert.equal(await page.locator('#settings-dialog').isVisible(), true);
    await page.locator('#settings-dialog .close').click();
    await page.locator('#app-info').click();
    await page.locator('#help').click();
    assert.equal(await page.locator('#help-dialog').isVisible(), true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('automatic update on reopening keeps Home and preserves the Journey', { timeout:60000 }, async () => {
  deployment='A'; fault=''; slow=false;
  const context=await browser.newContext({reducedMotion:'reduce'});
  try {
    const page=await context.newPage(); await ready(page);
    await page.locator('#new-game').click();
    await page.locator('#home-journey').click();
    await page.keyboard.press('d');
    await page.waitForFunction(()=>document.querySelector('#moves').textContent==='1');
    await page.locator('#new-game').click();
    const previous=await saved(page);
    deployment='B'; await check(page);
    await page.waitForFunction(async()=>Boolean((await navigator.serviceWorker.getRegistration())?.waiting));
    await page.reload();
    await page.waitForFunction(build=>document.querySelector('meta[name="spider-build"]')?.content===build,builds.B.build);
    await page.waitForFunction(()=>!document.body.hasAttribute('aria-busy'));
    assert.equal(await page.locator('#home-screen').isVisible(),true);
    assert.deepEqual((await saved(page)).replay,previous.replay);
    assert.deepEqual((await saved(page)).journey,previous.journey);
    await page.locator('#continue-game').click();
    assert.equal(await page.locator('#stage').textContent(),'1');
    assert.equal(await page.locator('#moves').textContent(),'1');
  } finally { await context.close(); }
});
