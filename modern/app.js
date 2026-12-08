import { createPWA, consumeUpdateTransaction } from './pwa.js';
import { SAVE_KEY as SAVE, readSave, preserveSave } from './game-storage.js';
import { setupWebClipInstall } from './webclip.js';
import { revealStartup } from './startup.js';
import { mountSpider } from './src/spider-ui.js';
import { cardArt, backArt } from './art.js';
import { DEAL_LABELS, rankedDealLevel, pickRankedDeal, dealPreferences, shareDealUrl } from './src/spider-deals.js';

const $ = id => document.getElementById(id);
const DEAL_SETTINGS = 'spider-club-deal-settings-v1';
const preferences = dealPreferences(storageRead(DEAL_SETTINGS));
let currentLevel = 'unranked', draftSuits = 1, draftLevel = 'medium';
let game, elapsed = 0, lastTick = performance.now(), lastSave = '', currentSeed = null;
let soundEnabled = storageRead('spider-club-sound') === true, audioContext, installPrompt, polling, toastUntil = 0;
let openingDeal;
let ready = false, pwa, saveBlocked = false, updateLock = false, interacted = false;
const markInteraction = () => { interacted = true; };
window.addEventListener('pointerdown', event => {
  if (updateLock) { event.preventDefault(); event.stopImmediatePropagation(); return; }
  markInteraction(event);
}, {capture:true});
window.addEventListener('keydown', event => {
  if (updateLock) { event.preventDefault(); event.stopImmediatePropagation(); return; }
  markInteraction(event);
  if (event.key === 'F2' && pwa?.pending) {
    event.preventDefault(); event.stopImmediatePropagation(); void newGame();
  }
}, {capture:true});
function lockUpdate(value) {
  updateLock = value;
  document.querySelector('.shell').inert = value;
  for (const dialog of document.querySelectorAll('dialog')) dialog.inert = value;
}
async function prepareUpdate() {
  const deadline = performance.now() + 15000;
  while (!ready || game?.table.busy) {
    if (performance.now() > deadline || document.hidden) return false;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  lockUpdate(true);
  update();
  return save(undefined, true) === true;
}
let lastSavedRevision = '', lastSavedSecond = -1;

function setText(id, value) {
  const element = $(id), text = String(value);
  if (element.textContent !== text) element.textContent = text;
}
function setDisabled(id, value) {
  const element = $(id);
  if (element.disabled !== value) element.disabled = value;
}

function storageRead(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function rememberPreferences() { try { localStorage.setItem(DEAL_SETTINGS, JSON.stringify(preferences)); } catch {} }
function chooseDeal(suits) {
  const level = preferences.levels[suits], key = `${suits}:${level}`;
  const previous = game?.state().seed;
  const seed = pickRankedDeal(suits, level, { avoid: [previous, ...preferences.recent[key]] });
  preferences.recent[key] = [seed, ...preferences.recent[key].filter(item => item !== seed)].slice(0, 12);
  rememberPreferences(); return seed;
}
function clock(seconds) { return `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(Math.floor(seconds%60)).padStart(2,'0')}`; }
function toast(text) { setText('notice', text); toastUntil = Date.now() + 5000; }
function playSound(name) {
  if (name === 'invalid' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    try { navigator.vibrate?.(35); } catch { /* Haptics are optional. */ }
  }
  if (soundEnabled && !audioContext && navigator.userActivation?.isActive) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    void audioContext.resume().catch(() => {});
  }
  if (!soundEnabled || !audioContext || audioContext.state !== 'running') return;
  const oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
  oscillator.connect(gain); gain.connect(audioContext.destination);
  oscillator.type = 'sine'; oscillator.frequency.value = name === 'invalid' ? 170 : name === 'win' ? 660 : name === 'run-complete' ? 550 : 330;
  const now = audioContext.currentTime;
  gain.gain.setValueAtTime(.025, now); gain.gain.exponentialRampToValueAtTime(.0001, now + .09);
  oscillator.start(now); oscillator.stop(now + .1);
}
function save(state = game?.state(), force = false) {
  if (!game || !ready || saveBlocked) return false;
  if (!force && game.table.busy) return false;
  const second = Math.floor(elapsed);
  const revision = `${state.seed}:${state.suits}:${currentLevel}:${state.moves}:${state.score}:${state.stock}:${state.status}`;
  if (!force && revision === lastSavedRevision && second - lastSavedSecond < 5) return;
  try {
    const record = { schema: 2, replay: game.exportReplay(), elapsed: second, level: currentLevel, source: location.pathname + location.search };
    const signature = JSON.stringify(record);
    if (force || signature !== lastSave) {
      localStorage.setItem(SAVE, signature);
      // Keep each open tab's board independent when another tab saves a game.
      sessionStorage.setItem(SAVE, signature);
      lastSave = signature; setText('save-status', 'Đã lưu ván trên thiết bị');
    }
    lastSavedRevision = revision; lastSavedSecond = second;
    return true;
  } catch { setText('save-status', 'Trình duyệt chưa cho phép lưu ván'); return false; }
}
function update() {
  if (!game) return;
  const state = game.state(), now = performance.now();
  const dt = Math.min(2, Math.max(0, (now - lastTick) / 1000)); lastTick = now;
  if (currentSeed !== `${state.seed}:${state.suits}`) {
    if (currentSeed !== null) elapsed = 0;
    currentSeed = `${state.seed}:${state.suits}`;
    const openingLevel = openingDeal?.seed === state.seed && openingDeal.suits === state.suits ? openingDeal.level : undefined;
    currentLevel = rankedDealLevel(state.seed, state.suits, openingLevel) ?? 'unranked';
    openingDeal = undefined;
  }
  if (state.moves > 0 && state.status !== 'won' && !document.hidden && !document.querySelector('dialog[open]')) elapsed += dt;
  // Keep layout, replay serialization and synchronous storage off animation frames.
  if (game.table.busy) return;
  setText('time', clock(elapsed)); setText('moves', state.moves.toLocaleString('vi-VN'));
  setText('score', state.score.toLocaleString('vi-VN')); setText('completed', state.completed.length);
  setText('deal-label', `Ván #${state.seed.toLocaleString('vi-VN')}`);
  setText('difficulty-label', `${state.suits} chất · ${DEAL_LABELS[currentLevel]}`);
  const suitsElement = document.querySelector('.difficulty-suits');
  const suitsText = state.suits === 1 ? '♠' : state.suits === 2 ? '♠ ♥' : '♠ ♥ ♦ ♣';
  if (suitsElement.textContent !== suitsText) suitsElement.textContent = suitsText;
  setText('stock-label', `${state.dealsLeft} lượt chia còn lại`);
  setDisabled('undo', !state.canUndo); setDisabled('hint', state.status === 'won');
  setDisabled('deal', state.stock === 0 || state.status === 'won'); setDisabled('new-game', false);
  for (const [i, dot] of [...$('progress').children].entries()) dot.classList.toggle('done', i < state.completed.length);
  if (Date.now() > toastUntil) {
    const message = document.querySelector('.sp-message')?.textContent;
    setText('notice', message ? translate(message) : 'Chạm một lá để tự ghép. Kéo thả để chọn cột theo ý bạn.');
  }
  save(state);
}
function translate(message) {
  if (message.startsWith('Build each suit')) return 'Chạm một lá để tự ghép vào cột hợp lệ đầu tiên từ trái sang phải.';
  if (message.startsWith('No matching card')) return 'Chưa có lá lớn hơn một bậc để ghép. Thử lá khác hoặc kéo sang cột trống.';
  if (message.startsWith('A fresh deal')) return 'Một bàn bài mới. Chúc bạn có một ván thật hay.';
  if (message.startsWith('One step back')) return 'Đã hoàn tác. Mỗi lần hoàn tác trừ 1 điểm.';
  if (message.startsWith('The last row')) return 'Đã chia hàng cuối cùng. Tất cả bài đã ở trên bàn.';
  if (message.startsWith('A new row')) return `Đã chia một hàng mới. Còn ${game.state().dealsLeft} lượt chia.`;
  if (message.startsWith('No deals left')) return 'Đã hết bài để chia thêm.';
  if (message.startsWith('Nothing useful')) return 'Chưa thấy nước đi hữu ích. Chia thêm một hàng từ chồng bài.';
  if (message.startsWith('No progress possible')) return 'Ván bài đã bế tắc. Không còn cách tiến triển; hãy hoàn tác hoặc bắt đầu ván mới.';
  if (message.startsWith('No legal moves')) return 'Không còn nước đi hợp lệ. Thử hoàn tác để tìm hướng khác.';
  if (message.startsWith('No suggestion found')) return 'Chưa tìm thấy gợi ý. Bạn vẫn có thể di chuyển bài và tiếp tục tìm nước đi.';
  if (message.startsWith('A king can only')) return 'Lá K chỉ có thể chuyển sang một cột trống.';
  if (/^Columns? .*empty/.test(message)) return 'Cần đặt bài vào tất cả các cột trống trước khi chia một hàng mới.';
  if (message.startsWith('Put back') || message.startsWith('Back where')) return 'Đã đặt bài về vị trí cũ.';
  if (message.startsWith('Only a run')) return 'Chỉ các cụm giảm dần liên tiếp cùng chất được chuyển cùng nhau.';
  if (message.startsWith('Replay loaded')) return 'Đã khôi phục ván đang chơi.';
  return message;
}
function nativeAction(name) { document.querySelector(`#game [data-action="${name}"]`)?.click(); update(); }
async function confirmNew() {
  if (game.state().moves === 0 || game.state().status === 'won') return true;
  const dialog = $('confirm-dialog'); dialog.returnValue = 'cancel'; dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), {once:true}));
}
async function newGame() {
  if (!game || !ready || updateLock || !(await confirmNew())) return;
  if (await pwa?.safeBoundary({ type: 'new', suits: game.state().suits, level: preferences.levels[game.state().suits] })) return;
  ready = false;
  try { await game.newGame(); elapsed = 0; lastTick = performance.now(); lastSave = ''; }
  finally { ready = true; update(); }
}
$('new-game').onclick = newGame;
$('undo').onclick = () => { game?.undo(); update(); };
$('hint').onclick = () => { game?.hint(); update(); };
$('deal').onclick = () => nativeAction('deal-row');
$('help').onclick = () => $('help-dialog').showModal();
$('app-info').onclick = $('about').onclick = () => $('about-dialog').showModal();
const aboutDialog = $('about-dialog');
// iPadOS may use the desktop Macintosh user agent.
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
$('ios-install').hidden = !isIOS;
setupWebClipInstall({ isIOS });

let aboutBackdropPressed = false;
function isAboutBackdrop(event) {
  if (event.target !== aboutDialog) return false;
  const { left, right, top, bottom } = aboutDialog.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}
aboutDialog.addEventListener('pointerdown', event => {
  aboutBackdropPressed = isAboutBackdrop(event);
});
aboutDialog.addEventListener('click', event => {
  if (aboutBackdropPressed && isAboutBackdrop(event)) aboutDialog.close();
  aboutBackdropPressed = false;
});
aboutDialog.addEventListener('pointercancel', () => { aboutBackdropPressed = false; });
aboutDialog.addEventListener('close', () => { aboutBackdropPressed = false; });
$('table-settings').onclick = () => $('difficulty').click();
$('difficulty').onclick = () => {
  if (!game || !ready || game.table.busy) return;
  const state = game.state();
  draftSuits = state.suits;
  draftLevel = currentLevel === 'unranked' ? preferences.levels[state.suits] : currentLevel;
  renderDealChoices();
  $('settings-dialog').showModal();
};
function renderDealChoices() {
  for (const button of document.querySelectorAll('[data-suits]')) {
    const active = Number(button.dataset.suits) === draftSuits;
    button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
  }
  for (const button of document.querySelectorAll('[data-level]')) {
    const active = button.dataset.level === draftLevel;
    button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active));
  }
}
for (const button of document.querySelectorAll('[data-suits]')) button.onclick = () => {
  draftSuits = Number(button.dataset.suits); draftLevel = preferences.levels[draftSuits]; renderDealChoices();
};
for (const button of document.querySelectorAll('[data-level]')) button.onclick = () => {
  draftLevel = button.dataset.level; renderDealChoices();
};
$('apply-difficulty').onclick = async () => {
  if (!game || !ready) return;
  const suits = draftSuits, level = draftLevel; $('settings-dialog').close();
  if (!(await confirmNew())) return;
  preferences.levels[suits] = level; rememberPreferences();
  if (await pwa?.safeBoundary({ type: 'new', suits, level })) return;
  ready = false;
  try { await game.newGame(null, { suits }); elapsed = 0; lastTick = performance.now(); lastSave = ''; }
  finally { ready = true; update(); }
};
$('sound').onclick = async () => {
  soundEnabled = !soundEnabled;
  try { localStorage.setItem('spider-club-sound', JSON.stringify(soundEnabled)); } catch {}
  if (soundEnabled) { audioContext ||= new (window.AudioContext || window.webkitAudioContext)(); await audioContext.resume(); }
  $('sound').setAttribute('aria-pressed', String(soundEnabled));
  $('sound').setAttribute('aria-label', soundEnabled ? 'Tắt âm thanh' : 'Bật âm thanh'); playSound('card-place');
};
$('share').onclick = async () => {
  if (!game) return;
  const url = shareDealUrl(location.origin + location.pathname, game.state(), currentLevel);
  try {
    await navigator.clipboard.writeText(url); toast('Đã chép link. Người mở sẽ nhận cùng bàn bài ban đầu.');
  } catch { toast(`Link bàn bài: ${url}`); }
};
$('win-new').onclick = async () => { $('win-dialog').close(); await newGame(); };
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); if (!isIOS) { installPrompt = event; $('install').hidden = false; } });
$('install').onclick = async () => { if (isIOS) { aboutDialog.showModal(); $('ios-install').scrollIntoView({ block: 'nearest' }); } else if (installPrompt) { await installPrompt.prompt(); installPrompt = null; $('install').hidden = true; } };
function resumePolling() {
  clearInterval(polling);
  if (!ready || document.hidden) return;
  lastTick = performance.now();
  update(); polling = setInterval(update,250);
}
document.addEventListener('visibilitychange', () => {
  lastTick = performance.now();
  if (document.hidden) { save(undefined, true); clearInterval(polling); }
  else resumePolling();
});
window.addEventListener('pagehide', () => { save(undefined, true); clearInterval(polling); });
window.addEventListener('pageshow', event => { if (event.persisted) resumePolling(); });

for (let i=0;i<8;i++) $('progress').append(document.createElement('i'));

// Keep both the tableau and stock visible, including on short landscape screens.
function fitBoard() {
  const felt = document.querySelector('.sp-felt');
  const tableau = document.querySelector('.sp-tableau');
  if (!felt || !tableau || !game) return;
  const style = getComputedStyle(felt);
  const gap = parseFloat(getComputedStyle(tableau).columnGap) || 0;
  const available = felt.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - 8;
  const width = Math.min((tableau.clientWidth - 9 * gap) / 10, Math.max(0, available) / 4.48);
  const value = `${Math.max(1, Math.floor(width * 100) / 100)}px`;
  const root = document.querySelector('.spider-root');
  if (root.style.getPropertyValue('--sp-card-w') === value) return;
  root.style.setProperty('--sp-card-w', value);
  game.table.relayout();
}

try {
  let saved, tabSaved;
  try { tabSaved = readSave(sessionStorage); saved = tabSaved || readSave(); }
  catch {
    try { preserveSave(); preserveSave(sessionStorage); } catch { saveBlocked = true; }
    toast('Không thể khôi phục ván cũ. Dữ liệu được giữ lại để khôi phục.');
  }
  const transaction = consumeUpdateTransaction(document.querySelector('meta[name="spider-build"]')?.content);
  const intent = transaction?.intent;
  if (intent?.type === 'new' && [1,2,4].includes(intent.suits)) {
    localStorage.setItem('stillplay-spider-options', JSON.stringify({suits:intent.suits}));
    if (['easy','medium','hard','hell'].includes(intent.level)) preferences.levels[intent.suits] = intent.level;
    saved = null; tabSaved = null;
  }
  if (transaction) {
    // A shared-deal URL must not override the saved board after an update.
    const url = new URL(location.href);
    for (const key of ['deal','suits','level']) url.searchParams.delete(key);
    history.replaceState(null, '', url);
  }
  const query = new URLSearchParams(location.search);
  const sharedSuits = Number(query.get('suits')), sharedSeed = Number(query.get('deal'));
  const sharedLevel = rankedDealLevel(sharedSeed, sharedSuits, query.get('level'));
  if (sharedLevel && query.get('level') === sharedLevel) preferences.levels[sharedSuits] = sharedLevel;
  const shouldResume = saved?.replay && ((!query.has('deal') && !query.has('suits'))
    || tabSaved?.source === location.pathname + location.search);
  const validResumeSeed = shouldResume && [1,2,4].includes(saved.replay.suits)
    && Number.isInteger(saved.replay.seed) && saved.replay.seed >= 0 && saved.replay.seed <= 0xffffffff;
  if (shouldResume && [1,2,4].includes(saved.replay.suits)) {
    try { localStorage.setItem('stillplay-spider-options',JSON.stringify({suits:saved.replay.suits})); } catch {}
    const restoredLevel = rankedDealLevel(saved.replay.seed, saved.replay.suits, saved.level);
    if (restoredLevel) preferences.levels[saved.replay.suits] = restoredLevel;
  }
  openingDeal = validResumeSeed
    ? {seed: saved.replay.seed, suits: saved.replay.suits, level: saved.level}
    : {seed: sharedSeed, suits: sharedSuits, level: sharedLevel};
  game = await mountSpider($('game'), {chrome:true, cardArt, backArt, stockSpread: 0.035, sound:playSound, autoMoveOnTap:true, chooseDeal,
    initialDeal: validResumeSeed ? saved.replay.seed : null,
    deferOpening: true,
    motionDriver: document.documentElement.dataset.motionDriver,
    onWin(summary) { setTimeout(() => { if (game?.state().status === 'won') void pwa?.safeBoundary(); }, 0); $('win-summary').textContent = `${summary.moves} nước · ${clock(elapsed)} · ${summary.score.toLocaleString('vi-VN')} điểm`; $('win-dialog').showModal(); }
  });
  let resumed = false;
  if (shouldResume) {
    try {
      await game.loadReplay(saved.replay, { render: false });
      resumed = true;
      elapsed = Number.isFinite(saved.elapsed) ? Math.max(0,saved.elapsed) : 0;
      // Keep the difficulty settings used by New game in sync with the restored game.
      localStorage.setItem('stillplay-spider-options',JSON.stringify({suits:game.state().suits}));
    } catch {
      try { preserveSave(); preserveSave(sessionStorage); } catch { saveBlocked = true; }
      toast('Không thể khôi phục ván cũ. Dữ liệu được giữ lại để khôi phục.');
    }
  }
  fitBoard();
  lastTick = performance.now();
  update();
  await revealStartup(game, { resumed });
  const boardObserver = new ResizeObserver(() => requestAnimationFrame(fitBoard));
  boardObserver.observe(document.querySelector('.sp-felt'));
  ready = true; resumePolling();
  pwa = createPWA({ prepare: prepareUpdate, lock: lockUpdate, onError: toast, updated: Boolean(transaction),
    canOpenUpdate: () => ready && !interacted && !game.table.busy });
  $('sound').setAttribute('aria-pressed', String(soundEnabled));
  $('sound').setAttribute('aria-label', soundEnabled ? 'Tắt âm thanh' : 'Bật âm thanh');

} catch (error) {
  const message = document.createElement('p'); message.className = 'loading';
  message.textContent = 'Chưa tải được bàn bài. Hãy thử tải lại trang.'; $('game').replaceChildren(message);
  toast(error.message); console.error(error);
}
