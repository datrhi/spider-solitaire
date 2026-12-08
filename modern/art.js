import { RANKS, suitSvg } from './src/cards.js';
import { COURT_PORTRAITS } from './court-art.js';

// Decode once before the opening deal so card flights never wait for portraits.
export function prepareCardArt() {
  return Promise.all(Object.values(COURT_PORTRAITS).map(src => {
    const image = new Image(); image.src = src; return image.decode();
  }));
}

// One drawing at every table width: a shared rank baseline, a small suit to its
// right and the large suit below. In particular, 10 has the same 32-unit type
// size as A–K; its two digits fit without shifting or shrinking either glyph.
export function cardArt(card) {
  const rank = RANKS[card % 13], suit = Math.floor(card / 13);
  const color = suit === 1 || suit === 2 ? '#c51e2c' : '#101018';
  const illustration = card % 13 >= 10 ? courtArt(card % 13, suit) : suitSvg(suit, 11, 43, 48);
  return `<svg viewBox="0 0 70 98" aria-hidden="true" focusable="false" style="color:${color}" fill="currentColor"><rect x=".7" y=".7" width="68.6" height="96.6" rx="4" fill="#fff" stroke="#c2c4cf" stroke-width="1.4"/><text class="card-rank" x="4" y="30" font-size="32" font-family="Arial,Helvetica,sans-serif" font-weight="400" letter-spacing="-2">${rank}</text>${suitSvg(suit, 47, 11, 19)}${illustration}</svg>`;
}

// Embedded portraits also render offline and inside the win-animation canvas.
function courtArt(rank, suit) {
  return `<image x="6" y="39" width="58" height="54" preserveAspectRatio="xMidYMin slice" href="${COURT_PORTRAITS[suit * 13 + rank]}"/>`;
}

let back;
export function backArt() {
  if (back) return back;
  // A fine blue diamond weave, drawn without shared SVG ids or live filters.
  const lines = [];
  for (let c = -90; c < 160; c += 5) {
    const x1 = Math.max(4, c - 94), y1 = c - x1;
    const x2 = Math.min(66, c - 4), y2 = c - x2;
    if (x2 > x1) lines.push(`M${x1} ${y1}L${x2} ${y2}`);
    const a = Math.max(4, c + 4), b = Math.min(66, c + 94);
    if (b > a) lines.push(`M${a} ${a - c}L${b} ${b - c}`);
  }
  back = '<svg viewBox="0 0 70 98" aria-hidden="true" focusable="false">'
    + '<rect x=".7" y=".7" width="68.6" height="96.6" rx="4" fill="#fff" stroke="#bcc4d6" stroke-width="1.4"/>'
    + '<rect x="4" y="4" width="62" height="90" rx="1.5" fill="#2463d9"/>'
    + `<path d="${lines.join('')}" fill="none" stroke="#93baff" stroke-opacity=".65" stroke-width=".65"/>`
    + '<rect x="3.5" y="3.5" width="63" height="91" rx="2" fill="none" stroke="#b3cefa" stroke-width="1"/></svg>';
  return back;
}
