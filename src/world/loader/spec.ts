// Komatsu WA600-8 wheel loader: the figures from the Komatsu brochure (EN-WA600-8-BR01-1226-V2, Project/WA600-Referensi),
// stockpile bucket on the 3 990 mm boom. Where the brochure gives no figure (lift arm pivot, bucket shape, tractive
// effort), the value is fitted so the brochure's heights and reaches come out right, and marked "fit".
//
// Frames: the machine pivots at the centre hitch, half the wheelbase from each axle. Front-frame coordinates: x left,
// y up from the ground, z forward from the front axle.

export const WA600 = {
  name: 'Komatsu WA600-8',
  operatingKg: 56460,
  engine: { model: 'SAA6D170E-7', kw: 395, rpm: 1800, idle: 750, high: 1980 },
  // undercarriage and size
  wheelbase: 4.5,
  half: 2.25, // hitch to each axle
  tread: 2.65,
  widthOverTires: 3.59,
  tyreR: 1.03, // 35/65-33
  tyreW: 0.89,
  groundClearance: 0.525,
  hitchH: 1.32,
  cabH: 4.5,
  stackH: 4.375,
  rearOverhang: 2.9, // fit: overall length 12 215 mm with the bucket on the ground
  // steering: articulated, 43° each way, lock to lock in about 4 s
  articMax: (43 * Math.PI) / 180,
  articRate: 0.4,
  oscillation: (11 * Math.PI) / 180, // rear axle, each way (22° total)
  // transmission: 4 forward, 4 reverse, km/h (P-mode, lock-up off)
  fwdKmh: [6.7, 11.7, 20.3, 33.8],
  revKmh: [7.3, 12.8, 22.0, 37.0],
  /** tractive effort limit per gear, share of the machine's weight (fit to the converter's rimpull) */
  pull: [0.62, 0.36, 0.2, 0.12],
  // work equipment
  pivot: { y: 3.3, z: 0.3 }, // fit: lift arm pivot on the front frame
  boomLen: 3.99,
  boomMin: -0.743, // bucket flat on the ground (fit)
  boomCarry: -0.703, // hinge pin 720 mm
  boomMax: 0.705, // hinge pin 5 885 mm
  raiseS: 8.7, // full raise with a rated load
  lowerS: 4.1, // empty
  dumpS: 2.3,
  /** bucket (world pitch: positive = tilted back, edge up) */
  tiltBackMax: 0.9,
  dumpMax: -0.95,
  bucket: {
    width: 3.805,
    heaped: 7.0, // m³, loose
    struck: 5.8,
    kg: 6152,
    /** cutting edge, heel and top of the back from the hinge pin at pitch 0 (y up, z forward), fit to the reaches */
    edge: { y: -0.6, z: 2.05 },
    heel: { y: -0.72, z: 0.3 },
    back: { y: 1.25, z: -0.05 },
  },
  tippingStraightKg: 38036,
  tippingTurnKg: 32520,
  breakoutKgf: 38200,
} as const;

/** Loose material swells: a cubic metre dug from the bank fills this much of the bucket. */
export const SWELL = 1.25;
/** Bank density of what the bucket digs, t/m³. */
export const DENSITY = 1.85;
