import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPWA } from '../modern/pwa.js';
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
test('About badge, failed persistence, animation wait, activation and external controller changes never cause unintended reloads', async t => {
  const elements = new Map();
  const element = id => { if (!elements.has(id)) elements.set(id, Object.assign(new EventTarget(), { hidden: false, textContent: '' })); return elements.get(id); };
  const document = Object.assign(new EventTarget(), { hidden: false, documentElement: { lang: 'en' }, getElementById: element,
    querySelector: selector => ({ content: selector.includes('spider-build') ? '111111111111' : '0.1.0' }) });
  const window = new EventTarget(), serviceWorker = new EventTarget();
  let reloads = 0, activations = 0, settle, allowSave = false;
  const locks = [], entries = new Map();
  const storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value), removeItem: key => entries.delete(key) };
  class Channel {
    constructor() {
      this.port1 = { close() {} };
      this.port2 = { postMessage: data => queueMicrotask(() => this.port1.onmessage?.({ data })) };
    }
  }
  const registration = Object.assign(new EventTarget(), { async update() {} });
  class Worker extends EventTarget {
    constructor(build, state) { super(); this.build = build; this.state = state; }
    postMessage(data, ports = []) {
      if (data.type === 'ACTIVATE') {
        activations++;
        ports[0].postMessage({ ok: true });
        queueMicrotask(() => { this.state = 'activated'; registration.active = this; registration.waiting = null; this.dispatchEvent(new Event('statechange')); serviceWorker.dispatchEvent(new Event('controllerchange')); });
      } else if (data.type !== 'CLEANUP') ports[0].postMessage({ build: this.build, version: '0.2.0', ready: true });
    }
  }
  registration.active = new Worker('111111111111', 'activated');
  registration.waiting = new Worker('222222222222', 'installed');
  serviceWorker.controller = registration.active;
  serviceWorker.register = async () => registration;
  for (const [key, value] of Object.entries({ document, window, navigator: { serviceWorker, onLine: true }, isSecureContext: true,
    localStorage: storage, sessionStorage: storage, MessageChannel: Channel, location: { reload: () => { reloads++; } } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  t.mock.timers.enable({ apis: ['Date','setTimeout','setInterval'] });
  const pwa = createPWA({ policy: { startupDelay: 0 }, prepare: () => allowSave ? new Promise(resolve => { settle = resolve; }) : false, lock: value => locks.push(value) });
  t.mock.timers.tick(0); await flush();
  assert.equal(element('app-info-badge').hidden, false);
  assert.equal(element('app-info').ariaLabel, 'App information — Update available');
  assert.equal(element('update-status').textContent, 'A new version is ready');
  assert.equal(elements.has('update-notice'), false);
  await pwa.check({ manual: true });
  assert.equal(element('app-info-badge').hidden, false);
  assert.equal(element('about-update').hidden, false);
  serviceWorker.dispatchEvent(new Event('controllerchange')); await flush(); assert.equal(reloads, 0);
  assert.equal(await pwa.apply(), false); assert.equal(activations, 0); assert.equal(reloads, 0); assert.equal(locks.at(-1), false);
  assert.match(element('update-status').textContent, /could not be saved/);
  assert.equal(element('app-info-badge').hidden, false);
  assert.equal(element('about-update').disabled, false);
  allowSave = true;
  const applying = pwa.safeBoundary({ type: 'new', suits: 4, level: 'hell' }); await flush();
  assert.equal(await pwa.apply(), false); assert.equal(activations, 0); assert.equal(reloads, 0);
  // Preparing remains pending while the card movement/gesture is unsettled.
  settle(true); await flush();
  assert.equal(element('update-feedback-title').textContent, 'Updating automatically');
  assert.equal(element('update-progress').value, 3);
  assert.equal(reloads, 0);
  t.mock.timers.tick(1200); await applying; await flush();
  assert.equal(activations, 1); assert.equal(reloads, 1);
  serviceWorker.dispatchEvent(new Event('controllerchange')); await pwa.apply(); assert.equal(reloads, 1);
  assert.deepEqual(JSON.parse(storage.getItem('spider-club-update')).intent, { type: 'new', suits: 4, level: 'hell' });
});

async function preferenceFixture(t, { stored = 'false', canOpenUpdate = () => true, updated = false, failStorage = false, previousBuild = null, prepare } = {}) {
  const elements = new Map(), entries = new Map([['spider-club-automatic-updates', stored], ['spider-club-last-seen-build', previousBuild]]);
  const element = id => {
    if (!elements.has(id)) elements.set(id, Object.assign(new EventTarget(), { hidden: true, textContent: '' }));
    return elements.get(id);
  };
  const document = Object.assign(new EventTarget(), { hidden: false, documentElement: { lang: 'en' }, getElementById: element,
    querySelector: selector => ({ content: selector.includes('spider-build') ? '111111111111' : '0.2.0' }) });
  const window = new EventTarget(), serviceWorker = new EventTarget();
  const registration = Object.assign(new EventTarget(), { async update() {} });
  let reloads = 0, activations = 0, saves = 0;
  class Channel {
    constructor() { this.port1 = { close() {} }; this.port2 = { postMessage: data => queueMicrotask(() => this.port1.onmessage?.({ data })) }; }
  }
  const worker = Object.assign(new EventTarget(), { state: 'installed', postMessage(data, ports = []) {
    if (data.type === 'ACTIVATE') {
      activations++; this.state = 'activated'; registration.active = this; registration.waiting = null;
      ports[0].postMessage({ ok: true }); this.dispatchEvent(new Event('statechange'));
    } else if (ports[0]) ports[0].postMessage({ build: '222222222222', version: '0.2.0', ready: true });
  } });
  registration.waiting = worker;
  serviceWorker.register = async () => registration;
  const storage = { getItem: key => entries.get(key) ?? null, setItem(key, value) { if (failStorage) throw Error('quota'); entries.set(key, value); }, removeItem: key => entries.delete(key) };
  for (const [key, value] of Object.entries({ document, window, navigator: { serviceWorker, onLine: true }, isSecureContext: true,
    localStorage: storage, sessionStorage: storage, MessageChannel: Channel, location: { reload: () => { reloads++; } } })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  t.mock.timers.enable({ apis: ['Date','setTimeout','setInterval'] });
  const pwa = createPWA({ updated, canOpenUpdate, policy: { startupDelay: 0 }, prepare: () => { saves++; return prepare ? prepare() : true; } });
  t.mock.timers.tick(0); await flush();
  return { pwa, element, entries, window, get reloads() { return reloads; }, get activations() { return activations; }, get saves() { return saves; } };
}

test('stored off preference prevents reopening, winning and new-game auto application but allows manual apply', async t => {
  const fixture = await preferenceFixture(t);
  assert.equal(fixture.pwa.automatic, false);
  assert.equal(fixture.element('automatic-updates').checked, false);
  assert.equal(fixture.activations, 0);
  assert.equal(await fixture.pwa.safeBoundary(), false);
  assert.equal(await fixture.pwa.safeBoundary({ type: 'new', suits: 1, level: 'hell' }), false);
  assert.equal(fixture.saves, 0);
  assert.equal(fixture.element('app-info-badge').hidden, false);
  assert.equal(fixture.element('update-feedback').hidden, true);
  const applying = fixture.pwa.apply(); await flush();
  assert.equal(fixture.element('update-feedback-title').textContent, 'Updating the application');
  assert.equal(fixture.element('update-progress').value, 3);
  assert.equal(fixture.reloads, 0);
  t.mock.timers.tick(1200); await applying;
  assert.equal(fixture.reloads, 1);
});

test('changing the switch persists without interrupting play; the next safe boundary shows automatic progress', async t => {
  const fixture = await preferenceFixture(t);
  const toggle = fixture.element('automatic-updates');
  toggle.checked = true; toggle.onchange();
  assert.equal(fixture.entries.get('spider-club-automatic-updates'), 'true');
  assert.equal(fixture.pwa.automatic, true);
  assert.equal(fixture.activations, 0);
  const applying = fixture.pwa.safeBoundary(); await flush();
  assert.equal(fixture.element('update-feedback-title').textContent, 'Updating automatically');
  assert.equal(toggle.disabled, true);
  t.mock.timers.tick(1200); await applying;
  assert.equal(fixture.reloads, 1);
});

test('automatic updates remain enabled by default and announce reopening activation', async t => {
  const fixture = await preferenceFixture(t, { stored: null });
  assert.equal(fixture.pwa.automatic, true);
  assert.equal(fixture.element('update-feedback-title').textContent, 'Updating automatically');
  assert.equal(fixture.activations, 1);
  t.mock.timers.tick(1200); await flush();
  assert.equal(fixture.reloads, 1);
});

test('failed preference persistence restores the switch and reports the error', async t => {
  const fixture = await preferenceFixture(t, { failStorage: true });
  const toggle = fixture.element('automatic-updates'); toggle.checked = true; toggle.onchange();
  assert.equal(toggle.checked, false);
  assert.equal(fixture.pwa.automatic, false);
  assert.match(fixture.element('update-status').textContent, /Could not save/);
});

test('preferences sync across tabs and a completed update announces its running version once', async t => {
  const fixture = await preferenceFixture(t, { updated: true });
  assert.equal(fixture.element('update-feedback-title').textContent, 'Application updated');
  assert.match(fixture.element('update-feedback-detail').textContent, /v0.2.0/);
  assert.equal(fixture.element('update-progress').hidden, true);
  const event = Object.assign(new Event('storage'), { key: 'spider-club-automatic-updates', newValue: 'true' });
  fixture.window.dispatchEvent(event);
  assert.equal(fixture.pwa.automatic, true);
  assert.equal(fixture.element('automatic-updates').checked, true);
  assert.equal(fixture.activations, 0);
  t.mock.timers.tick(6000); await flush();
  assert.equal(fixture.element('update-feedback').hidden, true);
});


test('closing all clients and later loading another build also announces the new version', async t => {
  const fixture = await preferenceFixture(t, { previousBuild: '000000000000' });
  assert.equal(fixture.element('update-feedback-title').textContent, 'Application updated');
  assert.equal(fixture.entries.get('spider-club-last-seen-build'), '111111111111');
  assert.equal(fixture.activations, 0);
});

test('another tab disabling automatic updates while a gesture settles cancels application safely', async t => {
  let settle;
  const fixture = await preferenceFixture(t, { stored: 'true', canOpenUpdate: () => false,
    prepare: () => new Promise(resolve => { settle = resolve; }) });
  const applying = fixture.pwa.safeBoundary(); await flush();
  assert.equal(fixture.element('update-progress').value, 1);
  fixture.window.dispatchEvent(Object.assign(new Event('storage'), { key: 'spider-club-automatic-updates', newValue: 'false' }));
  settle(true); assert.equal(await applying, false);
  assert.equal(fixture.activations, 0);
  assert.equal(fixture.reloads, 0);
  assert.equal(fixture.element('automatic-updates').disabled, false);
  assert.equal(fixture.element('app-info-badge').hidden, false);
});
