import * as THREE from "three";
import { NOINK } from "./ink";
import {
  Pen,
  bodyFront,
  bodySide,
  Outfit,
  Expr,
  fxBurst,
  fxSplash,
  fxPuff,
  fxStars,
  fxRing,
  fxShadow,
  fxContact,
  SKINS,
} from "./toon";
import { cardShade, blobMaterial } from "./cardshade";
import { FPS, SubState, BLAST_F, POP_F, clamp01 } from "./story";

export type Req = { key: string; w: number; h: number; draw: (p: Pen) => void; tex?: THREE.CanvasTexture };

const MAX_TEX = 16;
export class Pool {
  private map = new Map<string, Req & { tex: THREE.CanvasTexture; used: number }>();
  private tick = 0;
  get(r: Req): THREE.CanvasTexture {
    const hit = this.map.get(r.key);
    if (hit) {
      hit.used = ++this.tick;
      return hit.tex;
    }
    if (this.map.size >= MAX_TEX) {
      let old: string | null = null;
      let best = 1e18;
      for (const [k, v] of this.map) if (v.used < best) { best = v.used; old = k; }
      if (old) {
        this.map.get(old)!.tex.dispose();
        this.map.delete(old);
      }
    }
    const c = document.createElement("canvas");
    c.width = r.w;
    c.height = r.h;
    const p = new Pen(c.getContext("2d")!);
    r.draw(p);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    this.map.set(r.key, { ...r, tex, used: ++this.tick });
    return tex;
  }
  dispose() {
    for (const v of this.map.values()) v.tex.dispose();
    this.map.clear();
  }
}

export const SU = 0.00216;

const cardMat = (m: THREE.MeshLambertMaterial, tex: THREE.CanvasTexture) => {
  if (m.map !== tex) {
    m.map = tex;
    m.needsUpdate = true;
  }
};

export class Actor {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshLambertMaterial;
  constructor() {
    const g = new THREE.PlaneGeometry(1, 1);
    g.translate(0, 0.5, 0);
    this.mat = new THREE.MeshLambertMaterial({ transparent: true, alphaTest: 0.45, side: THREE.DoubleSide });
    cardShade(this.mat);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.layers.set(NOINK);
    this.mesh.castShadow = true;
  }
  set(tex: THREE.CanvasTexture, x: number, y: number, z: number, cw: number, ch: number, scale = 1, flip = false) {
    cardMat(this.mat, tex);
    this.mesh.position.set(x, y, z);
    this.mesh.scale.set((flip ? -1 : 1) * cw * SU * scale, ch * SU * scale, 1);
    this.mesh.visible = true;
  }
}

export class Fx {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshBasicMaterial;
  readonly blob: THREE.MeshBasicMaterial;
  constructor() {
    const g = new THREE.PlaneGeometry(1, 1);
    this.mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.blob = blobMaterial(new THREE.Texture());
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.layers.set(NOINK);
    this.mesh.renderOrder = 2;
  }
  set(tex: THREE.CanvasTexture, x: number, y: number, z: number, w: number, h: number, flat = false, rot = 0, soft = false) {
    if (flat && soft) {
      if (tex.generateMipmaps) {
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
      }
      this.blob.map = tex;
      this.blob.needsUpdate = true;
      this.mesh.material = this.blob;
      this.mesh.renderOrder = 0.5;
    } else {
      if (this.mat.map !== tex) {
        this.mat.map = tex;
        this.mat.needsUpdate = true;
      }
      this.mat.alphaTest = soft ? 0.01 : 0.05;
      this.mesh.material = this.mat;
      this.mesh.renderOrder = 2;
    }
    this.mesh.position.set(x, y, z);
    this.mesh.scale.set(w, h, 1);
    this.mesh.rotation.set(flat ? -Math.PI / 2 : 0, 0, rot);
    this.mesh.visible = true;
  }
}

export type Place = {
  req: Req;
  x: number;
  y: number;
  z: number;
  scale?: number;
  flip?: boolean;
  shadow?: number;
};
export type FxPlace = {
  key: string;
  cw: number;
  ch: number;
  draw: (p: Pen) => void;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  flat?: boolean;
  rot?: number;
  soft?: boolean;
};
export type CamInfo = { pos: THREE.Vector3; right: THREE.Vector3; sun?: THREE.Vector3 };
export type Stage = { places: Place[]; fx: FxPlace[] };

// ---------------- Naval Outfits ----------------
const CAPTAIN: Outfit = {
  jacket: "#1f2b3d",
  pants: "#192130",
  boots: "#18151c",
  hat: "cap",
  cap: "#1f2b3d",
  buttons: "#e8c45a",
  belt: "#18151c",
  sash: null,
  moustache: "#4a3020",
  build: "stout",
  skin: SKINS[0],
};

const sailor = (v = 0): Outfit => ({
  jacket: v % 2 === 0 ? "#2e4159" : "#3a506b",
  pants: "#233042",
  boots: "#18151c",
  hat: "cap",
  cap: "#efeae0",
  buttons: "#d9dde0",
  belt: "#18151c",
  skin: SKINS[(v + 1) % SKINS.length],
});

const blinkAt = (f: number, seed: number) => {
  const cyc = (f + seed * 37) % 62;
  return cyc < 4 ? (cyc === 0 || cyc === 3 ? 0.5 : 1) : 0;
};

const frontPlace = (
  key: string,
  o: Outfit,
  expr: Expr,
  x: number,
  y: number,
  z: number,
  f: number,
  seed: number,
  opts: { walk?: number; mode?: "march" | "stroll" | "stand" | "sit" | "fall"; wave?: number; tilt?: number; scale?: number } = {}
): Place => {
  const blink = blinkAt(f, seed);
  const phase = opts.walk ?? 0;
  return {
    req: {
      key: `${key}_${expr}_${blink.toFixed(1)}_${opts.mode ?? "stand"}_${Math.round(phase * 8)}_${Math.round((opts.wave ?? 0) * 4)}`,
      w: 600,
      h: 1000,
      draw: (p) =>
        bodyFront(p, o, {
          seed,
          expr,
          blink,
          phase,
          mode: opts.mode ?? "stand",
          tilt: opts.tilt ?? 0,
          wave: opts.wave,
        }),
    },
    x,
    y,
    z,
    scale: opts.scale ?? 1,
    shadow: 0.55,
  };
};

const sidePlace = (
  key: string,
  o: Outfit,
  expr: Expr,
  x: number,
  y: number,
  z: number,
  f: number,
  seed: number,
  flip = false,
  phase = 0
): Place => {
  const blink = blinkAt(f, seed);
  return {
    req: {
      key: `${key}_s_${expr}_${blink.toFixed(1)}_${Math.round(phase * 8)}`,
      w: 600,
      h: 1000,
      draw: (p) => bodySide(p, o, { seed, expr, blink, phase, mode: phase > 0 ? "march" : "stand" }),
    },
    x,
    y,
    z,
    flip,
    shadow: 0.55,
  };
};

export const stageU1206 = (id: number, f: number, st: SubState, cam: CamInfo): Stage => {
  const t = f / FPS;
  const places: Place[] = [];
  const fx: FxPlace[] = [];

  if (id === 1 || id === 2 || id === 6 || id === 9) {
    const deckY = st.subY + 1.55;
    const towerY = st.subY + 3.05;
    if (id !== 6) {
      places.push(
        frontPlace("cap_ext", CAPTAIN, id === 9 ? "shock" : "stern", -0.3, towerY, 0.1, f, 1, {
          wave: id === 9 ? 1 : undefined,
        })
      );
    }
    if (id === 2 || id === 9) {
      const scram = id === 9 ? Math.sin(t * 9) * 0.25 : 0;
      places.push(
        sidePlace("sail1_ext", sailor(0), id === 9 ? "shock" : "neutral", 2.1 + scram, deckY, 0.25, f, 2, id === 9, id === 9 ? (t * 2) % 1 : 0)
      );
      places.push(
        frontPlace("sail2_ext", sailor(1), id === 9 ? "nervous" : "neutral", -2.4, deckY, 0.2, f, 3, {
          wave: id === 9 ? 0.8 : undefined,
        })
      );
    }
  }

  if (id === 3) {
    places.push(frontPlace("sail_manual", sailor(0), "nervous", -0.6, 0.95, 0.35, f, 2, { tilt: 0.08 }));
  }

  if (id === 4) {
    places.push(frontPlace("cap_wait", CAPTAIN, "nervous", -1.15, 0.95, 0.45, f, 1, { tilt: 0.06 }));
    places.push(
      frontPlace("sail_valve", sailor(0), f >= 710 ? "grin" : "neutral", 0.55, 0.95, 0.25, f, 2, {
        wave: f >= 680 ? 0.5 : undefined,
      })
    );
  }

  if (id === 5) {
    const u = clamp01((f - BLAST_F) / 14);
    places.push(
      frontPlace("cap_blast", CAPTAIN, "shock", -1.15 - u * 0.85, 0.95 + Math.sin(u * Math.PI) * 0.35, 0.45, f, 1, {
        mode: "fall",
        tilt: -0.25 * u,
      })
    );
    places.push(
      frontPlace("sail_blast", sailor(0), "shock", 0.55 + u * 0.95, 0.95 + Math.sin(u * Math.PI) * 0.3, 0.3, f, 2, {
        mode: "fall",
        tilt: 0.22 * u,
      })
    );
    if (f >= BLAST_F) {
      const bt = ((f - BLAST_F) / 18) % 1;
      fx.push({
        key: `splash_${Math.round(bt * 12)}`,
        cw: 420,
        ch: 420,
        draw: (p) => fxSplash(p, bt),
        x: 0.1,
        y: 1.9,
        z: 0.6,
        w: 2.2,
        h: 2.2,
      });
      fx.push({
        key: `stars_${Math.round(bt * 12)}`,
        cw: 260,
        ch: 200,
        draw: (p) => fxStars(p, bt),
        x: -1.8,
        y: 2.55,
        z: 0.55,
        w: 1.1,
        h: 0.85,
      });
    }
  }

  if (id === 7) {
    const cough = Math.sin(t * 7) * 0.08;
    places.push(
      frontPlace("sail_gas", sailor(1), "dazed", -1.1, -1.2, 0.45, f, 3, {
        wave: 0.9,
        tilt: cough - 0.1,
      })
    );
    const gt = ((f - 978) / 28) % 1;
    fx.push({
      key: `puff_${Math.round(gt * 10)}`,
      cw: 300,
      ch: 300,
      draw: (p) => fxPuff(p, gt),
      x: 0.5,
      y: -0.3 + gt * 0.9,
      z: 0.6,
      w: 1.8,
      h: 1.8,
    });
  }

  if (id === 8 && f >= POP_F && f < POP_F + 28) {
    const bt = (f - POP_F) / 28;
    fx.push({
      key: `burst_${Math.round(bt * 14)}`,
      cw: 420,
      ch: 420,
      draw: (p) => fxBurst(p, bt, "#fff3b0", 12, 40, 210),
      x: 0,
      y: 3.15 + bt * 0.4,
      z: 0.4,
      w: 2.3,
      h: 2.3,
    });
    fx.push({
      key: `ring_${Math.round(bt * 14)}`,
      cw: 420,
      ch: 420,
      draw: (p) => fxRing(p, bt),
      x: 0,
      y: 3.15,
      z: 0.35,
      w: 2.0,
      h: 2.0,
    });
  }

  return { places, fx };
};
