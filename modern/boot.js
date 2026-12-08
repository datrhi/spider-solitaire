const splash = document.getElementById('splash');
const shell = document.querySelector('.shell');
const retry = document.getElementById('splash-retry');

retry.addEventListener('click', () => location.reload());

try {
  await import('./app.js');
  shell.inert = false;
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
