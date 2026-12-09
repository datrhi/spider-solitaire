// WebKit gesture events are a fallback for iOS standalone mode. Keep normal
// single-finger pointer events (card dragging) and dialog scrolling untouched.
for (const type of ['gesturestart', 'gesturechange']) {
  document.addEventListener(type, event => event.preventDefault(), { passive: false });
}

const splash = document.getElementById('splash');
const shell = document.querySelector('.shell');
const retry = document.getElementById('splash-retry');

retry.addEventListener('click', () => location.reload());

try {
  // Preloads let the inline splash paint without waiting for table CSS.
  // Attach handlers before activating the sheets, including cached responses.
  await Promise.all([...document.querySelectorAll('[data-app-style]')].map(link =>
    new Promise((resolve, reject) => {
      link.addEventListener('load', resolve, { once: true });
      link.addEventListener('error', () => reject(new Error(`Cannot load ${link.href}`)), { once: true });
      link.rel = 'stylesheet';
    })
  ));
  document.body.classList.add('app-styles-ready');
  await import('./app.js');
  shell.inert = !document.getElementById('home-screen').hidden;
  document.body.removeAttribute('aria-busy');
  splash.setAttribute('aria-hidden', 'true');
  splash.inert = true;
  if (splash.isConnected) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) {
      splash.remove();
    } else {
      splash.style.pointerEvents = 'none';
      const fade = splash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out' });
      fade.finished.then(() => splash.remove(), () => splash.remove());
    }
  }
} catch (error) {
  document.getElementById('splash-status').textContent = 'Chưa tải được bàn bài.';
  document.querySelector('.splash-orbit').hidden = true;
  retry.hidden = false;
  console.error(error);
}
