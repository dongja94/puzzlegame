// 칠교 맞추기 — puzzle generator (pure ES module). Port of Android TangramGen: a catalogue of 21 targets,
// each given by one known solution. Same seed → same puzzle.
import { PIECES, ZONE } from './tangram-rules.js';

/**
 * Target spec "K x,y x,y …; …" with K in L M S Q P.
 * frame: 'A' as written; 'D' coordinates × √2 (pieces turned 45°, square upright); 'R' the 'A' figure turned 45°.
 */
const S = (name, frame, spec) => ({ name, frame, spec });

export const EASY_SHAPES = [
  S('정사각형', 'A', 'L 0,0 0,4 2,2; L 0,4 4,4 2,2; M 2,0 4,0 4,2; P 0,0 2,0 3,1 1,1; S 1,1 3,1 2,2; Q 2,2 3,1 4,2 3,3; S 3,3 4,2 4,4'),
  S('큰 삼각형', 'A', 'L 4,0 4,4 2,2; L 4,4 0,4 2,2; M 4,2 4,4 6,4; S 4,0 4,2 5,1; Q 4,2 5,1 6,2 5,3; S 5,3 6,2 7,3; P 5,3 7,3 8,4 6,4'),
  S('직사각형', 'D', 'L 0,0 2,0 0,2; L 2,2 0,2 2,0; M 2,0 4,0 3,1; S 2,1 2,0 3,1; Q 2,1 3,1 3,2 2,2; P 4,0 4,1 3,2 3,1; S 4,2 3,2 4,1'),
  S('사다리꼴', 'A', 'L 0,0 0,4 2,2; L 0,4 4,4 2,2; M 4,2 4,4 6,4; P 0,0 2,0 3,1 1,1; S 1,1 3,1 2,2; Q 2,2 3,1 4,2 3,3; S 3,3 4,2 4,4'),
  S('평행사변형', 'A', 'M 4,2 4,4 6,4; S 4,0 4,2 5,1; Q 4,2 5,1 6,2 5,3; S 5,3 6,2 7,3; P 5,3 7,3 8,4 6,4; L 8,4 4,4 6,6; L 8,4 8,8 6,6'),
  S('마름모', 'R', 'L 0,0 0,4 2,2; L 0,4 4,4 2,2; M 2,0 4,0 4,2; P 0,0 2,0 3,1 1,1; S 1,1 3,1 2,2; Q 2,2 3,1 4,2 3,3; S 3,3 4,2 4,4'),
];
export const MEDIUM_SHAPES = [
  S('직각삼각형', 'R', 'L 4,0 4,4 2,2; L 4,4 0,4 2,2; M 4,2 4,4 6,4; S 4,0 4,2 5,1; Q 4,2 5,1 6,2 5,3; S 5,3 6,2 7,3; P 5,3 7,3 8,4 6,4'),
  S('육각형', 'A', 'L 2,0 2,4 0,2; M 4,0 4,2 2,0; L 2,4 2,0 4,2; S 4,4 2,4 3,3; Q 4,2 5,3 4,4 3,3; P 5,3 5,1 4,0 4,2; S 5,3 5,1 6,2'),
  S('하트', 'A', 'L 2,0 2,4 0,2; L 2,4 2,0 4,2; M 4,4 2,4 4,2; S 2,4 4,4 3,5; Q 4,0 5,1 4,2 3,1; P 5,1 5,3 4,4 4,2; S 5,3 5,1 6,2'),
  S('집', 'D', 'L 2,2 0,2 2,0; M 1,2 3,2 2,3; S 1,3 1,2 2,3; Q 1,3 2,3 2,4 1,4; L 2,2 2,0 4,2; P 3,2 3,3 2,4 2,3; S 3,4 2,4 3,3'),
  S('물고기', 'A', 'L 2,0 2,4 0,2; L 2,0 6,0 4,2; S 2,2 2,0 3,1; Q 3,1 4,2 3,3 2,2; M 2,4 2,2 4,4; S 5,3 3,3 4,2; P 3,3 5,3 6,4 4,4'),
  S('방패', 'R', 'L 2,0 2,4 0,2; M 4,0 4,2 2,0; L 2,4 2,0 4,2; S 4,4 2,4 3,3; Q 4,2 5,3 4,4 3,3; P 5,3 5,1 4,0 4,2; S 5,3 5,1 6,2'),
  S('기울어진 평행사변형', 'R', 'M 4,2 4,4 6,4; S 4,0 4,2 5,1; Q 4,2 5,1 6,2 5,3; S 5,3 6,2 7,3; P 5,3 7,3 8,4 6,4; L 8,4 4,4 6,6; L 8,4 8,8 6,6'),
];
export const HARD_SHAPES = [
  S('고양이', 'A', 'Q 2,1 3,2 2,3 1,2; S 1,2 2,1 1,0; S 3,2 2,1 3,0; L 5,0 5,4 3,2; L 5,4 1,4 3,2; P 5,0 5,2 6,1 6,-1; M 1,4 3,4 1,6'),
  S('의자', 'D', 'S 0,0 1,0 0,1; M 1,0 1,2 0,1; P 1,3 1,2 0,1 0,2; L 0,4 0,2 2,4; Q 0,4 1,4 1,5 0,5; L 3,3 3,5 1,3; S 2,5 2,4 3,5'),
  S('사람', 'D', 'L 2,1 2,3 0,1; L 2,6 0,6 2,4; Q 1,0 2,0 2,1 1,1; M 1,4 1,2 2,3; P 2,3 2,4 1,5 1,4; S 2,1 3,1 2,2; S 2,6 2,5 3,6'),
  S('돛단배', 'A', 'M 0,2 0,4 2,4; S 0,0 0,2 1,1; Q 0,2 1,1 2,2 1,3; S 1,3 2,2 3,3; P 1,3 3,3 4,4 2,4; L 0,4 4,4 2,6; L 2,6 4,4 6,6'),
  S('작은 배', 'A', 'L 0,4 4,4 2,6; M 4,4 2,4 4,2; L 6,6 2,6 4,4; S 4,4 4,2 5,3; Q 5,3 6,4 5,5 4,4; P 8,4 6,4 5,5 7,5; S 5,5 7,5 6,6'),
  S('창고 딸린 집', 'R', 'M 0,0 2,0 0,2; L 2,0 2,4 0,2; S 2,4 2,6 1,5; L 2,4 2,0 4,2; P 3,3 3,5 2,6 2,4; Q 4,2 5,3 4,4 3,3; S 3,5 3,3 4,4'),
  S('새', 'R', 'L 2,2 2,6 0,4; L 4,0 4,4 2,2; S 2,4 2,2 3,3; Q 3,3 4,4 3,5 2,4; M 2,6 2,4 4,6; P 6,4 4,4 3,5 5,5; S 3,5 5,5 4,6'),
  S('로켓', 'D', 'L 1,4 -1,4 1,2; M 2,1 0,1 1,0; L 0,1 2,1 0,3; S 2,2 1,2 2,1; Q 1,2 2,2 2,3 1,3; P 1,3 2,3 3,4 2,4; S 1,4 1,3 2,4'),
];

export const shapes = (level) => (level === 'hard' ? HARD_SHAPES : level === 'medium' ? MEDIUM_SHAPES : EASY_SHAPES);

/** Solution polygons in world coordinates, centred in the target zone: [{k, poly:[{x,y}]}]. */
export function solutionOf(shape) {
  const r2 = Math.SQRT2;
  const raw = shape.spec.split(';').map((part) => {
    const tokens = part.trim().split(/\s+/);
    return {
      k: tokens[0],
      poly: tokens.slice(1).map((t) => {
        const [a, b] = t.split(',').map(Number);
        if (shape.frame === 'D') return { x: a * r2, y: b * r2 };
        if (shape.frame === 'R') return { x: (a - b) / r2, y: (a + b) / r2 };
        return { x: a, y: b };
      }),
    };
  });
  const all = raw.flatMap((r) => r.poly);
  const cx = (Math.min(...all.map((p) => p.x)) + Math.max(...all.map((p) => p.x))) / 2;
  const cy = (Math.min(...all.map((p) => p.y)) + Math.max(...all.map((p) => p.y))) / 2;
  const z = ZONE / 2;
  return raw.map(({ k, poly }) => ({ k, poly: poly.map((p) => ({ x: p.x - cx + z, y: p.y - cy + z })) }));
}

/** mulberry32 seeded PRNG → floats in [0, 1). */
function prng(seed) {
  // mix the seed first so that neighbouring seeds don't start alike
  let a = Number(seed) >>> 0;
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b) >>> 0;
  a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35) >>> 0;
  a = (a ^ (a >>> 16)) >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next(); next();
  return next;
}

export function generate(level, seed) {
  const rnd = prng(seed);
  const int = (n) => Math.floor(rnd() * n);
  const list = shapes(level);
  const shape = list[int(list.length)];
  const solution = solutionOf(shape);
  // tray pieces start lying flat (90° steps that keep them wide rather than tall)
  const rot = PIECES.map((k) => (k === 'M' || k === 'Q' ? 2 * int(4) : 4 * int(2)));
  const flip = PIECES.map((k) => k === 'P' && level !== 'easy' && rnd() < 0.5);
  return {
    name: shape.name,
    guide: level === 'easy',
    solution: solution.map(({ k, poly }) => ({ k, p: poly.flatMap((v) => [v.x, v.y]) })),
    rot,
    flip,
  };
}
