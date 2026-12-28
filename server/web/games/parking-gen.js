// 주차장 탈출 generator (pure ES module) — port of ParkingGen in the Android app.
// Reverse construction: a car is parked only if it could drive out past the cars parked so far,
// so removing them in reverse order always works and every lot is solvable.
import { cells, canExit } from './parking-rules.js';

export const COLORS = 8;

const SPECS = {
  easy: { size: 6, cars: 9, truck: 0 },
  medium: { size: 7, cars: 14, truck: 0.15 },
  hard: { size: 8, cars: 20, truck: 0.25 },
};

/** mulberry32 seeded PRNG: next() in [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n) => Math.floor(next() * n), bool: () => next() < 0.5 };
}

function build(sp, r) {
  const w = sp.size;
  const occ = new Array(w * w).fill(false);
  const cars = [];
  let tries = 0;
  while (cars.length < sp.cars && tries < 4000) {
    tries++;
    const len = r.next() < sp.truck ? 3 : 2;
    const hor = r.bool();
    const x = r.int(hor ? w - len + 1 : w);
    const y = r.int(hor ? w : w - len + 1);
    const car = { id: cars.length, x, y, len, h: hor, f: r.bool() ? 1 : -1, c: r.int(COLORS) };
    if (cells(car).some(([cx, cy]) => occ[cy * w + cx])) continue;
    if (!canExit(w, w, cars, car)) continue;
    cars.push(car);
    for (const [cx, cy] of cells(car)) occ[cy * w + cx] = true;
  }
  return cars;
}

export function generate(level, seed) {
  const sp = SPECS[level];
  if (!sp) throw new Error(`unknown level ${level}`);
  const r = rng(seed);
  let best = null;
  let bestFree = Infinity;
  // keep the fullest lot with the fewest cars that can leave right away
  for (let i = 0; i < 40; i++) {
    const cars = build(sp, r);
    if (cars.length < sp.cars - 1) continue;
    const free = cars.filter((c) => canExit(sp.size, sp.size, cars, c)).length;
    if (free < bestFree) { best = cars; bestFree = free; }
  }
  const cars = best || build(sp, r);
  return {
    w: sp.size,
    h: sp.size,
    cars: cars.map((c) => ({ x: c.x, y: c.y, len: c.len, h: c.h, f: c.f, c: c.c })),
  };
}
