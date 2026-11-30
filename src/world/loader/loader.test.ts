import { beforeEach, describe, expect, it } from 'vitest';
import { Mat, baseH } from '../ground/base';
import { clearTiles, cut, fill, heightAt, relax, surfaceAt } from '../ground/edits';
import { WA600 } from './spec';
import { axles, bucketGeometry, capacity, newLoader, stepLoader, type LoaderInput, type LoaderWorld } from './sim';

const world: LoaderWorld = { height: heightAt, surface: surfaceAt, cut, fill };
const idle: LoaderInput = { throttle: 0, brake: 0, steer: 0, boom: 0, bucket: 0, hand: false };
const run = (l: ReturnType<typeof newLoader>, s: number, inp: Partial<LoaderInput>) => {
  for (let t = 0; t < s; t += 1 / 60) stepLoader(l, { ...idle, ...inp }, world, 1 / 60);
};
// open, nearly level field away from roads, the river and the zones
const P = { x: -1300, z: -700 };

describe('WA600-8 geometry (brochure)', () => {
  it('puts the hinge pin and the edge where the brochure does', () => {
    expect(bucketGeometry(WA600.boomMax, 0).hinge.y).toBeCloseTo(5.885, 2);
    expect(bucketGeometry(WA600.boomCarry, 0).hinge.y).toBeCloseTo(0.72, 1);
    // bucket flat on the ground
    const g = bucketGeometry(WA600.boomMin, 0);
    expect(g.edge.y).toBeCloseTo(0, 1);
    // dumping clearance at full height and 45°: 3 915 mm
    expect(bucketGeometry(WA600.boomMax, -Math.PI / 4).edge.y).toBeGreaterThan(3.7);
    expect(bucketGeometry(WA600.boomMax, -Math.PI / 4).edge.y).toBeLessThan(4.2);
  });
});

describe('WA600-8 driving', () => {
  beforeEach(() => clearTiles());

  it('reaches about 6.7 km/h in 1st and climbs through the gears', () => {
    const l = newLoader(P.x, P.z, 0);
    l.gear = 1;
    run(l, 4, { throttle: 1 });
    expect(l.v * 3.6).toBeGreaterThan(5);
    run(l, 30, { throttle: 1 });
    expect(l.gear).toBeGreaterThanOrEqual(3);
    expect(l.v * 3.6).toBeLessThan(34.5);
  });

  it('turns left when steered left, and the frames fold about the hitch at a standstill', () => {
    const l = newLoader(P.x, P.z, 0);
    run(l, 2, { steer: 1 });
    // standing: both frames turned, the rear about half the articulation the other way
    expect(l.artic).toBeGreaterThan(0.5);
    expect(l.yaw).toBeLessThan(-0.2);
    const y0 = l.yaw + l.artic / 2;
    run(l, 6, { throttle: 0.6, steer: 0.4 });
    expect(l.yaw + l.artic / 2).toBeGreaterThan(y0 + 0.3);
  });

  it('brakes to a stop', () => {
    const l = newLoader(P.x, P.z, 0);
    run(l, 8, { throttle: 1 });
    run(l, 5, { brake: 1 });
    expect(Math.abs(l.v)).toBeLessThan(0.05);
  });
});

describe('WA600-8 digging and dumping', () => {
  beforeEach(() => clearTiles());

  it('fills the bucket from a heap, takes the ground with it, and gives it all back when dumping', () => {
    const l = newLoader(P.x, P.z, 0);
    // a heap of loose fill 9 m ahead of the front axle
    const front = axles(l).front;
    const hx = front.x;
    const hz = front.z + 9;
    fill(hx, hz, 4, 60, Mat.Loose);
    while (relax(20000) > 0);
    expect(heightAt(hx, hz) - baseH(hx, hz)).toBeGreaterThan(1);
    // the ground above the base over the heap and the field ahead (where the dump goes)
    const above = () => {
      let v = 0;
      for (let x = hx - 8; x <= hx + 8; x += 0.5) for (let z = hz - 14; z <= hz + 8; z += 0.5) v += (heightAt(x, z) - baseH(x, z)) * 0.25;
      return v;
    };
    const before = above();
    // bucket down and flat, drive into the heap, curl back, lift
    run(l, 3, { boom: -1, bucket: -0.3 });
    l.tilt = 0;
    run(l, 7, { throttle: 0.7, bucket: 0.15 });
    run(l, 2, { bucket: 1 });
    expect(l.load).toBeGreaterThan(capacity() * 0.5);
    expect(l.load).toBeLessThanOrEqual(capacity() * 1.05);
    const dug = l.load;
    // what is in the bucket left the ground
    expect(above()).toBeCloseTo(before - dug, 0);
    // back away, raise, dump onto the field
    run(l, 4, { throttle: 0, brake: 0 });
    l.dir = -1;
    run(l, 4, { throttle: 0.6, boom: 1 });
    run(l, 2, { brake: 1 });
    run(l, 3, { bucket: -1 });
    expect(l.load).toBeLessThan(dug * 0.05);
    // what came out is back on the ground: nothing lost, nothing made
    while (relax(20000) > 0);
    expect(above()).toBeCloseTo(before, 0);
  });

  it('does not cut asphalt', () => {
    // the highway north of the town, heading north
    const l = newLoader(-50 * (130 / 230), -1350, Math.atan2(-50, 230));
    run(l, 3, { boom: -1 });
    l.tilt = -0.1;
    run(l, 5, { throttle: 0.5 });
    expect(l.load).toBe(0);
    expect(surfaceAt(l.x, l.z).mat).toBe(Mat.Asphalt);
  });

  it('warns before tipping with a heavy load reached out on a downhill', () => {
    const l = newLoader(P.x, P.z, 0);
    l.load = capacity();
    l.boom = 0;
    expect(l.tip).toBeLessThan(0.85);
    stepLoader(l, idle, world, 1 / 60);
    expect(l.tip).toBeGreaterThan(0.1);
    expect(l.tip).toBeLessThan(0.85);
  });
});
