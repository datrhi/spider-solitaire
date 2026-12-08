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
  settle(true); await applying; await flush();
  assert.equal(activations, 1); assert.equal(reloads, 1);
  serviceWorker.dispatchEvent(new Event('controllerchange')); await pwa.apply(); assert.equal(reloads, 1);
  assert.deepEqual(JSON.parse(storage.getItem('spider-club-update')).intent, { type: 'new', suits: 4, level: 'hell' });
});
