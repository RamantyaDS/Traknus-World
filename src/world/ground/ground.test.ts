import { beforeEach, describe, expect, it } from 'vitest';
import { ZONES } from '../map';
import { COLS, Mat, ROWS, STEP, baseH } from './base';
import { CELL, TILE, clearTiles, compact, cut, exportTouched, fill, heightAt, importTiles, occupancy, relax, rut, surfaceAt, tileKey, volumeIn } from './edits';
import { deserialize, serialize } from './save';

// an open field away from roads, the river and the zones
const P = { x: -1300, z: -700 };
const T = { i: Math.floor((P.x + 2000) / TILE), j: Math.floor((P.z + 2000) / TILE) };

describe('base grid', () => {
  it('covers the map in 8 m steps', () => {
    expect(COLS).toBe(501);
    expect(ROWS).toBe(501);
    expect(STEP).toBe(8);
  });
});

describe('worked ground', () => {
  beforeEach(() => clearTiles());

  it('starts as the base grid and meets it at tile borders', () => {
    fill(P.x, P.z, 3, 4);
    expect(occupancy[tileKey(T.i, T.j)]).toBe(255);
    // a tile border far from the heap: the same height as the base grid, either side
    const bx = -2000 + T.i * TILE;
    for (let z = P.z - 10; z < P.z + 10; z += 0.37) {
      expect(heightAt(bx + 1e-3, z)).toBeCloseTo(baseH(bx + 1e-3, z), 2);
      expect(heightAt(bx - 1e-3, z)).toBeCloseTo(baseH(bx - 1e-3, z), 2);
    }
  });

  it('is continuous across tile borders where it was worked', () => {
    const bx = -2000 + T.i * TILE;
    fill(bx, P.z, 4, 10);
    for (let z = P.z - 3; z < P.z + 3; z += 0.21) expect(Math.abs(heightAt(bx - 1e-4, z) - heightAt(bx + 1e-4, z))).toBeLessThan(1e-3);
  });

  it('conserves volume when digging, dumping and slumping', () => {
    const before = volumeIn(T.i - 1, T.j - 1, T.i + 1, T.j + 1);
    const { vol } = cut(P.x, P.z, 2.5, 1.2);
    expect(vol).toBeGreaterThan(5);
    fill(P.x + 6, P.z, 2, vol, Mat.Loose);
    while (relax(20000) > 0);
    expect(volumeIn(T.i - 1, T.j - 1, T.i + 1, T.j + 1)).toBeCloseTo(before, 3);
  });

  it('slumps a dumped heap to the angle of repose', () => {
    fill(P.x, P.z, 1.5, 30, Mat.Loose);
    while (relax(20000) > 0);
    let steepest = 0;
    for (let x = P.x - 8; x < P.x + 8; x += CELL) steepest = Math.max(steepest, Math.abs(heightAt(x + CELL, P.z) - heightAt(x, P.z)) / CELL);
    expect(Math.atan(steepest) * (180 / Math.PI)).toBeLessThan(37);
    expect(heightAt(P.x, P.z) - baseH(P.x, P.z)).toBeGreaterThan(1);
  });

  it('leaves the zones alone', () => {
    const d = ZONES.gedung;
    expect(cut(d.x, d.z, 3, 1).vol).toBe(0);
    expect(fill(d.x, d.z, 3, 5)).toBe(0);
  });

  it('ruts in mud, not on asphalt, and rolling makes it hard', () => {
    fill(P.x, P.z, 4, 20, Mat.Loose);
    const soft = rut(P.x, P.z, 0.4, 2, 0);
    expect(soft).toBeGreaterThan(0.005);
    // the highway near the town
    expect(rut(-50 * (20 / 230), -1460, 0.4, 2, 0)).toBe(0);
    const c0 = surfaceAt(P.x + 2, P.z).comp;
    compact(P.x + 2, P.z, 1, 0.5);
    expect(surfaceAt(P.x + 2, P.z).comp).toBeGreaterThan(c0);
  });

  it('saves and restores the worked tiles', () => {
    cut(P.x, P.z, 2, 0.8);
    const h = heightAt(P.x, P.z);
    const s = serialize(exportTouched());
    clearTiles();
    expect(heightAt(P.x, P.z)).toBeCloseTo(baseH(P.x, P.z), 3);
    importTiles(deserialize(s));
    expect(heightAt(P.x, P.z)).toBeCloseTo(h, 2);
  });
});
