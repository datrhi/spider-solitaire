// Android and desktop browsers use Web Animations for compositor-driven transforms.
export const nativeMotion = {
  name: 'native',
  move(el, start, end, timing) {
    el.style.transform = `translate(${end.x}px, ${end.y}px)`;
    const transform = point => `translate3d(${point.x}px, ${point.y}px, 0)`;
    return el.animate([{ transform: transform(start) }, { transform: transform(end) }], timing);
  },
  flip(face, delay, turn) {
    const full = { transform: 'translateZ(0) scaleX(1)' };
    const edge = { transform: 'translateZ(0) scaleX(0.02)' };
    let current = face.animate([full, edge], { delay, duration: 85, easing: 'cubic-bezier(.55,0,1,.45)', fill: 'forwards' });
    let skipped = false, canceled = false;
    return {
      finished: current.finished.then(() => {
        if (canceled) return;
        turn();
        current.cancel();
        if (skipped) return;
        current = face.animate([edge, full], { duration: 110, easing: 'cubic-bezier(0,.55,.45,1)' });
        return current.finished;
      }),
      finish() { skipped = true; current.finish(); },
      cancel() { canceled = true; current.cancel(); },
    };
  },
  shake(face) {
    return face.animate([0, -4, 4, -2, 0].map(x => ({ transform: `translate3d(${x}px, 0, 0)` })),
      { duration: 260, easing: 'ease-in-out' });
  },
};
