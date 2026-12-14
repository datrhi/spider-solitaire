import { newJourney, restoreJourney, journeyScore, advanceJourney, stageDifficulty, stageDeal, recordWeekly } from './journey.js';
import { createPWA, consumeUpdateTransaction } from './pwa.js';
import { SAVE_KEY as SAVE, readSave, preserveSave } from './game-storage.js';
import { setupWebClipInstall } from './webclip.js';
import { revealStartup } from './startup.js';
import { mountSpider } from './src/spider-ui.js';
import { cardArt, backArt, prepareCardArt } from './art.js';
import { dailyDeal } from './src/shared.js';
import { DEAL_LABELS, rankedDealLevel, pickRankedDeal, dealPreferences, shareDealUrl } from './src/spider-deals.js';

const $ = id => document.getElementById(id);
const GAME_SETTINGS = 'spider-club-game-settings-v1';
const storedGameSettings = storageRead(GAME_SETTINGS);
let gameSettings = { allowEmptyDeal: storedGameSettings?.allowEmptyDeal === true, revision: typeof storedGameSettings?.revision === 'string' ? storedGameSettings.revision : '' };
const DEAL_SETTINGS = 'spider-club-deal-settings-v1';
const preferences = dealPreferences(storageRead(DEAL_SETTINGS));
let currentLevel = 'unranked', draftSuits = 1, draftLevel = 'medium';
let game, elapsed = 0, lastTick = performance.now(), lastSave = '', currentSeed = null;
let soundEnabled = storageRead('spider-club-sound') === true, audioContext, installPrompt, polling, toastUntil = 0;
let openingDeal;
let atHome = false, winRecorded = false;
let run = restoreJourney(null), hasSavedGame = false, recentStages = [];
const WEEKLY_KEY = 'spider-club-weekly-v1';
let weekly = storageRead(WEEKLY_KEY);
const STATS_KEY = 'spider-club-player-stats-v1';
const storedStats = storageRead(STATS_KEY);
const playerStats = storedStats && typeof storedStats === 'object' ? storedStats : {};
playerStats.best = Number.isFinite(playerStats.best) ? Math.max(0, playerStats.best) : 0;
playerStats.wins = Number.isInteger(playerStats.wins) ? Math.max(0, playerStats.wins) : 0;
let ready = false, pwa, saveBlocked = false, updateLock = false, interacted = false;
const markInteraction = () => { interacted = true; };
window.addEventListener('pointerdown', event => {
  if (updateLock) { event.preventDefault(); event.stopImmediatePropagation(); return; }
  markInteraction(event);
}, {capture:true});
window.addEventListener('keydown', event => {
  if (updateLock) { event.preventDefault(); event.stopImmediatePropagation(); return; }
  markInteraction(event);
  if (event.key === 'F2' && ready && !atHome && !document.querySelector('dialog[open]')) {
    event.preventDefault(); event.stopImmediatePropagation(); void newGame();
  }
}, {capture:true});
function lockUpdate(value) {
  updateLock = value;
  document.querySelector('.shell').inert = value || atHome;
  $('home-screen').inert = value;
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
  return !hasSavedGame || save(undefined, true) === true;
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
  if (!game || !ready || !hasSavedGame || saveBlocked) return false;
  if (!force && game.table.busy) return false;
  const second = Math.floor(elapsed);
  const revision = `${state.seed}:${state.suits}:${currentLevel}:${state.moves}:${state.score}:${state.stock}:${state.status}`;
  if (!force && revision === lastSavedRevision && second - lastSavedSecond < 5) return;
  try {
    const record = { schema: 2, settingsRevision: gameSettings.revision, replay: game.exportReplay(), elapsed: second, level: currentLevel, journey: run, winRecorded, screen: atHome ? 'home' : 'board', source: location.pathname + location.search };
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
  if (!game || (atHome && !hasSavedGame)) return;
  const state = game.state(), now = performance.now();
  const dt = Math.min(2, Math.max(0, (now - lastTick) / 1000)); lastTick = now;
  if (currentSeed !== `${state.seed}:${state.suits}`) {
    if (currentSeed !== null) { elapsed = 0; winRecorded = false; }
    currentSeed = `${state.seed}:${state.suits}`;
    const openingLevel = openingDeal?.seed === state.seed && openingDeal.suits === state.suits ? openingDeal.level : undefined;
    currentLevel = rankedDealLevel(state.seed, state.suits, openingLevel) ?? 'unranked';
    openingDeal = undefined;
  }
  if (!atHome && state.moves > 0 && state.status !== 'won' && !document.hidden && !document.querySelector('dialog[open]')) elapsed += dt;
  // Keep layout, replay serialization and synchronous storage off animation frames.
  setDisabled('new-game', !ready || game.table.busy);
  if (game.table.busy) return;
  setText('time', clock(elapsed)); setText('moves', state.moves.toLocaleString('vi-VN'));
  const score = run.mode === 'journey' ? journeyScore(run, state.score) : state.score;
  setText('score', score.toLocaleString('vi-VN')); setText('completed', state.completed.length);
  setText('stage', run.mode === 'journey' ? run.stage : '—');
  $('stage-stat').hidden = run.mode !== 'journey';
  $('free-mode-stat').hidden = run.mode === 'journey';
  const nextWeekly = state.moves > 0 ? recordWeekly(weekly, run.mode, score) : recordWeekly(weekly, run.mode, 0);
  if (JSON.stringify(nextWeekly) !== JSON.stringify(weekly)) {
    weekly = nextWeekly;
    try { localStorage.setItem(WEEKLY_KEY, JSON.stringify(weekly)); } catch {}
  }
  setText('weekly-best', weekly[run.mode].toLocaleString('vi-VN'));
  if (run.mode === 'journey' && !run.lost && state.status !== 'won' && state.isBlocked) {
    run = { ...newJourney(), lost: true };
    setText('stage', 1);
    setText('score', 0);
    if (!atHome && ready) $('loss-dialog').showModal();
  }
  const ended = run.mode === 'journey' && (run.lost || state.status === 'won');
  setDisabled('undo', ended || !state.canUndo);
  document.querySelector('.sp-felt').inert = ended;
  setText('deal-label', `Ván #${state.seed.toLocaleString('vi-VN')}`);
  setText('difficulty-label', `${state.suits} chất · ${DEAL_LABELS[currentLevel]}`);
  const suitsElement = document.querySelector('.difficulty-suits');
  const suitsText = state.suits === 1 ? '♠' : state.suits === 2 ? '♠ ♥' : '♠ ♥ ♦ ♣';
  if (suitsElement.textContent !== suitsText) suitsElement.textContent = suitsText;
  setText('stock-label', `${state.dealsLeft} lượt chia còn lại`);
  setDisabled('hint', ended || state.status === 'won');
  setDisabled('deal', ended || state.stock === 0 || state.status === 'won'); setDisabled('new-game', !ready);
  setText('deal-count', state.dealsLeft); $('deal-count').hidden = state.dealsLeft === 0;
  for (const [i, dot] of [...$('progress').children].entries()) dot.classList.toggle('done', i < state.completed.length);
  if (Date.now() > toastUntil) {
    const message = document.querySelector('.sp-message')?.textContent;
    setText('notice', message ? translate(message) : 'Chạm một lá để tự ghép. Kéo thả để chọn cột theo ý bạn.');
  }
  // The opening 500 points are not an achievement: only record a best once play has started.
  if (state.moves > 0 && score > playerStats.best) { playerStats.best = score; rememberStats(); }
  save(state);
}
function translate(message) {
  if (message.startsWith('An empty column')) return 'Cột trống. Có thể chuyển bất kỳ lá hoặc cụm bài hợp lệ vào đây.';
  if (message.startsWith('That card is face down')) return 'Lá bài đang úp. Chuyển các lá phía trên để lật lá này.';
  if (message.startsWith('You are at the start')) return 'Đang ở đầu ván, chưa có nước đi để hoàn tác.';
  if (message.startsWith('Take another look')) return 'Xem lại bàn bài. Bấm Gợi ý để tìm nước đi.';
  if (message.startsWith('Today’s deal')) return 'Ván hằng ngày dùng 1 chất và giống nhau cho mọi người.';
  if (message.startsWith('A run of')) return `Đã hoàn thành ${game.state().completed.length}/8 bộ bài. Được cộng 100 điểm.`;
  if (/^(The eighth run|All eight runs|You won deal|Every card is home)/.test(message)) return 'Đã hoàn thành cả 8 bộ bài. Bạn đã thắng!';
  if (/^\d+ runs? of 8 complete/.test(message)) return `Đã hoàn thành ${game.state().completed.length}/8 bộ bài.`;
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
// A journey carries points across stages, so even an untouched stage has something to lose.
function journeyAtStake() {
  return hasSavedGame && run.mode === 'journey' && !run.lost && (run.stage > 1 || game.state().moves > 0);
}
function journeySummary() {
  return `Stage ${run.stage} · ${journeyScore(run, game.state().score).toLocaleString('vi-VN')} điểm`;
}
async function confirmNew() {
  const journey = journeyAtStake();
  if (!journey && (!hasSavedGame || game.state().moves === 0 || game.state().status === 'won')) return true;
  setText('confirm-title', journey ? 'Kết thúc Hành trình?' : 'Chia một ván mới?');
  setText('confirm-text', journey
    ? `Bạn đang ở ${journeySummary()}. Ván mới sẽ kết thúc hành trình này; điểm tích lũy không được giữ lại.`
    : 'Ván đang chơi sẽ được thay bằng một bàn bài mới.');
  setText('confirm-accept', journey ? 'Kết thúc hành trình' : 'Chia ván mới');
  const dialog = $('confirm-dialog'); dialog.returnValue = 'cancel'; dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), {once:true}));
}
async function newGame() {
  if (!game || !ready || updateLock || game.table.busy || !(await confirmNew())) return false;
  if (run.mode === 'journey') return startJourney(false, true);
  if (await pwa?.safeBoundary({ type: 'new', suits: game.state().suits, level: preferences.levels[game.state().suits] })) return;
  ready = false;
  setDisabled('new-game', true);
  if (atHome) showBoard();
  try { hasSavedGame = true; winRecorded = false; await game.newGame(null, gameSettings); elapsed = 0; lastTick = performance.now(); lastSave = ''; }
  finally { ready = true; update(); }
  return true;
}
function rememberStats() {
  try { localStorage.setItem(STATS_KEY, JSON.stringify(playerStats)); } catch {}
}
function selectHomeTab(tab) {
  $('home-screen').classList.toggle('showing-info', tab === 'info');
  document.querySelector('.home-features').hidden = ['info', 'settings'].includes(tab);
  if (tab === 'settings') renderGameSettings();
  const container = tab === 'info' ? $('home-info-panel') : $('about-dialog').querySelector('form');
  container.append($('app-information'));
  for (const name of ['main', 'daily', 'profile', 'settings', 'info']) $('home-' + name + '-panel').hidden = name !== tab;
  for (const button of document.querySelectorAll('[data-home-tab]')) {
    if (button.dataset.homeTab === tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
}
function showHome() {
  if (!game || !ready || updateLock || game.table.busy) return;
  update();
  atHome = true; save(undefined, true);
  document.querySelector('.shell').hidden = true;
  document.querySelector('.shell').inert = true;
  $('home-screen').hidden = false;
  document.body.classList.add('at-home');
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  const best = playerStats.best.toLocaleString('vi-VN');
  setText('home-best', best); setText('profile-best', best);
  setText('profile-wins', playerStats.wins.toLocaleString('vi-VN'));
  setText('daily-date', new Intl.DateTimeFormat('vi-VN', {day:'numeric', month:'long'}).format(new Date()));
  setDisabled('continue-game', !hasSavedGame);
  // A disabled "continue" adds noise to a first visit: show it only when there is a game to resume.
  $('continue-game').hidden = !hasSavedGame;
  setText('continue-game', run.mode === 'journey' ? `Tiếp tục Hành trình · Stage ${run.stage}` : 'Tiếp tục Ván tự do');
  selectHomeTab('main');
  $('home-screen').focus({preventScroll:true});
}
function showBoard() {
  $('about-dialog').querySelector('form').append($('app-information'));
  atHome = false; lastTick = performance.now();
  $('home-screen').hidden = true;
  document.body.classList.remove('at-home');
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--felt-top').trim();
  document.querySelector('.shell').hidden = false;
  document.querySelector('.shell').inert = updateLock;
  fitBoard(); requestAnimationFrame(fitBoard);
  document.querySelector('.shell').focus({preventScroll:true});
}
$('new-game').onclick = showHome;
$('continue-game').onclick = () => {
  if (!hasSavedGame || !ready || updateLock) return;
  showBoard();
  if (run.mode === 'journey' && run.lost) $('loss-dialog').showModal();
  else if (run.mode === 'journey' && game.state().status === 'won') showWin(game.state());
};
async function startJourney(next = false, confirmed = false) {
  if (!ready || updateLock || game.table.busy) return false;
  if (!next && !confirmed && !(await confirmNew())) return false;
  if (next && (run.mode !== 'journey' || run.lost || game.state().status !== 'won')) return false;
  if (!ready || updateLock || game.table.busy) return false;
  run = next ? advanceJourney(run, game.state().score) : newJourney();
  winRecorded = false;
  const seed = stageDeal(run.stage, { avoid: [game.state().seed, ...recentStages] });
  recentStages = [seed, ...recentStages].slice(0, 12);
  openingDeal = { seed, suits: 1, level: stageDifficulty(run.stage) };
  ready = false; hasSavedGame = true;
  showBoard();
  try { await game.newGame(seed, { suits: 1, ...gameSettings }); elapsed = 0; lastSave = ''; }
  finally { ready = true; lastTick = performance.now(); update(); save(undefined, true); }
  return true;
}
$('home-journey').onclick = () => startJourney();
$('loss-restart').onclick = async () => { $('loss-dialog').close(); await startJourney(false, true); };
$('loss-home').onclick = () => { $('loss-dialog').close(); showHome(); };
$('loss-dialog').addEventListener('cancel', event => { event.preventDefault(); $('loss-dialog').close(); showHome(); });
$('home-new-game').onclick = () => { $('difficulty').click(); };
$('home-challenge').onclick = () => { $('difficulty').click(); draftSuits = 1; draftLevel = 'hell'; renderDealChoices(); };
$('home-about').onclick = () => selectHomeTab('info');
for (const button of document.querySelectorAll('[data-home-tab]')) button.onclick = () => selectHomeTab(button.dataset.homeTab);
function renderGameSettings() {
  $('allow-empty-deal').checked = gameSettings.allowEmptyDeal;
  setDisabled('save-game-settings', true);
  setText('game-settings-status', '');
}
$('allow-empty-deal').addEventListener('change', () => {
  setDisabled('save-game-settings', $('allow-empty-deal').checked === gameSettings.allowEmptyDeal);
  setText('game-settings-status', '');
});
$('game-settings-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!ready || !atHome || updateLock || game.table.busy) return;
  const allowEmptyDeal = $('allow-empty-deal').checked;
  if (allowEmptyDeal === gameSettings.allowEmptyDeal) return;
  const next = { allowEmptyDeal, revision: crypto.randomUUID() };
  try {
    // The revision also rejects stale per-tab saves after a settings change.
    localStorage.setItem(GAME_SETTINGS, JSON.stringify(next));
  } catch {
    setText('game-settings-status', 'Không thể lưu cài đặt. Hãy thử lại.');
    return;
  }
  gameSettings = next;
  hasSavedGame = false;
  try { localStorage.removeItem(SAVE); sessionStorage.removeItem(SAVE); } catch {}
  run = restoreJourney(null); elapsed = 0; winRecorded = false;
  lastSave = ''; lastSavedRevision = ''; lastSavedSecond = -1; currentSeed = null;
  setDisabled('continue-game', true);
  $('continue-game').hidden = true;
  setText('continue-game', 'Tiếp tục Ván tự do');
  setDisabled('save-game-settings', true);
  setText('game-settings-status', 'Đã lưu cài đặt. Hãy bắt đầu ván mới.');
});
window.addEventListener('storage', event => {
  if (event.key !== GAME_SETTINGS) return;
  // A different tab changed the rules: stop it from saving the old game again.
  hasSavedGame = false;
  try { sessionStorage.removeItem(SAVE); } catch {}
  location.reload();
});
async function playDaily() {
  if (!ready || updateLock || game.table.busy || !(await confirmNew())) return;
  ready = false;
  setDisabled('new-game', true);
  showBoard();
  try { run = restoreJourney(null); hasSavedGame = true; winRecorded = false; await game.newGame(dailyDeal(new Intl.DateTimeFormat('sv-SE').format(new Date())), {suits:1, ...gameSettings}); elapsed = 0; lastTick = performance.now(); lastSave = ''; }
  finally { ready = true; update(); }
}
$('home-daily').onclick = $('play-daily').onclick = playDaily;
$('undo').onclick = () => { if (run.mode !== 'journey' || (!run.lost && game.state().status !== 'won')) game?.undo(); update(); };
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
  showJourneyWarning();
  $('settings-dialog').showModal();
};
function showJourneyWarning() {
  const journey = journeyAtStake();
  $('journey-warning').hidden = !journey;
  if (journey) setText('journey-warning', `Bạn đang chơi Hành trình (${journeySummary()}). Chia bàn mới ở đây sẽ chuyển sang Ván tự do và kết thúc hành trình.`);
}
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
  run = restoreJourney(null); hasSavedGame = true; winRecorded = false;
  if (await pwa?.safeBoundary({ type: 'new', suits, level })) return;
  ready = false;
  setDisabled('new-game', true);
  if (atHome) showBoard();
  try { await game.newGame(null, { suits, ...gameSettings }); elapsed = 0; lastTick = performance.now(); lastSave = ''; }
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
function showWin(summary) {
  const journey = run.mode === 'journey';
  const score = journey ? journeyScore(run, summary.score) : summary.score;
  setText('win-title', journey ? `Hoàn thành Stage ${run.stage}!` : 'Bạn đã thắng!');
  setText('win-summary', `${summary.moves} nước · ${clock(elapsed)} · ${score.toLocaleString('vi-VN')} điểm`);
  setText('win-new', journey ? `Tiếp tục Stage ${run.stage + 1} →` : 'Thêm một ván nữa ↗');
  if (!$('win-dialog').open) $('win-dialog').showModal();
}
$('win-new').onclick = async () => { $('win-dialog').close(); if (run.mode === 'journey') await startJourney(true); else await newGame(); };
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
  if (!felt || !tableau || !game || atHome) return;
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
  const matchesSettings = record => !record || ((record.settingsRevision ?? '') === gameSettings.revision
    && (record.replay.allowEmptyDeal === true) === gameSettings.allowEmptyDeal);
  if (!matchesSettings(tabSaved)) {
    tabSaved = null;
    try { sessionStorage.removeItem(SAVE); saved = readSave(); } catch { saved = null; }
  }
  if (!matchesSettings(saved)) {
    saved = null;
    try { localStorage.removeItem(SAVE); } catch {}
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
    if (restoredLevel && saved.journey?.mode !== 'journey') preferences.levels[saved.replay.suits] = restoredLevel;
  }
  openingDeal = validResumeSeed
    ? {seed: saved.replay.seed, suits: saved.replay.suits, level: saved.level}
    : {seed: sharedSeed, suits: sharedSuits, level: sharedLevel};
  await prepareCardArt();
  game = await mountSpider($('game'), {chrome:true, cardArt, backArt, stockSpread: 0.035, sound:playSound, autoMoveOnTap:true, chooseDeal,
    initialDeal: validResumeSeed ? saved.replay.seed : null,
    allowEmptyDeal: gameSettings.allowEmptyDeal,
    deferOpening: true,
    motionDriver: document.documentElement.dataset.motionDriver,
    onWin(summary) {
      if (!winRecorded) playerStats.wins++;
      winRecorded = true;
      const score = run.mode === 'journey' ? journeyScore(run, summary.score) : summary.score;
      playerStats.best = Math.max(playerStats.best, score); rememberStats();
      update(); save(undefined, true); if (ready && !atHome) showWin(summary);
      if (run.mode === 'free' && ready) setTimeout(() => { if (game?.state().status === 'won') void pwa?.safeBoundary(); }, 0);
    },
    onRequestNew: () => { void newGame(); },
    canUndo: () => run.mode !== 'journey' || (!run.lost && game?.state().status !== 'won')
  });
  let resumed = false;
  if (shouldResume) {
    try {
      await game.loadReplay(saved.replay, { render: false });
      resumed = true; hasSavedGame = true; run = restoreJourney(saved.journey); winRecorded = saved.winRecorded === true;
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
  const openBoard = Boolean(intent?.type === 'new' || (transaction && saved?.screen === 'board') || query.has('deal'));
  if (openBoard) hasSavedGame = true;
  if (openBoard) await revealStartup(game, { resumed });
  else { await game.opening({ resume: true }); $('splash')?.remove(); }
  const boardObserver = new ResizeObserver(() => requestAnimationFrame(fitBoard));
  boardObserver.observe(document.querySelector('.sp-felt'));
  ready = true;
  if (!openBoard) showHome();
  resumePolling();
  pwa = createPWA({ prepare: prepareUpdate, lock: lockUpdate, onError: toast, updated: Boolean(transaction),
    canOpenUpdate: () => ready && !interacted && !game.table.busy });
  $('sound').setAttribute('aria-pressed', String(soundEnabled));
  $('sound').setAttribute('aria-label', soundEnabled ? 'Tắt âm thanh' : 'Bật âm thanh');

} catch (error) {
  const message = document.createElement('p'); message.className = 'loading';
  message.textContent = 'Chưa tải được bàn bài. Hãy thử tải lại trang.'; $('game').replaceChildren(message);
  toast(error.message); console.error(error);
}
