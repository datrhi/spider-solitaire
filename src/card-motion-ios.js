import { createMotionClock, cubicBezier } from './card-motion.js';

const curves = new Map();

function easing(curve) {
  if (!curves.has(curve)) {
    const points = curve.slice('cubic-bezier('.length, -1).split(',').map(Number);
    curves.set(curve, cubicBezier(...points));
  }
  return curves.get(curve);
}

const flipOut = cubicBezier(.55, 0, 1, .45);
const flipIn = cubicBezier(0, .55, .45, 1);
const shakeEase = cubicBezier(.42, 0, .58, 1);

export function createIOSMotion(clock = createMotionClock()) {
  return {
    name: 'frame',
    move(el, start, end, timing) {
      const dx = end.x - start.x, dy = end.y - start.y;
      return clock.animate({
        duration: timing.duration, delay: timing.delay, ease: easing(timing.easing),
        update(progress) {
          // Stage the visible layer at the source before its first moving frame.
          el.style.transform = `translate3d(${start.x + dx * progress}px, ${start.y + dy * progress}px, 0)`;
        },
      });
    },
    flip(face, delay, turn) {
      let turned = false;
      return clock.animate({
        duration: 195, delay,
        update(progress) {
          if (progress === 0) return;
          const time = progress * 195;
          if (time >= 85 && !turned) { turned = true; turn(); }
          const scale = time < 85 ? 1 - .98 * flipOut(time / 85) : .02 + .98 * flipIn((time - 85) / 110);
          face.style.transform = `translateZ(0) scaleX(${scale})`;
        },
      });
    },
    shake(face) {
      const offsets = [0, -4, 4, -2, 0];
      return clock.animate({
        duration: 260, ease: shakeEase,
        update(progress) {
          const part = Math.min(3, Math.floor(progress * 4));
          const x = offsets[part] + (offsets[part + 1] - offsets[part]) * (progress * 4 - part);
          face.style.transform = `translate3d(${x}px, 0, 0)`;
        },
      });
    },
  };
}
