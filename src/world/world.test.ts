import { describe, expect, it } from 'vitest';
import { BRIDGES, FORD, ROADS, ZONES, ZONE_LIST, distToZone } from './map';
import { MISSIONS } from './missions';
import { SEA_Y, riverAt, roadAt, terrainH, waterAt } from './terrain';

describe('map', () => {
  it('keeps zones far enough apart that only one is loaded at a time', () => {
    for (const a of ZONE_LIST)
      for (const b of ZONE_LIST) {
        if (a === b) continue;
        // the gap between two footprints, measured from a's corners and centre to b
        const [x0, z0, x1, z1] = a.rect;
        const pts = [
          [x0, z0],
          [x1, z0],
          [x0, z1],
          [x1, z1],
          [(x0 + x1) / 2, (z0 + z1) / 2],
        ];
        const gap = Math.min(...pts.map(([x, z]) => distToZone(b, a.x + x, a.z + z)));
        expect(gap, `${a.id} – ${b.id}`).toBeGreaterThan(150);
      }
  });

  it('ends every road at a zone or on another road', () => {
    for (const r of ROADS) {
      const [x, z] = r.pts[r.pts.length - 1];
      const zone = Math.min(...ZONE_LIST.map((d) => distToZone(d, x, z)));
      const junction = ROADS.some((o) => o !== r && o.pts.some(([ox, oz]) => Math.hypot(ox - x, oz - z) < 1));
      expect(zone < 25 || junction, `road ending at ${x}, ${z}`).toBe(true);
    }
  });

  it('sends fast travel to dry land outside each zone', () => {
    for (const d of ZONE_LIST) {
      const x = d.x + d.arrive[0];
      const z = d.z + d.arrive[1];
      expect(distToZone(d, x, z), d.id).toBeGreaterThan(0);
      expect(terrainH(x, z), d.id).toBeGreaterThan(SEA_Y + 0.5);
    }
  });
});

describe('terrain', () => {
  it('keeps the roads on an even grade, above the water except on bridges and the ford', () => {
    for (const r of ROADS)
      for (let i = 1; i < r.pts.length; i++)
        for (let f = 0.1; f < 1; f += 0.2) {
          const x = r.pts[i - 1][0] + (r.pts[i][0] - r.pts[i - 1][0]) * f;
          const z = r.pts[i - 1][1] + (r.pts[i][1] - r.pts[i - 1][1]) * f;
          expect(roadAt(x, z).d).toBeLessThan(0.5);
          const onBridge = BRIDGES.some((b) => Math.hypot(b.a[0] - x, b.a[1] - z) + Math.hypot(b.b[0] - x, b.b[1] - z) < Math.hypot(b.a[0] - b.b[0], b.a[1] - b.b[1]) + 2);
          const ford = Math.hypot(x - FORD.x, z - FORD.z) < 60;
          if (onBridge || ford) continue;
          const h = terrainH(x, z);
          // level across: the road's two edges at the same height
          expect(Math.abs(terrainH(x + 3, z) - h), `${x}, ${z}`).toBeLessThan(0.6);
          expect(h, `road at ${x}, ${z} under water`).toBeGreaterThan(waterAt(x, z) + 0.2);
        }
  });

  it('has the sea south of the port and flat pads under the zones', () => {
    expect(terrainH(ZONES.port.x, ZONES.port.z - 80)).toBeLessThan(SEA_Y);
    for (const d of ZONE_LIST) {
      if (d.id === 'excavator' || d.id === 'tractor') continue;
      const x = d.x + d.rect[0] - 2;
      const z = d.z + (d.rect[1] + d.rect[3]) / 2;
      expect(Math.abs(terrainH(x, z)), d.id).toBeLessThan(0.5);
    }
  });

  it('runs the river downhill to the sea', () => {
    let last = Infinity;
    for (const z of [1800, 1000, 500, 0, -500, -1000, -1500]) {
      // the water level where the river crosses this line
      let best = { d: Infinity, level: 0 };
      for (let x = -2000; x < 2000; x += 4) {
        const r = riverAt(x, z);
        if (r.d < best.d) best = r;
      }
      expect(best.level).toBeLessThan(last);
      last = best.level;
    }
  });
});

describe('missions', () => {
  it('only uses zones that exist', () => {
    const ids = new Set(ZONE_LIST.map((d) => d.id));
    for (const m of MISSIONS) for (const s of m.steps) expect(ids.has(s.zone), `${m.id}: ${s.zone}`).toBe(true);
  });
});
