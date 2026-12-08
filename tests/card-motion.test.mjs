import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotionClock, cubicBezier } from '../src/card-motion.js';

function harness() {
  const queued = new Map(); let id = 0;
  const clock = createMotionClock({ requestFrame: callback => { queued.set(++id, callback); return id; }, cancelFrame: key => queued.delete(key) });
  return { clock, queued, step(time) { const callbacks = [...queued.values()]; queued.clear(); callbacks.forEach(callback => callback(time)); } };
}

test('slow card preparation cannot consume the start of a flight', async () => {
  const { clock, step } = harness(), samples = [];
  const motion = clock.animate({ duration: 200, update: progress => samples.push(progress) });
  step(800); // The first browser frame was delayed by layout/rasterization.
  assert.deepEqual(samples, [0], 'the first visible frame must still be the source');
  step(816); assert.equal(samples.at(-1), .08);
  step(900); assert.equal(samples.at(-1), .5);
  step(1000); await motion.finished; assert.equal(samples.at(-1), 1);
});

test('a dealt row shares one clock and keeps each card at the stock until its delay', async () => {
  const { clock, step, queued } = harness(), samples = [[], []];
  const motions = samples.map((values, i) => clock.animate({ duration: 200, delay: i * 42, update: value => values.push(value) }));
  assert.equal(queued.size, 1, 'one scheduled browser callback for all cards');
  step(1000); step(1016); step(1030);
  assert.deepEqual(samples[1], [0], 'a parked card must not rewrite its transform on every frame');
  assert.equal(samples[0].at(-1), .15); assert.equal(samples[1].at(-1), 0);
  step(1052); assert.equal(samples[1].at(-1), .05);
  step(1242); await Promise.all(motions.map(motion => motion.finished)); assert.equal(queued.size, 0);
});

test('interrupting a flight preserves its sampled position for the replacement', async () => {
  const { clock, step, queued } = harness(); let position = 0;
  const first = clock.animate({ duration: 200, update: value => { position = value * 100; } });
  const canceled = assert.rejects(first.finished, { name: 'AbortError' });
  step(0); step(80); assert.equal(position, 40);
  first.cancel(); await canceled; assert.equal(position, 40); assert.equal(queued.size, 0);
  const source = position;
  const second = clock.animate({ duration: 100, update: value => { position = source + (10 - source) * value; } });
  step(500); assert.equal(position, 40);
  step(550); assert.equal(position, 25);
  step(600); await second.finished; assert.equal(position, 10);
});

test('finishing and destroying motion release queued frames and settle their promises', async () => {
  const { clock, queued } = harness(); let position = 0;
  const first = clock.animate({ duration: 200, delay: 100, update: value => { position = value; } });
  clock.finishAll(); await first.finished; assert.equal(position, 1); assert.equal(queued.size, 0);
  const second = clock.animate({ duration: 200, update() {} });
  const canceled = assert.rejects(second.finished, { name: 'AbortError' });
  clock.destroy(); await canceled; assert.equal(queued.size, 0);
});

test('frame easing matches CSS endpoints, linear timing, and snap overshoot', () => {
  const linear = cubicBezier(0, 0, 1, 1), snap = cubicBezier(.3, 1.35, .55, 1);
  assert.equal(snap(0), 0); assert.equal(snap(1), 1);
  for (const value of [.1, .25, .5, .75, .9]) assert.ok(Math.abs(linear(value) - value) < .00002);
  assert.ok(snap(.7) > 1, 'snap-back keeps the original spring');
});
