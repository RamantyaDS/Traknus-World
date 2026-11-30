// Worked ground kept between visits: the tiles changed by play go to localStorage (heights in cm, material,
// compaction, wetness), a few seconds after the last change and when the page is left. The flood damage itself is
// not saved; it is shaped again on every start and the saved tiles go over it.
import { clearTiles, exportTouched, importTiles, type SavedTile } from './edits';
import { seedDamage } from './damage';

const KEY = 'traknus-world-ground-v1';

const b64 = (a: Uint8Array) => {
  let s = '';
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function serialize(list: SavedTile[]) {
  return JSON.stringify(list.map((t) => [t.ti, t.tj, b64(new Uint8Array(t.dh.buffer)), b64(t.mat), b64(t.comp), b64(t.wet)]));
}
export function deserialize(s: string): SavedTile[] {
  return (JSON.parse(s) as [number, number, string, string, string, string][]).map(([ti, tj, dh, mat, comp, wet]) => ({
    ti,
    tj,
    dh: new Int16Array(unb64(dh).buffer),
    mat: unb64(mat),
    comp: unb64(comp),
    wet: unb64(wet),
  }));
}

/** Shape the flood damage, then put back what was saved. */
export function loadGround() {
  seedDamage();
  try {
    const s = localStorage.getItem(KEY);
    if (s) importTiles(deserialize(s));
  } catch {
    // no storage, or an old save: start from the flood damage
  }
}

export function saveGround() {
  try {
    const list = exportTouched();
    if (list.length) localStorage.setItem(KEY, serialize(list));
    else localStorage.removeItem(KEY);
  } catch {
    // storage full or blocked: the ground stays as it is for this visit
  }
}

/** Back to the ground as the flood left it. */
export function resetGround() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing saved anyway
  }
  clearTiles();
  seedDamage();
}
