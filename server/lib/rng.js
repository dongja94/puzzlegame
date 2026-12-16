'use strict';

// Deterministic PRNG (mulberry32) so every puzzle can be reproduced from its seed.
function createRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(n) {
      return Math.floor(next() * n);
    },
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    },
    pick(arr) {
      return arr[Math.floor(next() * arr.length)];
    },
  };
}

function randomSeed() {
  return Math.floor(Math.random() * 2147483647);
}

module.exports = { createRng, randomSeed };
