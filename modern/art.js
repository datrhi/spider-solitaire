import { RANKS, suitSvg } from './src/cards.js';

// One drawing at every table width: a shared rank baseline, a small suit to its
// right and the large suit below. In particular, 10 has the same 32-unit type
// size as A–K; its two digits fit without shifting or shrinking either glyph.
export function cardArt(card) {
  const rank = RANKS[card % 13], suit = Math.floor(card / 13);
  const color = suit === 1 || suit === 2 ? '#c51e2c' : '#101018';
  const illustration = card % 13 >= 10 ? courtArt(card % 13, suit) : suitSvg(suit, 11, 43, 48);
  return `<svg viewBox="0 0 70 98" aria-hidden="true" focusable="false" style="color:${color}" fill="currentColor"><rect x=".7" y=".7" width="68.6" height="96.6" rx="4" fill="#fff" stroke="#c2c4cf" stroke-width="1.4"/><text class="card-rank" x="4" y="30" font-size="32" font-family="Arial,Helvetica,sans-serif" font-weight="400" letter-spacing="-2">${rank}</text>${suitSvg(suit, 47, 11, 19)}${illustration}</svg>`;
}

// Small, mirrored court portraits in traditional red, gold and blue inks.
// They are self-contained vectors so dealing and the win canvas use the same
// face, without an image request or per-card SVG filter on mobile GPUs.
function courtArt(rank, suit) {
  const crown = rank === 12
    ? '<path d="m19 12-3-9 6 4 5-6 5 6 6-4-3 9Z" fill="#e8b83d"/>'
    : rank === 11
      ? '<path d="m17 11 3-8 7 4 7-4 4 8Z" fill="#e8b83d"/>'
      : '<path d="m16 11 4-8 14 3 5 7Z" fill="#c52c35"/><path d="m18 4 14-3 8 7-7-1" fill="#e8b83d"/>';
  const half = `<path d="M3 49V31l13-9h22l13 9v18Z" fill="#244a8b"/><path d="m7 27 8-5 26 27H24Z" fill="#c52c35"/><path d="m34 23 9 4-8 22H24Z" fill="#e8b83d"/><path d="M18 11h18v9l-8 7-9-8Z" fill="#f6dfb5"/><path d="m18 11-2 12 7 5-3-9m16-8 3 13-6 5 1-10" fill="#252338"/>${crown}<path d="M23 15h2m6 0h2m-6 6h5" fill="none" stroke="#262335" stroke-width="1"/><path d="m7 33 10 4m-8 1 11 4m-8 1 10 4m22-13-5 11M27 29l3 4-3 4-3-4Zm0 10 3 4-3 4-3-4Z" fill="none" stroke="#f8dc8b" stroke-width="1.2"/><path d="M3 30 1 47m49-17 2 17" stroke="#c52c35" stroke-width="2"/>`;
  return `<svg x="7" y="39" width="56" height="54" viewBox="0 0 54 98" preserveAspectRatio="none"><rect x=".5" y=".5" width="53" height="97" fill="#fff9e6" stroke="#29263b" stroke-width="1"/>${half}<g transform="rotate(180 27 49)">${half}</g>${suitSvg(suit, 1, 1, 9)}${suitSvg(suit, 44, 88, 9, true)}</svg>`;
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
