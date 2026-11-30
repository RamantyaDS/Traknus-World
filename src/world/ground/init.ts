// Starting the worked ground once: the flood damage and the saved play on top, then saving every few seconds while
// something changed, and when the page is left.
import { allTiles } from './edits';
import { loadGround, saveGround } from './save';

let started = false;

/** Total of all tile versions: changes whenever any tile changes. */
const stamp = () => {
  let s = 0;
  for (const t of allTiles()) if (t.touched) s += t.version;
  return s;
};

export function initGround() {
  if (started) return;
  started = true;
  loadGround();
  let last = stamp();
  setInterval(() => {
    const now = stamp();
    if (now === last) return;
    last = now;
    saveGround();
  }, 8000);
  addEventListener('pagehide', saveGround);
}
