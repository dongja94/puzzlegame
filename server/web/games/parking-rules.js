// 주차장 탈출 rules (pure, no DOM) — same as ParkingRules in the Android app.
// A car: { id, x, y, len, h (horizontal), f (front: +1 right/down, -1 left/up), c (colour) }; (x, y) is its top-left cell.
// State: { cars: [car...] (still in the lot), gone: { id: dir }, moves }.

export function cells(car) {
  const out = [];
  for (let i = 0; i < car.len; i++) out.push(car.h ? [car.x + i, car.y] : [car.x, car.y + i]);
  return out;
}

export function occupies(car, cx, cy) {
  return car.h ? cy === car.y && cx >= car.x && cx < car.x + car.len : cx === car.x && cy >= car.y && cy < car.y + car.len;
}

/** Drives [car] along its axis in dir (+1/-1) past free cells → { steps, exits }. */
export function drive(w, h, cars, car, dir) {
  const occ = new Set();
  for (const c of cars) if (c.id !== car.id) for (const [cx, cy] of cells(c)) occ.add(cy * w + cx);
  let steps = 0;
  for (;;) {
    const lead = dir > 0 ? car.len + steps : -steps - 1;
    const cx = car.h ? car.x + lead : car.x;
    const cy = car.h ? car.y : car.y + lead;
    if (cx < 0 || cx >= w || cy < 0 || cy >= h) return { steps, exits: true };
    if (occ.has(cy * w + cx)) return { steps, exits: false };
    steps++;
  }
}

export const canExit = (w, h, cars, car) => drive(w, h, cars, car, 1).exits || drive(w, h, cars, car, -1).exits;

/** Moves car [id] in dir; returns the new state or null when it cannot move at all. */
export function move(w, h, s, id, dir) {
  const car = s.cars.find((c) => c.id === id);
  if (!car) return null;
  const { steps, exits } = drive(w, h, s.cars, car, dir);
  if (exits) return { cars: s.cars.filter((c) => c.id !== id), gone: { ...s.gone, [id]: dir }, moves: s.moves + 1 };
  if (steps === 0) return null;
  const d = steps * dir;
  const moved = car.h ? { ...car, x: car.x + d } : { ...car, y: car.y + d };
  return { cars: s.cars.map((c) => (c.id === id ? moved : c)), gone: s.gone, moves: s.moves + 1 };
}

export function parse(puzzle) {
  const w = puzzle.w, h = puzzle.h;
  if (!Number.isInteger(w) || !Number.isInteger(h) || !Array.isArray(puzzle.cars)) throw new Error('bad puzzle');
  const cars = puzzle.cars.map((o, i) => ({ id: i, x: o.x, y: o.y, len: o.len, h: !!o.h, f: o.f, c: o.c }));
  return { w, h, cars, initial: { cars, gone: {}, moves: 0 } };
}

/** Progress for "이어서 하기" (same shape as the app's ParkingSave). */
export function encode(s) {
  return { cars: s.cars.map((c) => ({ id: c.id, x: c.x, y: c.y })), gone: { ...s.gone }, moves: s.moves };
}

export function decode(o, w, h, allCars) {
  const byId = new Map(allCars.map((c) => [c.id, c]));
  if (!o || !Array.isArray(o.cars) || typeof o.gone !== 'object' || o.gone === null) throw new Error('bad save');
  const cars = o.cars.map((c) => {
    const car = byId.get(c.id);
    if (!car || !Number.isInteger(c.x) || !Number.isInteger(c.y)) throw new Error('bad car');
    // a car only slides along its own axis
    return car.h ? { ...car, x: c.x } : { ...car, y: c.y };
  });
  const gone = {};
  for (const [k, d] of Object.entries(o.gone)) {
    const id = Number(k);
    if (!byId.has(id) || (d !== 1 && d !== -1)) throw new Error('bad gone');
    gone[id] = d;
  }
  const ids = new Set(cars.map((c) => c.id));
  if (ids.size !== cars.length || cars.some((c) => c.id in gone) || cars.length + Object.keys(gone).length !== allCars.length) throw new Error('bad ids');
  const occ = new Set();
  for (const c of cars) for (const [cx, cy] of cells(c)) {
    if (cx < 0 || cx >= w || cy < 0 || cy >= h || occ.has(cy * w + cx)) throw new Error('bad position');
    occ.add(cy * w + cx);
  }
  return { cars, gone, moves: Number.isInteger(o.moves) ? o.moves : 0 };
}
