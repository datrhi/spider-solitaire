// Hand the loading cards to the table only after choosing the final game state.
export async function revealStartup(game, { resumed }) {
  const splash = document.getElementById('splash');
  const cards = [...document.querySelectorAll('.splash-orbit-card')];
  const reduced = game.table.reducedMotion || document.hidden;

  for (const card of cards) {
    for (const animation of card.getAnimations()) animation.pause();
  }
  const origins = cards.map(card => card.getBoundingClientRect());
  const stock = document.querySelector('.sp-stock');
  const felt = document.querySelector('.sp-felt');

  if (resumed) {
    const board = document.querySelector('.board-wrap');
    board.classList.add('startup-reveal');
    splash?.remove();
    try {
      await game.opening({ resume: true, origins: reduced ? null : origins });
    } finally {
      board.classList.remove('startup-reveal');
    }
    return;
  }

  await game.prepareOpeningStock();
  const target = stock.getBoundingClientRect();
  felt.classList.add('sp-startup-stock');
  const flights = [];
  try {
    for (const [index, card] of cards.entries()) {
      const source = origins[index];
      card.className = 'startup-card';
      Object.assign(card.style, {
        position: 'fixed',
        left: `${source.left}px`,
        top: `${source.top}px`,
        width: `${target.width}px`,
        height: `${target.height}px`,
        zIndex: '10001',
        pointerEvents: 'none',
        transformOrigin: 'top left',
      });
      document.body.append(card);
      if (reduced) continue;
      const flight = card.animate([
        { transform: `translate3d(0,0,0) scale(${source.width / target.width})` },
        { transform: `translate3d(${target.left - source.left}px,${target.top - source.top}px,0) scale(1)` },
      ], { duration: 420, delay: index * 12, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'both' });
      // Settle a backgrounded launch without waiting for its animation timeline.
      flights.push(flight);
    }
    splash?.remove();
    const finishHidden = () => {
      if (document.hidden) for (const flight of flights) flight.finish();
    };
    document.addEventListener('visibilitychange', finishHidden);
    try {
      await Promise.all(flights.map(flight => flight.finished.catch(() => {})));
    } finally {
      document.removeEventListener('visibilitychange', finishHidden);
    }
  } finally {
    for (const flight of flights) flight.cancel();
    for (const card of cards) card.remove();
    felt.classList.remove('sp-startup-stock');
  }
  await game.opening();
}
