// The world's ground as the rest of the world sees it: the base grid (ground/base.ts) with the worked detail tiles
// on top (ground/edits.ts). Kept as the one place the scene, physics and missions ask for heights.
import { heightAt } from './ground/edits';

export { MAP } from './map';
export { SEA_Y, coastZ, noise, riverAt, roadAt, roadEdge, waterAt, zoneDist } from './ground/base';

/** Ground height at a world point (zones excluded: they report their own ground). */
export const terrainH = heightAt;
