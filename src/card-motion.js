// One frame clock for the table. The first delivered frame is time zero, so
// preparing card markup/layout cannot consume the beginning of a flight.
export function createMotionClock({ requestFrame = callback => requestAnimationFrame(callback), cancelFrame = id => cancelAnimationFrame(id) } = {}) {
  const active = new Set();
  let frame = null;
  function schedule() {
    if (frame === null && active.size) frame = requestFrame(tick);
  }
  function unschedule() {
    if (!active.size && frame !== null) { cancelFrame(frame); frame = null; }
  }
  function tick(time) {
    frame = null;
    for (const motion of [...active]) motion.tick(time);
    schedule();
  }
  function animate({ duration, delay = 0, ease = value => value, update }) {
    if (!Number.isFinite(duration) || duration < 0 || !Number.isFinite(delay) || delay < 0) throw new RangeError('Invalid card animation timing');
    let started = null, resolve, reject, state = 'running';
    const finished = new Promise((yes, no) => { resolve = yes; reject = no; });
    function remove() { active.delete(motion); unschedule(); }
    const motion = {
      finished,
      get playState() { return state; },
      tick(time) {
        if (state !== 'running') return;
        started ??= time;
        const elapsed = time - started - delay;
        // animate() already painted the source. Waiting cards need no style writes.
        if (elapsed < 0 || (elapsed === 0 && duration > 0)) return;
        const progress = duration ? Math.min(1, elapsed / duration) : 1;
        update(ease(progress), progress);
        if (progress === 1) { state = 'finished'; remove(); resolve(); }
      },
      finish() {
        if (state !== 'running') return;
        update(1, 1); state = 'finished'; remove(); resolve();
      },
      cancel() {
        if (state !== 'running') return;
        state = 'idle'; remove();
        const error = new Error('Card animation canceled'); error.name = 'AbortError'; reject(error);
      },
    };
    update(0, 0);
    active.add(motion); schedule();
    return motion;
  }
  return {
    animate,
    finishAll() { for (const motion of [...active]) motion.finish(); },
    destroy() { for (const motion of [...active]) motion.cancel(); },
  };
}

// Match the CSS curves used by the native driver, including snap-back overshoot.
export function cubicBezier(x1, y1, x2, y2) {
  const value = (t, a, b) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3;
  return progress => {
    if (progress <= 0 || progress >= 1) return progress;
    let low = 0, high = 1, t = progress;
    for (let i = 0; i < 14; i++) {
      const x = value(t, x1, x2);
      if (Math.abs(x - progress) < 0.00001) break;
      if (x < progress) low = t; else high = t;
      t = (low + high) / 2;
    }
    return value(t, y1, y2);
  };
}
