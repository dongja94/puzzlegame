// Box pushing rules (no DOM) — same as the Android SokobanRules.
// Level: { width, height, walls:Set, floor:Set, goals:Set }   State: { player, boxes:number[] (sorted), moves, pushes, lastDir }

export function parse(rows) {
  const height = rows.length;
  const width = Math.max(...rows.map((r) => r.length));
  const walls = new Set(), floor = new Set(), goals = new Set(), boxes = [];
  let player = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    switch (rows[y][x] ?? '_') {
      case '#': walls.add(i); break;
      case ' ': case '-': floor.add(i); break;
      case '.': floor.add(i); goals.add(i); break;
      case '$': floor.add(i); boxes.push(i); break;
      case '*': floor.add(i); boxes.push(i); goals.add(i); break;
      case '@': floor.add(i); player = i; break;
      case '+': floor.add(i); goals.add(i); player = i; break;
      default: break;
    }
  }
  return { level: { width, height, walls, floor, goals }, state: { player, boxes: boxes.sort((a, b) => a - b), moves: 0, pushes: 0, lastDir: 2 } };
}

/** dir: 0=up 1=right 2=down 3=left. Returns the new state or null when blocked. */
export function move(lv, s, dir) {
  const d = [-lv.width, 1, lv.width, -1][dir];
  // stepping off the left/right edge would wrap rows; walls surround every level, but check anyway
  const col = s.player % lv.width;
  if ((dir === 1 && col === lv.width - 1) || (dir === 3 && col === 0)) return null;
  const next = s.player + d;
  if (!lv.floor.has(next)) return null;
  if (s.boxes.includes(next)) {
    const beyond = next + d;
    if (!lv.floor.has(beyond) || s.boxes.includes(beyond)) return null;
    const boxes = s.boxes.map((b) => (b === next ? beyond : b)).sort((a, b) => a - b);
    return { player: next, boxes, moves: s.moves + 1, pushes: s.pushes + 1, lastDir: dir };
  }
  return { ...s, player: next, moves: s.moves + 1, lastDir: dir };
}

export const solved = (lv, s) => s.boxes.every((b) => lv.goals.has(b));

export function encode(s) {
  return { player: s.player, boxes: s.boxes.slice(), moves: s.moves, pushes: s.pushes, lastDir: s.lastDir };
}

/** Throws when the save does not fit this level. */
export function decode(o, lv, initial) {
  const player = o.player | 0;
  const boxes = (o.boxes || []).map((b) => b | 0).sort((a, b) => a - b);
  if (!lv.floor.has(player)) throw new Error('bad player');
  if (boxes.length !== initial.boxes.length || new Set(boxes).size !== boxes.length) throw new Error('bad boxes');
  if (boxes.some((b) => !lv.floor.has(b) || b === player)) throw new Error('bad boxes');
  return { player, boxes, moves: Math.max(0, o.moves | 0), pushes: Math.max(0, o.pushes | 0), lastDir: (o.lastDir | 0) & 3 };
}
