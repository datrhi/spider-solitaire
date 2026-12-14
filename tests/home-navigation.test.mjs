import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

let browser, server, origin;
const root = resolve(import.meta.dirname, '..');
const types = { js:'text/javascript', css:'text/css', html:'text/html', wasm:'application/wasm', svg:'image/svg+xml', png:'image/png', json:'application/json', webmanifest:'application/manifest+json' };
before(async () => {
  execFileSync(process.execPath, ['scripts/build-modern.mjs'], {cwd:root});
  server = createServer(async (req, res) => {
    let path = new URL(req.url, 'http://test').pathname;
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = await readFile(resolve(root, 'dist', '.' + path));
      res.setHeader('Content-Type', types[path.split('.').at(-1)] || 'application/octet-stream');
      res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}), args:['--no-sandbox'] });
});
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); });
async function open() {
  const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await page.goto(origin);
  await page.waitForFunction(() => !document.body.hasAttribute('aria-busy'));
  await expect(page.locator('#home-screen')).toBeVisible();
  await page.click('#home-new-game');
  await page.click('#apply-difficulty');
  await expect(page.locator('#new-game')).toBeEnabled();
  return page;
}
const saved = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('spider-club-game-v1')));

test('Back preserves replay and undo, pauses time and blocks board shortcuts; Continue restores geometry', async () => {
  const page = await open();
  await page.keyboard.press('d');
  await expect(page.locator('#moves')).toHaveText('1');
  await page.click('#new-game');
  await expect(page.locator('#home-screen')).toBeVisible();
  const before = await saved(page);
  assert.ok(before.replay.actions.length > 0);
  await page.keyboard.press('d'); await page.keyboard.press('Control+z'); await page.keyboard.press('F2');
  await page.waitForTimeout(1500);
  const after = await saved(page);
  assert.deepEqual(after.replay, before.replay);
  assert.equal(after.elapsed, before.elapsed);
  await page.click('#continue-game');
  await expect(page.locator('.shell')).toBeVisible();
  await expect(page.locator('#moves')).toHaveText('1');
  await expect(page.locator('#undo')).toBeEnabled();
  assert.ok(await page.locator('.sp-tableau').evaluate(el => el.getBoundingClientRect().width > 300));
  await page.click('#undo');
  await expect(page.locator('#moves')).toHaveText('2');
  await expect(page.locator('#stock-label')).toHaveText('5 lượt chia còn lại');
  await page.close();
});

test('Home New game confirms before replacing an active replay', async () => {
  const page = await open();
  await page.keyboard.press('d'); await expect(page.locator('#moves')).toHaveText('1');
  await page.click('#new-game');
  const before = await saved(page);
  await page.click('#home-new-game');
  await page.click('#apply-difficulty');
  await expect(page.locator('#confirm-dialog')).toBeVisible();
  await page.locator('#confirm-dialog .dialog-actions button[value="cancel"]').click();
  await expect(page.locator('#home-screen')).toBeVisible();
  assert.deepEqual((await saved(page)).replay, before.replay);
  await page.click('#home-new-game');
  await page.click('#apply-difficulty');
  await page.locator('#confirm-dialog button[value="confirm"]').click();
  await expect(page.locator('.shell')).toBeVisible();
  await expect(page.locator('#moves')).toHaveText('0');
  await expect.poll(async () => (await saved(page)).replay.seed).not.toBe(before.replay.seed);
  await page.close();
});

test('Daily and challenge cards work, tabs and short screens stay accessible', async () => {
  const page = await open();
  await page.click('#new-game');
  await page.click('[data-home-tab="daily"]');
  await expect(page.locator('#home-daily-panel')).toBeVisible();
  await page.click('#play-daily');
  await expect(page.locator('.shell')).toBeVisible();
  await expect(page.locator('#new-game')).toBeEnabled();
  await expect.poll(async () => (await saved(page)).replay.suits).toBe(1);
  const seed = (await saved(page)).replay.seed;
  await page.click('#new-game'); await page.click('#home-daily');
  await expect.poll(async () => (await saved(page)).replay.seed).toBe(seed);
  await page.click('#new-game'); await page.click('#home-challenge');
  await expect(page.locator('[data-level="hell"]')).toHaveAttribute('aria-pressed','true');
  await page.locator('#settings-dialog .close').click();
  await page.click('[data-home-tab="profile"]');
  await expect(page.locator('#home-profile-panel')).toBeVisible();
  await page.click('[data-home-tab="main"]');
  for (const viewport of [{width:320,height:568},{width:844,height:390}]) {
    await page.setViewportSize(viewport);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
    await expect(page.locator('#home-new-game')).toBeInViewport();
    await expect(page.locator('.home-nav')).toBeInViewport();
  }
  await page.close();
});

test('All twelve J/Q/K portraits decode and remain available offline', async () => {
  const page = await open();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.evaluate(async () => {
    const prefix = document.querySelector('meta[name="spider-build"]').content;
    const {cardArt, prepareCardArt} = await import(`/builds/${prefix}/art.js`);
    await prepareCardArt();
    const panel = document.createElement('div'); panel.id='portrait-preview';
    panel.style='position:fixed;inset:0;background:white;z-index:20000;display:grid;grid-template-columns:repeat(3,1fr);overflow:auto;color:black';
    for (let suit=0;suit<4;suit++) for(let rank=10;rank<13;rank++) {
      const card=document.createElement('div');card.innerHTML=cardArt(suit*13+rank);panel.append(card);
    }
    document.body.append(panel);
    await navigator.serviceWorker.ready;
  });
  await expect(page.locator('#portrait-preview image')).toHaveCount(12);
  if (process.env.UI_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.UI_SCREENSHOT_DIR}/court-cards.png`});
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForFunction(() => !document.body.hasAttribute('aria-busy'));
  assert.equal(errors.length,0);
  await expect(page.locator('#home-screen')).toBeVisible();
  if (process.env.UI_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.UI_SCREENSHOT_DIR}/home.png`});
  await page.close();
});


test('Journey starts at stage 1, reload opens Home and Continue preserves replay and score', async () => {
  const page = await open();
  await page.click('#new-game');
  await page.click('#home-journey');
  await expect(page.locator('#stage')).toHaveText('1');
  await expect(page.locator('#score')).toHaveText('0');
  await page.keyboard.press('d');
  await expect(page.locator('#moves')).toHaveText('1');
  await page.click('#new-game');
  const before = await saved(page);
  assert.equal(before.journey.mode, 'journey');
  await page.reload();
  await expect(page.locator('#home-screen')).toBeVisible();
  await expect(page.locator('.shell')).toBeHidden();
  await page.click('#continue-game');
  await expect(page.locator('#stage')).toHaveText('1');
  await expect(page.locator('#moves')).toHaveText('1');
  assert.deepEqual((await saved(page)).replay, before.replay);
  await page.click('#new-game');
  await page.click('#home-journey');
  await page.locator('#confirm-dialog button[value="confirm"]').click();
  await expect(page.locator('#stage')).toHaveText('1');
  await expect(page.locator('#moves')).toHaveText('0');
  await expect(page.locator('#score')).toHaveText('0');
  await page.close();
});

test('Won Journey restores at Home, advances once with cumulative score and blocks undo', async () => {
  const { decodeProof } = await import('../scripts/build-ranked-deals.mjs');
  const { createSpider } = await import('../src/spider-core.js');
  const catalog = JSON.parse(await readFile(resolve(root, 'data/spider-ranked-deals.json'), 'utf8'));
  const deal = catalog.deals.find(deal => deal.suits === 1);
  const core = await createSpider({ seed: deal.seed, suits: 1 });
  for (const action of decodeProof(deal.path)) {
    if (action.type === 'deal') core.deal(); else core.move(action.from, action.to, action.count);
  }
  assert.equal(core.state().status, 'won');
  const record = { schema:2, replay:core.replay(), elapsed:120, journey:{mode:'journey', stage:4, bank:900, lost:false}, winRecorded:true };
  const page = await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  await page.addInitScript(record => localStorage.setItem('spider-club-game-v1', JSON.stringify(record)), record);
  await page.goto(origin);
  await expect(page.locator('#home-screen')).toBeVisible();
  await expect(page.locator('#win-dialog')).not.toBeVisible();
  await page.click('#continue-game');
  await expect(page.locator('#win-new')).toHaveText('Tiếp tục Stage 5 →');
  await expect(page.locator('#undo')).toBeDisabled();
  const total = Math.max(0,900 + core.state().score - 500);
  await page.click('#win-new');
  await expect(page.locator('#stage')).toHaveText('5');
  await expect(page.locator('#score')).toHaveText(total.toLocaleString('vi-VN'));
  await expect(page.locator('#moves')).toHaveText('0');
  assert.equal((await saved(page)).journey.bank, total);
  await page.close();
});

test('Blocked Journey resets stage and score, survives relaunch, and restarts at stage 1', async () => {
  const { createSpider } = await import('../src/spider-core.js');
  const core = await createSpider({ seed:4, suits:1 });
  for (let step=0;step<46;step++) {
    const hint=core.hints()[0];
    if(hint.type==='deal') core.deal(); else core.move(hint.from,hint.to,hint.count);
  }
  assert.equal(core.state().isBlocked,true);
  const record={schema:2,replay:core.replay(),elapsed:200,journey:{mode:'journey',stage:8,bank:2500,lost:false}};
  const page=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'reduce'});
  await page.addInitScript(record => {
    if (!localStorage.getItem('spider-club-game-v1')) localStorage.setItem('spider-club-game-v1',JSON.stringify(record));
  },record);
  await page.goto(origin);
  await expect(page.locator('#home-screen')).toBeVisible();
  await page.click('#continue-game');
  await expect(page.locator('#loss-dialog')).toBeVisible();
  await expect(page.locator('#score')).toHaveText('0');
  await expect(page.locator('#stage')).toHaveText('1');
  await expect(page.locator('#undo')).toBeDisabled();
  await page.click('#loss-home');
  const stored=await saved(page);
  assert.equal(stored.journey.bank,0);
  assert.equal(stored.journey.lost,true);
  await page.evaluate(()=>sessionStorage.clear());
  await page.reload();
  await expect(page.locator('#home-screen')).toBeVisible();
  await page.click('#continue-game');
  await expect(page.locator('#loss-dialog')).toBeVisible();
  await page.click('#loss-restart');
  await expect(page.locator('#loss-dialog')).not.toBeVisible();
  await expect(page.locator('#stage')).toHaveText('1');
  await expect(page.locator('#score')).toHaveText('0');
  await expect(page.locator('#moves')).toHaveText('0');
  await page.close();
});

test('Touch navigation has no persistent button ring; keyboard focus and shared dialog theme remain visible', async () => {
  const page = await open();
  await expect(page.locator('.shell')).toBeFocused();
  const header = await page.locator('.header').boundingBox();
  const back = await page.locator('#new-game').boundingBox();
  const actions = await page.locator('.header-actions').boundingBox();
  assert(back.x + back.width < actions.x, 'header controls must stay on opposite sides');
  assert(actions.y + actions.height <= header.y + header.height + 1, 'actions must fit inside the header');
  assert.equal(await page.locator('#new-game').evaluate(el => getComputedStyle(el).outlineStyle), 'none');
  await page.keyboard.press('Tab');
  await expect(page.locator('#new-game')).toBeFocused();
  assert.equal(await page.locator('#new-game').evaluate(el => getComputedStyle(el).outlineStyle), 'solid');
  await page.tap('#new-game');
  await expect(page.locator('#home-screen')).toBeFocused();
  await page.tap('#continue-game');
  await expect(page.locator('.shell')).toBeFocused();
  assert.equal(await page.locator('#new-game').evaluate(el => getComputedStyle(el).outlineStyle), 'none');
  for (const button of ['#table-settings', '#app-info']) {
    await page.tap(button);
    const theme = await page.locator('dialog[open]').evaluate(el => ({
      surface: getComputedStyle(el).backgroundColor,
      heading: getComputedStyle(el.querySelector('h2')).fontFamily,
      paper: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(),
    }));
    assert.equal(theme.surface, 'rgb(244, 234, 244)');
    assert.equal(theme.paper, '#f4eaf4');
    assert.match(theme.heading, /Arial/);
    await page.locator('dialog[open] .close').click();
  }
  await page.close();
});


test('Mobile hints are Vietnamese, fit the notice and keep toolbar icons centered', async () => {
  const page = await open();
  for (const viewport of [{width:390,height:844},{width:320,height:568},{width:844,height:390}]) {
    await page.setViewportSize(viewport);
    await page.click('#hint');
    await expect(page.locator('#notice')).toContainText('Chuyển');
    await expect(page.locator('#notice')).not.toContainText('Try ');
    const layout = await page.evaluate(() => {
      const notice = document.querySelector('#notice');
      return {
        fits: notice.scrollHeight <= notice.clientHeight,
        icons: [...document.querySelectorAll('.tools button')].map(button => {
          const disc = button.querySelector('.tool-disc').getBoundingClientRect();
          const label = button.querySelector('.tool-label').getBoundingClientRect();
          const svg = button.querySelector('svg').getBoundingClientRect();
          const center = rect => rect.x + rect.width / 2;
          return {disc:center(disc), label:center(label), svg:center(svg), row:innerHeight <= 600};
        }),
      };
    });
    assert.equal(layout.fits, true, 'all wrapped hint lines stay visible');
    for (const icon of layout.icons) {
      assert.ok(Math.abs(icon.disc - icon.svg) < 1);
      if (!icon.row) assert.ok(Math.abs(icon.disc - icon.label) < 1, 'disc and label share a center');
    }
  }
  await page.close();
});

test('Home information is an inline tab with shared settings and a persistent navigation bar', async () => {
  const page = await open();
  await page.click('#new-game');
  const before = await saved(page);
  for (const viewport of [{width:390,height:844},{width:320,height:568},{width:844,height:390}]) {
    await page.setViewportSize(viewport);
    for (const tab of ['main','daily','profile']) {
      await page.click(`[data-home-tab="${tab}"]`);
      if (tab === 'profile') {
        // The profile content must reserve its full height above navigation,
        // including on short landscape screens. Use a real pointer click.
        await page.click('#home-about');
      } else await page.click('#home-app-info');
      await expect(page.locator('#home-app-info')).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('#home-app-info')).not.toHaveAttribute('aria-haspopup', 'dialog');
      await expect(page.locator('#home-info-panel')).toBeVisible();
      await expect(page.locator('#home-info-panel .app-details dd').first()).not.toBeEmpty();
      await expect(page.locator('#about-dialog')).not.toBeVisible();
      await expect(page.locator('.home-features')).toBeHidden();
      await expect(page.locator('.home-nav')).toBeInViewport();
      await page.locator('#check-updates').scrollIntoViewIfNeeded();
      await expect(page.locator('#check-updates')).toBeInViewport();
      await expect(page.locator('.home-nav')).toBeInViewport();
      assert.deepEqual((await saved(page)).replay, before.replay);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
  }
  await page.locator('#automatic-downloads').uncheck();
  await expect(page.locator('#automatic-updates')).toBeDisabled();
  await page.click('[data-home-tab="profile"]');
  await page.click('#home-about');
  await expect(page.locator('#home-info-panel')).toBeVisible();
  await expect(page.locator('#automatic-downloads')).not.toBeChecked();
  await page.click('[data-home-tab="main"]');
  await expect(page.locator('.home-features')).toBeVisible();
  await page.click('#continue-game');
  await page.click('#app-info');
  await expect(page.locator('#about-dialog #automatic-downloads')).not.toBeChecked();
  await expect(page.locator('#about-dialog #automatic-updates')).toBeDisabled();
  await page.locator('#about-dialog .close').click();
  await page.click('#new-game');
  await page.click('#home-app-info');
  await page.click('#help');
  await expect(page.locator('#help-dialog')).toBeVisible();
  await page.locator('#help-dialog .close').click();
  await expect(page.locator('#home-info-panel')).toBeVisible();
  await page.reload();
  await expect(page.locator('#home-screen')).toBeVisible();
  await page.click('#home-app-info');
  await expect(page.locator('#home-info-panel')).toBeVisible();
  await expect(page.locator('#automatic-downloads')).not.toBeChecked();
  await expect(page.locator('#about-dialog')).not.toBeVisible();
  await page.close();
});

test('Settings draft preserves the game; saving changed rules clears it and persists for all modes', async () => {
  const page = await open();
  await page.keyboard.press('d');
  await expect(page.locator('#moves')).toHaveText('1');
  await page.click('#new-game');
  const before = await saved(page);
  await page.click('[data-home-tab="settings"]');
  await expect(page.locator('#home-settings-panel')).toBeVisible();
  await expect(page.locator('#allow-empty-deal')).not.toBeChecked();
  await expect(page.locator('#save-game-settings')).toBeDisabled();
  await page.check('#allow-empty-deal');
  await page.uncheck('#allow-empty-deal');
  await expect(page.locator('#save-game-settings')).toBeDisabled();
  await page.check('#allow-empty-deal');
  await page.click('[data-home-tab="main"]');
  assert.deepEqual((await saved(page)).replay, before.replay);
  await page.click('[data-home-tab="settings"]');
  await expect(page.locator('#allow-empty-deal')).not.toBeChecked();
  await page.check('#allow-empty-deal');
  await page.click('#save-game-settings');
  await expect(page.locator('#game-settings-status')).toContainText('Đã lưu');
  assert.equal(await saved(page), null);
  assert.equal(await page.evaluate(() => localStorage.getItem('spider-club-game-v1')), null);
  // Simulate a stale tab copy; it must never resurrect the old-rule game.
  await page.evaluate(record => sessionStorage.setItem('spider-club-game-v1',JSON.stringify(record)),before);
  await page.reload();
  await expect(page.locator('#continue-game')).toBeDisabled();
  await page.click('[data-home-tab="settings"]');
  await expect(page.locator('#allow-empty-deal')).toBeChecked();
  for (const viewport of [{width:320,height:568},{width:844,height:390}]) {
    await page.setViewportSize(viewport);
    await page.locator('#save-game-settings').scrollIntoViewIfNeeded();
    await expect(page.locator('#save-game-settings')).toBeInViewport();
    await expect(page.locator('.home-nav')).toBeInViewport();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width);
  }
  await page.setViewportSize({width:390,height:844});
  await page.click('[data-home-tab="main"]');
  await page.click('#home-new-game'); await page.click('#apply-difficulty');
  await expect(page.locator('#new-game')).toBeEnabled();
  assert.equal((await saved(page)).replay.allowEmptyDeal, true);
  await page.click('#new-game'); await page.click('#home-daily');
  await expect(page.locator('#new-game')).toBeEnabled();
  assert.equal((await saved(page)).replay.allowEmptyDeal, true);
  await page.click('#new-game'); await page.click('#home-journey');
  await expect(page.locator('#new-game')).toBeEnabled();
  assert.equal((await saved(page)).replay.allowEmptyDeal, true);
  await page.keyboard.press('d'); await expect(page.locator('#moves')).toHaveText('1');
  await page.click('#new-game'); await page.click('[data-home-tab="settings"]');
  await page.uncheck('#allow-empty-deal'); await page.click('#save-game-settings');
  await page.click('[data-home-tab="main"]'); await page.click('#home-journey');
  await expect(page.locator('#stage')).toHaveText('1');
  await expect(page.locator('#moves')).toHaveText('0');
  assert.equal((await saved(page)).replay.allowEmptyDeal, false);
  await page.close();
});

test('Empty-column stock action, hints, undo and reload use the saved game rule', async () => {
  const { createSpider } = await import('../src/spider-core.js');
  const core = await createSpider({seed:1, suits:1, allowEmptyDeal:true});
  for (let i=0; i<400 && !core.state().columns.some(column => !column.length); i++) {
    const hint = core.hints()[0];
    if (hint.type === 'deal') core.deal(); else core.move(hint.from,hint.to,hint.count);
  }
  assert.ok(core.state().columns.some(column => !column.length));
  const moves = core.state().moves, stock = core.state().dealsLeft;
  const record = {schema:2, settingsRevision:'test-rules', replay:core.replay(), elapsed:10};
  const page = await browser.newPage({viewport:{width:390,height:844}, reducedMotion:'reduce'});
  await page.addInitScript(record => {
    if (!localStorage.getItem('spider-club-game-settings-v1')) {
      localStorage.setItem('spider-club-game-settings-v1',JSON.stringify({allowEmptyDeal:true,revision:'test-rules'}));
      localStorage.setItem('spider-club-game-v1',JSON.stringify(record));
    }
  },record);
  await page.goto(origin);
  await expect(page.locator('#continue-game')).toBeEnabled();
  await page.click('#continue-game');
  await page.click('.sp-stock');
  await expect(page.locator('#moves')).toHaveText(String(moves+1));
  await expect(page.locator('#stock-label')).toHaveText(`${stock-1} lượt chia còn lại`);
  await page.click('#undo');
  await expect(page.locator('#stock-label')).toHaveText(`${stock} lượt chia còn lại`);
  await page.reload(); await page.click('#continue-game');
  await page.keyboard.press('d');
  await expect(page.locator('#stock-label')).toHaveText(`${stock-1} lượt chia còn lại`);
  await page.close();
});

test('Leaving a journey for a free game warns before ending it', async () => {
  const page = await open();
  await page.click('#new-game');
  await page.click('#home-journey');
  await expect(page.locator('#stage-stat')).toBeVisible();
  await page.keyboard.press('d');
  await expect(page.locator('#moves')).toHaveText('1');
  await page.click('#table-settings');
  await expect(page.locator('#journey-warning')).toBeVisible();
  await expect(page.locator('#journey-warning')).toContainText('Stage 1');
  await page.click('#apply-difficulty');
  await expect(page.locator('#confirm-title')).toHaveText('Kết thúc Hành trình?');
  await page.locator('#confirm-dialog .dialog-actions button[value="cancel"]').click();
  await expect(page.locator('#stage-stat')).toBeVisible();
  await expect(page.locator('#moves')).toHaveText('1');
  await page.close();
});
