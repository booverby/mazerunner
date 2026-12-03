// Symbols: # wall, . floor, S start, E exit, a b c key, A B C matching locked door,
// M moving wall that starts raised, m moving wall that starts lowered, X monster spawn, H hiding place,
// L low wall: blocks walking, but players and monsters see over it.
// O wall with a see-through gap: blocks walking, but you can peek through it from corridor to corridor.
//   walls.holes.style picks the look: "leafy" hedge hole, "rubble" broken masonry, "icewindow" clear ice pane.
//   Only works in a wall one cell thick with floor on both sides and wall on the other two sides.
export function parseMaze(text) {
  const rows = text.replace(/\r/g, '').split('\n').filter((r) => r.length > 0);
  const width = Math.max(...rows.map((r) => r.length));
  const walls = [];
  const keys = [];
  const doors = [];
  const movers = [];
  const monsters = [];
  const hides = [];
  const lows = [];
  const holeMarks = [];
  let start = null;
  let exit = null;
  rows.forEach((row, z) => {
    for (let x = 0; x < width; x++) {
      const c = row[x] ?? '#';
      if (c === '#' || c === 'L' || c === 'O') walls.push({ x, z });
      if (c === 'L') lows.push({ x, z });
      else if (c === 'O') holeMarks.push({ x, z });
      else if (c === 'S') start = { x, z };
      else if (c === 'E') exit = { x, z };
      else if ('abc'.includes(c)) keys.push({ x, z, id: c });
      else if ('ABC'.includes(c)) doors.push({ x, z, id: c.toLowerCase() });
      else if (c === 'M' || c === 'm') movers.push({ x, z, startsUp: c === 'M' });
      else if (c === 'X') monsters.push({ x, z });
      else if (c === 'H') hides.push({ x, z });
    }
  });
  if (!start) throw new Error('The maze needs an S (start).');
  if (!exit) throw new Error('The maze needs an E (exit).');
  const wallSet = new Set(walls.map((w) => `${w.x},${w.z}`));
  const lowSet = new Set(lows.map((w) => `${w.x},${w.z}`));
  const maze = {
    width,
    height: rows.length,
    walls,
    start,
    exit,
    keys,
    doors,
    movers,
    monsters,
    hides,
    lows,
    holeMarks,
    holes: [],
    isLow: (x, z) => lowSet.has(`${x},${z}`),
    // Only the fixed walls; doors and moving walls are floor here and block through the level's entities.
    isWall: (x, z) => x < 0 || z < 0 || x >= width || z >= rows.length || wallSet.has(`${x},${z}`),
  };
  maze.holeAt = () => null;
  return maze;
}

function rng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 'x' or 'z' when (x, z) is a one-cell-thick straight wall with floor on both sides along that axis, else null.
export function holeAxis(maze, x, z) {
  const { width, height } = maze;
  if (x < 1 || z < 1 || x > width - 2 || z > height - 2) return null;
  const full = (cx, cz) => maze.isWall(cx, cz) && !maze.isLow?.(cx, cz);
  if (!full(x, z)) return null;
  const blocked = [maze.start, maze.exit, ...(maze.doors ?? []), ...(maze.movers ?? []), ...(maze.hides ?? [])];
  const isBlocked = (cx, cz) => blocked.some((b) => b && b.x === cx && b.z === cz);
  for (const s of [maze.start, maze.exit]) if (Math.abs(s.x - x) <= 1 && Math.abs(s.z - z) <= 1) return null;
  const floor = (cx, cz) => !maze.isWall(cx, cz) && !isBlocked(cx, cz);
  if (floor(x - 1, z) && floor(x + 1, z) && full(x, z - 1) && full(x, z + 1)) return 'x';
  if (floor(x, z - 1) && floor(x, z + 1) && full(x - 1, z) && full(x + 1, z)) return 'z';
  return null;
}

// Fills maze.holes from the O symbols plus { count, seed } picked from the valid thin walls, the same every time.
export function placeHoles(maze, { count = 0, seed = 1 } = {}) {
  const random = rng(Math.round(seed) * 7919 + 17);
  const holes = [];
  const taken = new Set();
  const near = (x, z) => holes.some((h) => Math.abs(h.x - x) <= 1 && Math.abs(h.z - z) <= 1);
  const add = (x, z, axis) => {
    const r = 0.3 + random() * 0.15, off = (random() - 0.5) * 0.6, y = 1.4 + random() * 0.15;
    // Its own random numbers, so the shape never changes which walls get holes.
    const shape = rng(x * 131 + z * 977 + Math.round(seed) * 31);
    holes.push({ x, z, axis, r, off, y, aspect: 0.6 + shape() * 0.55, corners: 5 + Math.floor(shape() * 3), turn: shape() * Math.PI * 2 });
    taken.add(`${x},${z}`);
  };
  for (const m of maze.holeMarks ?? []) {
    const axis = holeAxis(maze, m.x, m.z);
    if (axis) add(m.x, m.z, axis);
    else console.warn(`The O at column ${m.x + 1}, row ${m.z + 1} needs floor on two opposite sides and wall on the other two.`);
  }
  const options = [];
  for (let z = 0; z < maze.height; z++)
    for (let x = 0; x < maze.width; x++) {
      const axis = holeAxis(maze, x, z);
      if (axis && !taken.has(`${x},${z}`)) options.push({ x, z, axis });
    }
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  let left = Math.max(0, Math.round(count));
  for (const o of options) {
    if (left <= 0) break;
    if (near(o.x, o.z)) continue;
    add(o.x, o.z, o.axis);
    left--;
  }
  const byCell = new Map(holes.map((h) => [`${h.x},${h.z}`, h]));
  maze.holes = holes;
  maze.holeAt = (x, z) => byCell.get(`${x},${z}`) ?? null;
  return holes;
}
