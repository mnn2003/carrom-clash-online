// Deterministic 2D circle physics for carrom.
// Fixed timestep, no Math.random — both clients simulate identically.

export const BOARD = 600; // logical px (square)
export const FRAME = 40; // wood frame
export const PLAY_MIN = FRAME;
export const PLAY_MAX = BOARD - FRAME;
export const POCKET_R = 22;
export const COIN_R = 12;
export const STRIKER_R = 16;
export const FRICTION = 0.985; // per step
export const STOP_V = 0.05;
export const DT = 1; // step unit (we tune speeds to this)

export const POCKETS: { x: number; y: number }[] = [
  { x: PLAY_MIN + 8, y: PLAY_MIN + 8 },
  { x: PLAY_MAX - 8, y: PLAY_MIN + 8 },
  { x: PLAY_MIN + 8, y: PLAY_MAX - 8 },
  { x: PLAY_MAX - 8, y: PLAY_MAX - 8 },
];

export type CoinType = "white" | "black" | "queen" | "striker";

export interface Piece {
  id: string;
  type: CoinType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  pocketed: boolean;
}

export function initialCoins(): Piece[] {
  // Standard center arrangement: queen at center, 9 white + 9 black around in two rings
  const cx = BOARD / 2;
  const cy = BOARD / 2;
  const pieces: Piece[] = [];
  pieces.push({
    id: "queen",
    type: "queen",
    x: cx,
    y: cy,
    vx: 0,
    vy: 0,
    r: COIN_R,
    pocketed: false,
  });
  // Inner ring of 6 (alternating)
  const r1 = COIN_R * 2 + 0.5;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pieces.push({
      id: `in_${i}`,
      type: i % 2 === 0 ? "white" : "black",
      x: cx + Math.cos(a) * r1,
      y: cy + Math.sin(a) * r1,
      vx: 0,
      vy: 0,
      r: COIN_R,
      pocketed: false,
    });
  }
  // Outer ring of 12
  const r2 = COIN_R * 4 + 1;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    pieces.push({
      id: `out_${i}`,
      type: i % 2 === 0 ? "white" : "black",
      x: cx + Math.cos(a) * r2,
      y: cy + Math.sin(a) * r2,
      vx: 0,
      vy: 0,
      r: COIN_R,
      pocketed: false,
    });
  }
  return pieces;
}

function resolveCollision(a: Piece, b: Piece) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const min = a.r + b.r;
  if (dist === 0 || dist >= min) return;
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = min - dist;
  // separate
  a.x -= nx * overlap * 0.5;
  a.y -= ny * overlap * 0.5;
  b.x += nx * overlap * 0.5;
  b.y += ny * overlap * 0.5;
  // relative velocity along normal
  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const velAlong = rvx * nx + rvy * ny;
  if (velAlong > 0) return; // separating
  const restitution = 0.92;
  const j = -(1 + restitution) * velAlong / 2; // equal mass
  const ix = j * nx;
  const iy = j * ny;
  a.vx -= ix;
  a.vy -= iy;
  b.vx += ix;
  b.vy += iy;
}

export interface StepResult {
  pocketedThisStep: Piece[];
  settled: boolean;
}

export function step(pieces: Piece[]): StepResult {
  const pocketedThisStep: Piece[] = [];
  // move
  for (const p of pieces) {
    if (p.pocketed) continue;
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    p.vx *= FRICTION;
    p.vy *= FRICTION;
    // wall collisions
    if (p.x - p.r < PLAY_MIN) {
      p.x = PLAY_MIN + p.r;
      p.vx = -p.vx * 0.85;
    }
    if (p.x + p.r > PLAY_MAX) {
      p.x = PLAY_MAX - p.r;
      p.vx = -p.vx * 0.85;
    }
    if (p.y - p.r < PLAY_MIN) {
      p.y = PLAY_MIN + p.r;
      p.vy = -p.vy * 0.85;
    }
    if (p.y + p.r > PLAY_MAX) {
      p.y = PLAY_MAX - p.r;
      p.vy = -p.vy * 0.85;
    }
    // stop tiny
    if (Math.abs(p.vx) < STOP_V) p.vx = 0;
    if (Math.abs(p.vy) < STOP_V) p.vy = 0;
    // pocket check
    for (const pk of POCKETS) {
      if (Math.hypot(p.x - pk.x, p.y - pk.y) < POCKET_R) {
        p.pocketed = true;
        p.vx = 0;
        p.vy = 0;
        pocketedThisStep.push(p);
        break;
      }
    }
  }
  // collisions (n^2 is fine for ~21 pieces)
  for (let i = 0; i < pieces.length; i++) {
    const a = pieces[i];
    if (a.pocketed) continue;
    for (let j = i + 1; j < pieces.length; j++) {
      const b = pieces[j];
      if (b.pocketed) continue;
      resolveCollision(a, b);
    }
  }
  const settled = pieces.every((p) => p.pocketed || (p.vx === 0 && p.vy === 0));
  return { pocketedThisStep, settled };
}

export function simulateShot(
  initial: Piece[],
  shot: { strikerX: number; strikerY: number; angle: number; power: number },
  maxSteps = 2000,
): { final: Piece[]; pocketed: Piece[] } {
  const pieces = initial.map((p) => ({ ...p }));
  // add striker
  const speed = shot.power; // already scaled
  const striker: Piece = {
    id: "striker",
    type: "striker",
    x: shot.strikerX,
    y: shot.strikerY,
    vx: Math.cos(shot.angle) * speed,
    vy: Math.sin(shot.angle) * speed,
    r: STRIKER_R,
    pocketed: false,
  };
  pieces.push(striker);
  const pocketedAll: Piece[] = [];
  for (let s = 0; s < maxSteps; s++) {
    const r = step(pieces);
    pocketedAll.push(...r.pocketedThisStep);
    if (r.settled) break;
  }
  return { final: pieces.filter((p) => p.id !== "striker"), pocketed: pocketedAll };
}
