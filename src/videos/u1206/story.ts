// Timeline of the U-1206 submarine short, timed to u1206-audio/words.json (64.70 s = 1941 frames @ 30 fps).
export const FPS = 30;
export const TOTAL = 1941;
export type V3 = [number, number, number];

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
export const glide = (u: number) => {
  const x = clamp01(u);
  return x * x * x * (x * (6 * x - 15) + 10);
};

export type Light = "day" | "golden";
export type SceneMode = "exterior" | "cutaway" | "soda";
export type ShotDef = {
  id: number;
  a: number;
  b: number;
  light: Light;
  mode: SceneMode;
  tau: (t: number) => number;
};

export const SHOTS: ShotDef[] = [
  { id: 1, a: 0, b: 145, light: "day", mode: "exterior", tau: (t) => t },
  { id: 2, a: 145, b: 475, light: "day", mode: "exterior", tau: (t) => t },
  { id: 3, a: 475, b: 585, light: "day", mode: "cutaway", tau: (t) => t },
  { id: 4, a: 585, b: 795, light: "day", mode: "cutaway", tau: (t) => t },
  { id: 5, a: 795, b: 900, light: "day", mode: "cutaway", tau: (t) => t },
  { id: 6, a: 900, b: 978, light: "day", mode: "exterior", tau: (t) => t },
  { id: 7, a: 978, b: 1180, light: "day", mode: "cutaway", tau: (t) => t },
  { id: 8, a: 1180, b: 1415, light: "golden", mode: "soda", tau: (t) => t },
  { id: 9, a: 1415, b: 1720, light: "day", mode: "exterior", tau: (t) => t },
  { id: 10, a: 1720, b: TOTAL, light: "golden", mode: "exterior", tau: (t) => t },
];

export const XFADE: Record<number, number> = {
  3: 6,
  6: 6,
  7: 6,
  8: 8,
  9: 8,
  10: 8,
};
export const FLASH_AT = 145;

export const shotAt = (f: number) =>
  SHOTS.find((s) => f >= s.a && f < s.b) ?? SHOTS[SHOTS.length - 1];

export const layersAt = (f: number): { id: number; alpha: number }[] => {
  for (const s of SHOTS) {
    const x = XFADE[s.id];
    if (x && f >= s.a - x / 2 && f < s.a + x / 2) {
      return [
        { id: s.id - 1, alpha: 1 },
        { id: s.id, alpha: (f - (s.a - x / 2) + 1) / (x + 1) },
      ];
    }
  }
  return [{ id: shotAt(f).id, alpha: 1 }];
};

// ---------------- story state helpers ----------------
export const BLAST_F = 800; // "Seawater blasted straight back..."
export const POP_F = 1280; // "...popping the cap"
export const SINK_F = 1580; // "...scuttled by its own crew"

export type SubState = {
  subY: number;
  pitch: number;
  roll: number;
  valveSpin: number;
  blast: number; // 0..1 water jet intensity
  gas: number; // 0..1 chlorine gas intensity
  sodaShake: number;
  sodaPop: number;
  planeX: number;
};

export const subStateAt = (id: number, f: number): SubState => {
  const t = f / FPS;
  const bob = Math.sin(t * 1.4) * 0.14;
  let subY = bob;
  let pitch = Math.sin(t * 1.1) * 0.015;
  let roll = Math.cos(t * 0.9) * 0.02;

  // Shot 2: dives slightly at the end ("deep underwater")
  if (id === 2) {
    const dive = smooth((f - 340) / 110);
    subY = bob - dive * 2.2;
    pitch = -dive * 0.12;
  }
  // Shot 6: pitches up & rises ("Luckily, they could still surface")
  if (id === 6) {
    const rise = smooth((f - 900) / 70);
    subY = -2.2 + rise * 2.2 + bob;
    pitch = 0.22 * (1 - 0.5 * rise);
  }
  // Shot 9: surfaces, then scuttles & sinks stern-first
  if (id === 9) {
    const sink = smooth((f - SINK_F) / 130);
    subY = bob - sink * 3.8;
    pitch = sink * 0.34;
    roll = sink * 0.18 + Math.cos(t * 1.3) * 0.02;
  }
  // Shot 10: almost gone, only tip/periscope & floating toilet
  if (id === 10) {
    subY = -4.2 - smooth((f - 1720) / 180) * 1.6;
    pitch = 0.38;
  }

  const valveSpin = id === 4 ? smooth((f - 710) / 70) * Math.PI * 2.2 : id >= 5 ? Math.PI * 2.2 : 0;
  const blast =
    id === 5
      ? smooth((f - BLAST_F) / 12)
      : id === 7
      ? 0.65
      : 0;
  const gas =
    id === 7
      ? smooth((f - 1020) / 80)
      : id === 9
      ? 0.85 * (1 - smooth((f - 1630) / 70))
      : 0;

  const sodaShake =
    id === 8 && f < POP_F
      ? Math.sin(f * 1.8) * 0.12 * smooth((f - 1190) / 40)
      : 0;
  const sodaPop = id === 8 ? smooth((f - POP_F) / 25) : 0;
  const planeX = id === 9 ? -28 + ((f - 1420) / 260) * 58 : -40;

  return { subY, pitch, roll, valveSpin, blast, gas, sodaShake, sodaPop, planeX };
};

// ---------------- camera ----------------
export type Cam = { pos: V3; look: V3; fov: number; roll: number };
type Shot = Partial<Cam> & { pos: V3; look: V3 };
type Key = { f: number; dur?: number; cut?: boolean; s: (f: number) => Shot };

const mix = (a: Cam, b: Cam, k: number): Cam => ({
  pos: a.pos.map((v, i) => v + (b.pos[i] - v) * k) as V3,
  look: a.look.map((v, i) => v + (b.look[i] - v) * k) as V3,
  fov: a.fov + (b.fov - a.fov) * k,
  roll: a.roll + (b.roll - a.roll) * k,
});
const full = (c: Shot): Cam => ({ fov: 40, roll: 0, ...c });
const run = (keys: Key[], f: number): Cam => {
  let cur = full(keys[0].s(f));
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    if (f < k.f) break;
    cur = k.cut ? full(k.s(f)) : mix(cur, full(k.s(f)), glide((f - k.f) / (k.dur ?? 24)));
  }
  return cur;
};
const pushK = (f: number, f0: number, rate: number) => rate * Math.max(0, f - f0);

const CAMS: Record<number, Key[]> = {
  1: [
    // Hook: dramatic sub exterior -> punch in to toilet on deck
    { f: 0, s: (f) => ({ pos: [14 - pushK(f, 0, 0.04), 5.2, 22 - pushK(f, 0, 0.06)], look: [0, 1.4, 0], fov: 42 }) },
    { f: 88, dur: 26, s: (f) => ({ pos: [3.2 - pushK(f, 88, 0.015), 4.0, 5.2 - pushK(f, 88, 0.02)], look: [0, 3.1, 0.3], fov: 34, roll: 0.06 }) },
  ],
  2: [
    // Setting: off the coast of Scotland -> glide along sub & dive
    { f: 145, s: (f) => ({ pos: [-18 + pushK(f, 145, 0.04), 6.0, 26 - pushK(f, 145, 0.03)], look: [0, 1.2, 0], fov: 42 }) },
    { f: 310, dur: 36, s: (f) => ({ pos: [10, 3.2 - pushK(f, 310, 0.01), 15 - pushK(f, 310, 0.02)], look: [0, 0.2, 0], fov: 38, roll: -0.04 }) },
  ],
  3: [
    // Irony: inside toilet room -> pipes & valves & manual
    { f: 475, s: (f) => ({ pos: [0.8, 2.3, 6.8 - pushK(f, 475, 0.015)], look: [0, 1.7, 0], fov: 36 }) },
    { f: 525, dur: 22, s: (f) => ({ pos: [1.4, 2.5, 4.8 - pushK(f, 525, 0.015)], look: [1.1, 2.0, -0.4], fov: 34, roll: 0.05 }) },
  ],
  4: [
    // Setup: captain confused -> crewman grabs wrong valve
    { f: 585, s: (f) => ({ pos: [-1.2, 2.1, 5.6 - pushK(f, 585, 0.012)], look: [-0.7, 1.6, 0.2], fov: 35 }) },
    { f: 685, dur: 24, s: (f) => ({ pos: [0.8, 2.0, 4.9 - pushK(f, 685, 0.015)], look: [0.8, 1.7, -0.2], fov: 33, roll: -0.05 }) },
  ],
  5: [
    // Snap: seawater blasts back! Wide enough to frame both characters + jet
    { f: 795, s: (f) => ({ pos: [0.0, 2.2, 9.2 - pushK(f, 795, 0.025)], look: [-0.2, 1.8, 0], fov: 44, roll: 0.07 }) },
  ],
  6: [
    // Luckily: sub rising
    { f: 900, s: (f) => ({ pos: [14 - pushK(f, 900, 0.03), 4.0, 20 - pushK(f, 900, 0.04)], look: [0, 0.8, 0], fov: 40 }) },
  ],
  7: [
    // Unluckily: battery room below, water + green chlorine gas
    { f: 978, s: (f) => ({ pos: [-0.2, 0.0, 8.8 - pushK(f, 978, 0.014)], look: [-0.3, -0.3, 0], fov: 42 }) },
    { f: 1080, dur: 28, s: (f) => ({ pos: [-0.5, 0.5, 9.2 - pushK(f, 1080, 0.015)], look: [-0.3, 0.0, 0], fov: 42, roll: 0.06 }) },
  ],
  8: [
    // Analogy: shaking soda bottle -> pop -> pull back to ocean
    { f: 1180, s: (f) => ({ pos: [0.5, 2.3, 6.5 - pushK(f, 1180, 0.018)], look: [0, 2.0, 0], fov: 36 }) },
    { f: 1320, dur: 28, s: (f) => ({ pos: [4.0, 4.8, 16.0 - pushK(f, 1320, 0.02)], look: [0, 1.6, 0], fov: 42, roll: -0.04 }) },
  ],
  9: [
    // Consequence: forced to surface, patrol plane, scuttled & sinking
    { f: 1415, s: (f) => ({ pos: [-14 + pushK(f, 1415, 0.02), 5.0, 22 - pushK(f, 1415, 0.02)], look: [0, 1.4, 0], fov: 42 }) },
    { f: 1520, cut: true, s: (f) => ({ pos: [12, 8.5, 24 - pushK(f, 1520, 0.02)], look: [0, 3.0, 0], fov: 44, roll: 0.05 }) },
    { f: 1600, dur: 28, s: (f) => ({ pos: [14 - pushK(f, 1600, 0.02), 4.2, 18 - pushK(f, 1600, 0.02)], look: [0, 0.4, 0], fov: 38 }) },
  ],
  10: [
    // Twist: golden calm sea, floating toilet
    { f: 1720, s: (f) => ({ pos: [2.8, 2.1, 6.8 - pushK(f, 1720, 0.012)], look: [0, 0.6, 0], fov: 36, roll: 0.04 }) },
  ],
};

// 7-frame impact kicks on blast (f=802) and soda cap pop (f=1280)
const KICKS: { f: number; x: number; y: number }[] = [
  { f: BLAST_F + 2, x: 0.35, y: 0.28 },
  { f: POP_F, x: 0.25, y: 0.22 },
];

export const camAt = (id: number, f: number): Cam => {
  const c = run(CAMS[id] ?? CAMS[1], f);
  let dx = 0;
  let dy = 0;
  for (const k of KICKS) {
    const df = f - k.f;
    if (df >= 0 && df < 7) {
      const s = (df % 2 === 0 ? 1 : -1) * Math.exp(-df / 2.2);
      dx += k.x * s;
      dy += k.y * s;
    }
  }
  return {
    ...c,
    pos: [c.pos[0] + dx, c.pos[1] + dy, c.pos[2]],
    look: [c.look[0] + dx * 0.6, c.look[1] + dy * 0.6, c.look[2]],
  };
};

// ---------------- Depth of Field ----------------
export type Dof = { cInf: number; focus?: (f: number) => V3 };
export const dofAt = (f: number): Dof => {
  if (f >= 85 && f < 145) return { cInf: 14, focus: () => [0, 3.1, 0.3] };
  if (f >= 475 && f < 900) return { cInf: 12 };
  if (f >= 978 && f < 1180) return { cInf: 11 };
  if (f >= 1180 && f < 1330) return { cInf: 13 };
  if (f >= 1720) return { cInf: 13, focus: () => [0, 0.6, 0] };
  return { cInf: 0 };
};
