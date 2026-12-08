export const DEFAULT_UPDATE_POLICY = Object.freeze({ interval: 5 * 60_000, throttle: 30_000, startupDelay: 1500, automatic: true });
export const MESSAGES = {
  vi: {
    ready: 'Phiên bản mới đã sẵn sàng', detail: 'Ván bài của bạn sẽ được giữ nguyên.', later: 'Để sau', now: 'Cập nhật ngay',
    checking: 'Đang kiểm tra cập nhật…', latest: 'Bạn đang sử dụng phiên bản mới nhất.',
    offline: 'Không có kết nối Internet.', error: 'Không thể kiểm tra cập nhật. Vui lòng thử lại.',
    check: 'Kiểm tra cập nhật', available: 'Phiên bản có sẵn',
    blocked: 'Hãy đóng các tab Spider Club cũ khác rồi thử lại.', saving: 'Chưa lưu được ván bài. Vui lòng thử lại.',
  },
  en: {
    ready: 'A new version is ready', detail: 'Your current game will be preserved.', later: 'Later', now: 'Update now',
    checking: 'Checking for updates…', latest: 'You are using the latest version.', offline: 'No Internet connection.',
    error: 'Unable to check for updates. Please try again.', check: 'Check for updates', available: 'Available version',
    blocked: 'Close other older Spider Club tabs and try again.', saving: 'Your game could not be saved. Please try again.',
  },
};
function message(worker, data, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => { channel.port1.close(); reject(new Error('Worker message timeout')); }, timeout);
    channel.port1.onmessage = event => { clearTimeout(timer); channel.port1.close(); resolve(event.data); };
    worker.postMessage(data, [channel.port2]);
  });
}
export function createPWA({ prepare, lock, onError, canOpenUpdate = () => false, policy = {},
  language = document.documentElement.lang } = {}) {
  const config = { ...DEFAULT_UPDATE_POLICY, ...policy };
  const text = MESSAGES[language?.startsWith('en') ? 'en' : 'vi'];
  const build = document.querySelector('meta[name="spider-build"]')?.content;
  const currentVersion = document.querySelector('meta[name="spider-version"]')?.content;
  const $ = id => document.getElementById(id);
  let registration, pending, checking, starting, lastCheck = -Infinity, timer, applying = false, reloadStarted = false;
  let status = 'latest', dismissed = '', opening = true;
  try { dismissed = localStorage.getItem('spider-club-dismissed-build') || ''; } catch {}
  const showStatus = value => { status = value; $('update-status').textContent = text[value] || value; };
  for (const [id, key] of [['update-title','ready'],['update-detail','detail'],['update-later','later'],['update-now','now'],['check-updates','check'],['about-update','now']]) $(id).textContent = text[key];
  function renderPending(updateStatus = true) {
    $('about-update').hidden = !pending;
    $('update-notice').hidden = !pending || pending.build === dismissed || applying;
    $('available-version').textContent = pending ? `${text.available}: v${pending.version} (${pending.build})` : '';
    if (pending && updateStatus) showStatus('ready');
  }
  async function hello(worker) {
    if (worker) return message(worker, { type: 'HELLO', build });
  }
  async function inspectWaiting(autoOpen = false) {
    const worker = registration?.waiting;
    if (!worker) return;
    try {
      const info = await hello(worker);
      if (!info.ready || registration.waiting !== worker) return;
      pending = { ...info, worker };
      renderPending();
      if (autoOpen && config.automatic && canOpenUpdate()) void apply();
    } catch { /* Worker may have been replaced by a subsequent deployment. */ }
  }
  async function check({ manual = false } = {}) {
    if (!registration) return start();
    if (checking) return checking;
    if (!manual && Date.now() - lastCheck < config.throttle) return;
    if (navigator.onLine === false) { showStatus('offline'); return; }
    lastCheck = Date.now(); showStatus('checking');
    checking = (async () => {
      try {
        await registration.update();
        await inspectWaiting();
        if (!pending && !registration.installing) showStatus('latest');
      } catch { showStatus(navigator.onLine === false ? 'offline' : 'error'); }
      finally { checking = null; }
    })();
    return checking;
  }
  function visibleCheck() {
    clearInterval(timer);
    if (document.hidden) return;
    void check();
    timer = setInterval(() => { if (!document.hidden) void check(); }, config.interval);
  }
  function reloadOnce() {
    if (reloadStarted) return;
    // A document only reloads for an explicit apply transaction, never just because
    // another client changed the controller. Immutable URLs keep that client working.
    reloadStarted = true;
    location.reload();
  }
  async function apply(intent = null) {
    if (!pending || applying) return false;
    applying = true; renderPending();
    const target = pending;
    let prepared = false;
    let cancelActivationWait = () => {};
    try {
      // Wait for table animations/gestures, then synchronously freeze input and save.
      prepared = await prepare(intent);
      if (!prepared) { showStatus(text.saving); onError?.(text.saving); return false; }
      // Record the transaction per tab. A failed/stale activation is never retried
      // automatically after a reload, preventing loops on a broken registration.
      sessionStorage.setItem('spider-club-update', JSON.stringify({ build: target.build, from: build, intent }));
      const worker = target.worker;
      const activated = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => { worker.removeEventListener('statechange', changed); reject(new Error('Activation timeout')); }, 15000);
        cancelActivationWait = () => { clearTimeout(timeout); worker.removeEventListener('statechange', changed); };
        function changed() {
          if (worker.state === 'activated' || worker.state === 'redundant') {
            clearTimeout(timeout); worker.removeEventListener('statechange', changed);
            worker.state === 'activated' ? resolve() : reject(new Error('Update replaced'));
          }
        }
        worker.addEventListener('statechange', changed); changed();
      });
      // Always handle activation rejection, including when ACTIVATE is declined.
      activated.catch(() => {});
      if (worker.state !== 'activated') {
        const response = await message(worker, { type: 'ACTIVATE' });
        if (!response.ok) { showStatus(text.blocked); onError?.(text.blocked); return false; }
      }
      await activated;
      const active = await message(registration.active, { type: 'INFO' });
      if (!active.ready) throw new Error('Active cache unavailable');
      sessionStorage.setItem('spider-club-update', JSON.stringify({ build: active.build, from: build, intent }));
      reloadOnce(); return true;
    } catch { showStatus('error'); return false; }
    finally {
      if (!reloadStarted) {
        try { sessionStorage.removeItem('spider-club-update'); } catch {}
        cancelActivationWait();
        applying = false; lock?.(false); renderPending(false);
      }
    }
  }
  $('update-later').onclick = () => {
    dismissed = pending?.build || '';
    try { localStorage.setItem('spider-club-dismissed-build', dismissed); } catch {}
    renderPending();
  };
  $('update-now').onclick = $('about-update').onclick = () => void apply();
  $('check-updates').onclick = () => void check({ manual: true });
  async function start() {
    if (!build || !('serviceWorker' in navigator) || !isSecureContext) return;
    if (starting) return starting;
    if (registration) return check();
    starting = (async () => {
      try {
        registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
        $('check-updates').disabled = false;
        const identify = () => {
          void hello(navigator.serviceWorker.controller).catch(() => {});
          void hello(registration.active).catch(() => {});
        };
        identify();
        navigator.serviceWorker.addEventListener('controllerchange', identify);
        // Register listeners before inspecting already-waiting/installing workers.
        function installing() {
          const worker = registration.installing;
          if (!worker) return;
          const changed = () => {
            if (worker.state === 'installed') { void inspectWaiting(); if (!registration.waiting) showStatus('latest'); }
            if (worker.state === 'redundant') showStatus('error');
          };
          worker.addEventListener('statechange', changed); changed();
        }
        registration.addEventListener('updatefound', installing); installing();
        let failedReload = false;
        try { failedReload = sessionStorage.getItem('spider-club-update-failed') === build; } catch {}
        await inspectWaiting(opening && !failedReload);
        opening = false;
        visibleCheck();
        // Cleanup only from the active registration; keep pinned clients' generations.
        registration.active?.postMessage({ type: 'CLEANUP' });
      } catch { showStatus(navigator.onLine === false ? 'offline' : 'error'); }
      finally { starting = null; $('check-updates').disabled = false; }
    })();
    return starting;
  }
  document.addEventListener('visibilitychange', visibleCheck);
  window.addEventListener('pageshow', visibleCheck);
  window.addEventListener('focus', visibleCheck);
  window.addEventListener('online', visibleCheck);
  window.addEventListener('offline', () => showStatus('offline'));
  window.addEventListener('pagehide', () => clearInterval(timer));
  // Called after the opening animation. No registration/network work on its path.
  const startTimer = setTimeout(() => {
    if ('requestIdleCallback' in window) requestIdleCallback(() => void start(), { timeout: 2000 });
    else void start();
  }, config.startupDelay);
  return { check, apply, safeBoundary(intent = null) { return config.automatic ? apply(intent) : Promise.resolve(false); },
    get pending() { return pending; }, get status() { return status; }, currentVersion, startTimer };
}
export function consumeUpdateTransaction(build, storage = sessionStorage) {
  let raw;
  try { raw = storage.getItem('spider-club-update'); storage.removeItem('spider-club-update'); } catch { return null; }
  try {
    const transaction = JSON.parse(raw);
    if (transaction && transaction.build !== build) storage.setItem('spider-club-update-failed', build);
    return transaction?.build === build ? transaction : null;
  } catch { return null; }
}
