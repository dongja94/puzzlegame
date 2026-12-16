'use strict';

const http = require('http');
const { URL } = require('url');
const { randomSeed } = require('./lib/rng');
const sudoku = require('./lib/sudoku');
const sokoban = require('./lib/sokoban');
const { GAMES } = require('./lib/cards');

const PORT = parseInt(process.env.PORT || '8080', 10);
const LEVELS = ['easy', 'medium', 'hard'];
const POOL_SIZE = 3;

const generators = {
  sudoku: (level, seed) => sudoku.generate(level, seed),
  sokoban: (level, seed) => sokoban.generate(level, seed),
  ...GAMES,
};

// ---- small pre-generated pool so requests answer instantly ------------------
const pool = {};
const queue = [];
for (const g of Object.keys(generators)) for (const l of LEVELS) pool[`${g}:${l}`] = [];

function create(game, level, seed) {
  const t = Date.now();
  const puzzle = generators[game](level, seed);
  puzzle.id = `${game}-${level}-${seed}`;
  puzzle.generatedMs = Date.now() - t;
  return puzzle;
}

function scheduleRefill() {
  for (const k of Object.keys(pool)) {
    const queued = queue.filter((q) => q === k).length;
    for (let i = pool[k].length + queued; i < POOL_SIZE; i++) queue.push(k);
  }
}

function pump() {
  const k = queue.shift();
  if (k) {
    const [game, level] = k.split(':');
    try {
      pool[k].push(create(game, level, randomSeed()));
    } catch (e) {
      console.error('pool generation failed', k, e);
    }
  }
  setTimeout(pump, k ? 5 : 500);
}

// ---- HTTP -------------------------------------------------------------------
function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Content-Length': Buffer.byteLength(json),
  });
  res.end(json);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const parts = url.pathname.split('/').filter(Boolean); // api / puzzle / {game}

  if (url.pathname === '/' || url.pathname === '/api/health') {
    return send(res, 200, { ok: true, games: Object.keys(generators), levels: LEVELS });
  }
  if (parts[0] !== 'api' || parts[1] !== 'puzzle' || parts.length !== 3) {
    return send(res, 404, { error: 'not found. use /api/puzzle/{game}?level=easy|medium|hard' });
  }
  const game = parts[2];
  const level = url.searchParams.get('level') || 'easy';
  if (!generators[game]) return send(res, 400, { error: `unknown game '${game}'`, games: Object.keys(generators) });
  if (!LEVELS.includes(level)) return send(res, 400, { error: `unknown level '${level}'`, levels: LEVELS });

  try {
    const seedParam = url.searchParams.get('seed');
    let puzzle;
    if (seedParam !== null) {
      puzzle = create(game, level, parseInt(seedParam, 10) >>> 0);
    } else {
      puzzle = pool[`${game}:${level}`].shift() || create(game, level, randomSeed());
      scheduleRefill();
    }
    console.log(`${new Date().toISOString()} ${game}/${level} -> ${puzzle.id} (${puzzle.generatedMs}ms)`);
    send(res, 200, puzzle);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'generation failed' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Puzzle server listening on http://0.0.0.0:${PORT}`);
  console.log('  GET /api/puzzle/{sudoku|sokoban|klondike|spider|freecell|pyramid|tripeaks}?level=easy|medium|hard[&seed=N]');
  scheduleRefill();
  pump();
});
