// Named opening moves from the position on the board.
import { esc } from './dom.js';

export function setBookMoves(list, moves) {
  if (!list) return;
  const wrap = list.closest('.ob-book-wrap') || list;
  if (!moves || !moves.length) {
    wrap.hidden = true;
    list.innerHTML = '';
    delete list.dataset.key;
    return;
  }
  const key = moves.map((move) => `${move.san}|${move.eco}|${move.name}`).join('\n');
  wrap.hidden = false;
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.innerHTML = moves.map((move) => `<li><span class="ob-san">${esc(move.san)}</span><abbr class="ob-eco" title="Encyclopaedia of Chess Openings code">${esc(move.eco)}</abbr><span class="ob-line">${esc(move.name)}</span></li>`).join('');
}
