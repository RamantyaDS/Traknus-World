// The map of Lembah Sungai Batang, a valley hit by a flood: 4 × 4 km, the sea in the south, mountains in the north,
// a river winding from the north-west down to an estuary in the south-east. Units are metres, axes as in the
// simulators: z runs north (inland), y up, and looking north +x is on the left (the 2D map draws it that way).
// Every simulator keeps its own coordinates: a zone's local origin sits at (x, z) in the world, never rotated, and
// `rect` is the local area where the zone's own ground replaces the world terrain. Zones stand on flat ground at y 0.

export type ZoneId = 'port' | 'bengkel' | 'gedung' | 'crane' | 'excavator' | 'plant' | 'tractor';

export interface ZoneDef {
  id: ZoneId;
  name: string;
  sub: string;
  x: number;
  z: number;
  rect: [number, number, number, number]; // local x0, z0, x1, z1
  color: string;
  /** Where fast travel puts you (local), just outside the zone's entrance. */
  arrive: [number, number, number]; // x, z, yaw
}

export const MAP = { x0: -2000, x1: 2000, z0: -2000, z1: 2000 };

export const ZONES: Record<ZoneId, ZoneDef> = {
  port: { id: 'port', name: 'Pelabuhan', sub: 'Forklift Toyota 4FD240', x: 0, z: -1670, rect: [-120, -30, 120, 58.5], color: '#4f7fb0', arrive: [3, 66, Math.PI] },
  bengkel: { id: 'bengkel', name: 'Bengkel', sub: 'Dyno mesin Perkins 4016', x: -330, z: -1560, rect: [-8, -6, 8, 6], color: '#8a6db0', arrive: [0, 13, Math.PI] },
  gedung: { id: 'gedung', name: 'Gedung kantor', sub: 'Genset cadangan 2250 kVA', x: -560, z: -1400, rect: [-60, -60, 60, 60], color: '#c0703a', arrive: [66, 0, -Math.PI / 2] },
  crane: { id: 'crane', name: 'Proyek pabrik', sub: 'Crane Link-Belt RTC-80160', x: 1000, z: -560, rect: [-210, -210, 210, 210], color: '#c23b3b', arrive: [-216, -50, Math.PI / 2] },
  excavator: { id: 'excavator', name: 'Tambang pasir & batu', sub: 'Excavator Komatsu PC800', x: -1150, z: 280, rect: [-80, -80, 80, 80], color: '#d9a21c', arrive: [86, 0, -Math.PI / 2] },
  plant: { id: 'plant', name: 'PKS & PLTD', sub: 'Pembangkit 5 genset', x: 1250, z: 380, rect: [-200, -100, 200, 300], color: '#2f8f6a', arrive: [-206, 0, Math.PI / 2] },
  tractor: { id: 'tractor', name: 'Kebun sawit', sub: 'Traktor MF 5M.145', x: 950, z: 1400, rect: [-130, -125, 130, 160], color: '#5a8f2c', arrive: [0, -131, 0] },
};

export const ZONE_LIST = Object.values(ZONES);

/** The river's centre line from its source in the mountains to the sea; width grows towards the mouth. */
export const RIVER: [number, number][] = [
  [-1700, 2000],
  [-1450, 1600],
  [-1050, 1250],
  [-650, 980],
  [-380, 640],
  [-230, 260],
  [-60, -60],
  [180, -380],
  [400, -760],
  [640, -1120],
  [880, -1460],
  [1060, -1760],
  [1150, -2000],
];
/** Water level at the source and the half width at the source and the mouth. */
export const RIVER_TOP = 7;
export const RIVER_HALF = [12, 34] as const;

export type RoadKind = 'asphalt' | 'gravel' | 'dirt';
export interface Road {
  kind: RoadKind;
  pts: [number, number][];
}

/** A zone's local point in world coordinates. */
const at = (id: ZoneId, x: number, z: number): [number, number] => [ZONES[id].x + x, ZONES[id].z + z];

/** Roads as polylines in world coordinates; each branch ends at a zone's entrance. */
export const ROADS: Road[] = [
  // the highway from the port gate through the town and the flood plain to the river, over the (fallen) bridge, and on
  // to the factory site
  {
    kind: 'asphalt',
    pts: [at('port', 0, 58), [0, -1480], [-50, -1250], [-120, -950], [-170, -650], [-190, -330], [-170, -180], [-80, -150], [40, -150], [200, -170], [420, -300], [640, -480], [760, -600], at('crane', -80, -50)],
  },
  // town streets: the workshop and the office
  { kind: 'asphalt', pts: [[0, -1480], [-180, -1510], at('bengkel', 0, 14)] },
  { kind: 'asphalt', pts: [[-180, -1510], [-330, -1440], at('gedung', 60, 0)] },
  // the old coast road east over the narrow old bridge (still standing) to the factory site's south side
  { kind: 'gravel', pts: [[0, -1480], [230, -1380], [470, -1200], [600, -1150], [680, -1092], [780, -1020], [770, -800], [760, -600], at('crane', -80, -50)] },
  // north from the river on the east bank: the mill and power plant, then up to the estate
  { kind: 'asphalt', pts: [[200, -170], [420, 30], [700, 260], at('plant', -200, 0)] },
  { kind: 'gravel', pts: [[700, 260], [780, 650], [860, 1000], [930, 1200], at('tractor', 0, -125)] },
  // west bank: the quarry road along the foot of the hill (a landslide has come down on it)
  { kind: 'gravel', pts: [[-190, -330], [-420, -180], [-700, 40], [-900, 200], at('excavator', 80, 0)] },
  // the farm track north through the ford and across the plain to the estate road
  { kind: 'dirt', pts: [[-700, 40], [-620, 380], [-470, 560], [-380, 640], [-250, 720], [100, 840], [480, 920], [860, 1000]] },
];
export const ROAD_HALF = 4;
export const ROAD_HALF_OF: Record<RoadKind, number> = { asphalt: 4, gravel: 3.5, dirt: 2.8 };

/** Bridges: from one end to the other on the road, deck height over the water. `fallen` ones are broken in the middle. */
export interface Bridge {
  name: string;
  a: [number, number];
  b: [number, number];
  half: number;
  fallen: boolean;
}
export const BRIDGES: Bridge[] = [
  { name: 'Jembatan Batang (runtuh)', a: [-80, -150], b: [40, -150], half: 5, fallen: true },
  { name: 'Jembatan lama', a: [600, -1150], b: [680, -1092], half: 3.6, fallen: false },
];

/** The ford: where the farm track crosses the river through shallow water. */
export const FORD = { x: -380, z: 640, depth: 0.55 };

/** Damage after the flood: work for the machines. */
export type DamageKind = 'landslide' | 'washout' | 'potholes' | 'mud';
export interface Damage {
  kind: DamageKind;
  x: number;
  z: number;
  r: number;
  /** direction along the road (radians, as headings) */
  yaw: number;
  name: string;
}
export const DAMAGE: Damage[] = [
  { kind: 'landslide', x: -560, z: -70, r: 16, yaw: 0.9, name: 'Longsor jalan tambang' },
  { kind: 'landslide', x: 830, z: 860, r: 13, yaw: 0.2, name: 'Longsor jalan kebun' },
  { kind: 'washout', x: -150, z: -800, r: 7, yaw: 0.17, name: 'Jalan putus tergerus banjir' },
  { kind: 'washout', x: 560, z: 140, r: 6, yaw: 0.9, name: 'Gorong-gorong jebol' },
  { kind: 'potholes', x: -30, z: -1330, r: 24, yaw: 0.2, name: 'Jalan berlubang' },
  { kind: 'potholes', x: -185, z: -500, r: 22, yaw: 0.06, name: 'Aspal rusak' },
  { kind: 'mud', x: -120, z: -1000, r: 30, yaw: 0.25, name: 'Lumpur banjir' },
  { kind: 'mud', x: 300, z: 880, r: 26, yaw: 1.4, name: 'Jalan tani berlumpur' },
];

/** The flooded village on the plain west of the highway: houses standing in the water. */
export const VILLAGE = { x: -430, z: -860, r: 150, water: 1.15 };

/** Where the player and the truck start: just outside the port gate. */
export const SPAWN = { x: ZONES.port.x + 4, z: ZONES.port.z + 70, yaw: Math.PI };
export const TRUCK_SPAWN = { x: ZONES.port.x - 9, z: ZONES.port.z + 78, yaw: 0 };

export const toWorld = (z: ZoneDef, x: number, y: number): [number, number] => [x + z.x, y + z.z];
export const inRect = (d: ZoneDef, wx: number, wz: number, pad = 0) => {
  const x = wx - d.x;
  const z = wz - d.z;
  return x > d.rect[0] - pad && x < d.rect[2] + pad && z > d.rect[1] - pad && z < d.rect[3] + pad;
};
/** Distance from a world point to a zone's footprint (0 inside). */
export function distToZone(d: ZoneDef, wx: number, wz: number) {
  const x = wx - d.x;
  const z = wz - d.z;
  const dx = Math.max(d.rect[0] - x, 0, x - d.rect[2]);
  const dz = Math.max(d.rect[1] - z, 0, z - d.rect[3]);
  return Math.hypot(dx, dz);
}
