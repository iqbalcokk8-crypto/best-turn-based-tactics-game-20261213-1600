// A tiny seeded random generator. Battles roll hit and crit dice through this, so a
// screenshot staged with ?seed= always shows the same battle, and the headless
// autoplayer can replay a mission exactly.

export function makeRng(seed) {
  let state = (seed >>> 0) || 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    roll100: () => 1 + Math.floor(next() * 100),
    pick: (list) => list[Math.floor(next() * list.length)],
  };
}

// Deterministic per-tile hash for terrain speckles: same tile, same freckles, every frame.
export function tileHash(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 974634211) >>> 0;
  h = (h ^ (h >> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}
