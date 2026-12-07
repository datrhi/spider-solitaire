import { RANKS, suitSvg } from './src/cards.js';

export function cardArt(card) {
  const rank = RANKS[card % 13], suit = Math.floor(card / 13);
  const color = suit === 1 || suit === 2 ? '#b45348' : '#203b35';
  return `<svg viewBox="0 0 70 98" aria-hidden="true" focusable="false" style="color:${color}" fill="currentColor"><rect x=".5" y=".5" width="69" height="97" rx="5" fill="#fffdf5" stroke="#b3bfa5" stroke-width=".8"/><g class="sp-face-full"><text x="7" y="22" font-size="19" font-family="Arial,sans-serif" font-weight="600" letter-spacing="-1">${rank}</text>${suitSvg(suit,7,27,12)}${suitSvg(suit,23,38,30)}<g transform="rotate(180 35 49)"><text x="7" y="22" font-size="19" font-family="Arial,sans-serif" font-weight="600" letter-spacing="-1">${rank}</text>${suitSvg(suit,7,27,12)}</g></g><g class="sp-face-compact" display="none"><text x="4" y="29" font-size="${rank === '10' ? 27 : 32}" font-family="Arial,sans-serif" font-weight="600" letter-spacing="-1.5">${rank}</text>${suitSvg(suit,44,7,21)}${suitSvg(suit,18,49,34)}</g></svg>`;
}

export function backArt() {
  return '<svg viewBox="0 0 70 98" aria-hidden="true" focusable="false"><rect x=".5" y=".5" width="69" height="97" rx="5" fill="#e9edd9" stroke="#b3bfa5" stroke-width=".8"/><rect x="4" y="4" width="62" height="90" rx="3" fill="#315e4e"/><path d="M5 22 22 5M5 42 42 5M5 62 62 5M5 82 65 22M12 94 65 41M32 94 65 61M52 94 65 81" fill="none" stroke="#dce9c1" stroke-opacity=".1" stroke-width="1"/><rect x="8" y="8" width="54" height="82" rx="2" fill="none" stroke="#dce9c1" stroke-opacity=".3" stroke-width=".7"/><path d="M35 29C30 38 20 43 20 52C20 60 29 63 34 58L30 69H40L36 58C41 63 50 60 50 52C50 43 40 38 35 29Z" fill="#dce9c1" fill-opacity=".75"/></svg>';
}
