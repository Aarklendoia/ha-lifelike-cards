/**
 * Rebuilds a usable floor plan from the PNG image of the Roborock integration.
 *
 * The image is drawn by vacuum-map-parser: flat colors without smoothing, one color per room, grey for walls
 * and obstacles, pale blue for the path. It is read back cell by cell (one cell = 5 cm).
 */

export interface CalibrationPoint {
  vacuum: { x: number; y: number };
  map: { x: number; y: number };
}
export interface RoomBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  name?: string | null;
}
export interface MapSource {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
  calibration: CalibrationPoint[];
  rooms: Record<string, RoomBox>;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface ParsedRoom {
  id: number;
  cells: number;
  /** Area in m². */
  area: number;
  rects: Rect[];
  rugs: Rect[];
  /** Point farthest from the edges: where the label has the most room. */
  label: { x: number; y: number; radius: number };
  box: Rect;
}
export interface ParsedMap {
  cols: number;
  rows: number;
  /** Room number per cell, 0 = off the map. */
  grid: Uint8Array;
  rooms: ParsedRoom[];
  walls: Rect[];
  furniture: Rect[];
  bounds: Rect;
  /** Path mask, at image resolution. */
  path: { width: number; height: number; mask: Uint8Array; empty: boolean };
  cellPx: number;
  robot?: { x: number; y: number };
  charger?: { x: number; y: number };
  toVacuum(x: number, y: number): { x: number; y: number };
  toCell(vx: number, vy: number): { x: number; y: number };
}

const CELL_MM = 50;
const rgb = (r: number, g: number, b: number) => (r << 16) | (g << 8) | b;
const PATH = rgb(147, 194, 238);
const WALL = rgb(93, 109, 126);
const CHARGER = rgb(102, 254, 218);
const CARPET = rgb(169, 247, 169);
const ROBOT = rgb(255, 255, 255);
/** Colors drawn over the floor: the room is inferred from the neighboring cells. */
const OVERLAY = new Set([PATH, ROBOT, CARPET, rgb(0, 0, 0), rgb(127, 127, 127), rgb(223, 223, 223), rgb(100, 196, 254)]);

const OUT = 0;
const FLOOR = 1;
const GREY = 2;
const FILL = 3;

/** Merges neighboring cells into rectangles, to limit the number of faces to draw. */
export function mergeRects(cols: number, rows: number, has: (i: number) => boolean): Rect[] {
  const done = new Uint8Array(cols * rows);
  const out: Rect[] = [];
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (done[i] || !has(i)) continue;
      let w = 1;
      while (x + w < cols && !done[i + w] && has(i + w)) w++;
      let h = 1;
      grow: while (y + h < rows) {
        for (let k = 0; k < w; k++) {
          const j = (y + h) * cols + x + k;
          if (done[j] || !has(j)) break grow;
        }
        h++;
      }
      for (let b = 0; b < h; b++) done.fill(1, (y + b) * cols + x, (y + b) * cols + x + w);
      out.push({ x, y, w, h });
    }
  return out;
}

function affine(points: CalibrationPoint[]) {
  const [a, b, c] = points;
  const ux = b.vacuum.x - a.vacuum.x, uy = b.vacuum.y - a.vacuum.y;
  const vx = c.vacuum.x - a.vacuum.x, vy = c.vacuum.y - a.vacuum.y;
  const det = ux * vy - uy * vx;
  if (!det) throw new Error("calibration");
  const solve = (k: "x" | "y") => {
    const p = b.map[k] - a.map[k], q = c.map[k] - a.map[k];
    const mx = (p * vy - q * uy) / det, my = (q * ux - p * vx) / det;
    return [mx, my, a.map[k] - mx * a.vacuum.x - my * a.vacuum.y];
  };
  return { X: solve("x"), Y: solve("y") };
}

export function parseMap(src: MapSource): ParsedMap {
  const { width: W, height: H, data } = src;
  const { X, Y } = affine(src.calibration);
  const cellPx = Math.max(1, Math.round(Math.hypot(X[0], Y[0]) * CELL_MM));
  const cols = Math.floor(W / cellPx), rows = Math.floor(H / cellPx), n = cols * rows;
  const toCell = (vx: number, vy: number) => ({
    x: (X[0] * vx + X[1] * vy + X[2]) / cellPx,
    y: (Y[0] * vx + Y[1] * vy + Y[2]) / cellPx,
  });
  const det = X[0] * Y[1] - X[1] * Y[0];
  const toVacuum = (x: number, y: number) => {
    const px = x * cellPx - X[2], py = y * cellPx - Y[2];
    return { x: Math.round((px * Y[1] - py * X[1]) / det), y: Math.round((py * X[0] - px * Y[0]) / det) };
  };

  // --- Reading the cells -------------------------------------------------
  const kind = new Uint8Array(n), color = new Int32Array(n).fill(-1), rug = new Uint8Array(n);
  const mask = new Uint8Array(W * H);
  let pathPixels = 0;
  let rx0 = Infinity, rx1 = -1, ry0 = Infinity, ry1 = -1, cx = 0, cy = 0, cn = 0;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const votes = new Map<number, number>();
      let grey = 0, over = 0;
      for (let b = 0; b < cellPx; b++)
        for (let a = 0; a < cellPx; a++) {
          const px = x * cellPx + a, py = y * cellPx + b, o = (py * W + px) * 4;
          if (data[o + 3] < 64) continue;
          const c = rgb(data[o], data[o + 1], data[o + 2]);
          if (c === CHARGER || data[o + 3] < 255) { cx += px; cy += py; cn++; continue; }
          if (c === WALL) { grey++; continue; }
          if (c === PATH) { mask[py * W + px] = 1; pathPixels++; }
          if (c === CARPET) rug[y * cols + x] = 1;
          if (c === ROBOT) { rx0 = Math.min(rx0, px); rx1 = Math.max(rx1, px); ry0 = Math.min(ry0, py); ry1 = Math.max(ry1, py); }
          if (OVERLAY.has(c)) { over++; continue; }
          votes.set(c, (votes.get(c) ?? 0) + 1);
        }
      const i = y * cols + x;
      let best = 0;
      for (const [c, v] of votes) if (v > best) { best = v; color[i] = c; }
      kind[i] = best && best >= grey ? FLOOR : grey ? GREY : over ? FILL : OUT;
      if (kind[i] !== FLOOR) color[i] = -1;
    }
  const robot = rx1 >= 0 ? { x: (rx0 + rx1 + 1) / 2 / cellPx, y: (ry0 + ry1 + 1) / 2 / cellPx } : undefined;
  const charger = cn ? { x: cx / cn / cellPx, y: cy / cn / cellPx } : undefined;

  // --- Color of each room ------------------------------------------
  const total = new Map<number, number>();
  for (let i = 0; i < n; i++) if (color[i] >= 0) total.set(color[i], (total.get(color[i]) ?? 0) + 1);
  const boxes = Object.entries(src.rooms ?? {}).map(([id, r]) => {
    const p = toCell(r.x0, r.y0), q = toCell(r.x1, r.y1);
    return {
      id: Number(id),
      x0: Math.round(Math.min(p.x, q.x)), y0: Math.round(Math.min(p.y, q.y)),
      x1: Math.round(Math.max(p.x, q.x)), y1: Math.round(Math.max(p.y, q.y)),
    };
  });
  const scores: { id: number; c: number; s: number }[] = [];
  for (const r of boxes) {
    const seen = new Map<number, number[]>();
    for (let y = Math.max(0, r.y0 - 1); y <= Math.min(rows - 1, r.y1 + 1); y++)
      for (let x = Math.max(0, r.x0 - 1); x <= Math.min(cols - 1, r.x1 + 1); x++) {
        const c = color[y * cols + x];
        if (c < 0) continue;
        const s = seen.get(c) ?? [0, x, y, x, y];
        seen.set(c, [s[0] + 1, Math.min(s[1], x), Math.min(s[2], y), Math.max(s[3], x), Math.max(s[4], y)]);
      }
    for (const [c, [k, ax, ay, bx, by]] of seen) {
      const union = (Math.max(bx, r.x1) - Math.min(ax, r.x0) + 1) * (Math.max(by, r.y1) - Math.min(ay, r.y0) + 1);
      const inter = (Math.min(bx, r.x1) - Math.max(ax, r.x0) + 1) * (Math.min(by, r.y1) - Math.max(ay, r.y0) + 1);
      scores.push({ id: r.id, c, s: (Math.max(0, inter) / union) * (k / total.get(c)!) });
    }
  }
  scores.sort((a, b) => b.s - a.s);
  const roomColor = new Map<number, number>();
  const owners = new Map<number, number[]>();
  for (const { id, c, s } of scores) {
    // Beyond sixteen rooms the palette repeats: a color may then belong to two rooms.
    if (roomColor.has(id) || (owners.has(c) && s < 0.25)) continue;
    roomColor.set(id, c);
    owners.set(c, [...(owners.get(c) ?? []), id]);
  }
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const grid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const ids = owners.get(color[i]);
    if (!ids) { if (kind[i] === FLOOR) kind[i] = FILL; continue; }
    const x = i % cols, y = (i / cols) | 0;
    const gap = (id: number) => {
      const b = byId.get(id)!;
      return Math.max(b.x0 - x, x - b.x1, 0) + Math.max(b.y0 - y, y - b.y1, 0);
    };
    grid[i] = ids.length === 1 ? ids[0] : ids.reduce((a, b) => (gap(b) < gap(a) ? b : a));
  }

  // --- Floor hidden by the path, the robot or a rug: the neighboring room spreads over it ---
  const around = [-1, 1, -cols, cols, -cols - 1, -cols + 1, cols - 1, cols + 1];
  const near = (i: number, d: number) => {
    const j = i + d;
    return j >= 0 && j < n && Math.abs((j % cols) - (i % cols)) <= 1 ? j : -1;
  };
  for (let changed = true; changed; ) {
    changed = false;
    const next: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      if (kind[i] !== FILL || grid[i]) continue;
      const v = new Map<number, number>();
      for (const d of around) {
        const j = near(i, d);
        if (j >= 0 && grid[j]) v.set(grid[j], (v.get(grid[j]) ?? 0) + 1);
      }
      let g = 0, m = 0;
      for (const [k, c] of v) if (c > m) { m = c; g = k; }
      if (g) next.push([i, g]);
    }
    for (const [i, g] of next) { grid[i] = g; changed = true; }
  }

  // --- Walls and obstacles --------------------------------------------------
  const solid = new Uint8Array(n); // 1 = wall, 2 = furniture
  const outside = (i: number) => !grid[i] && kind[i] !== GREY;
  const hit = (i: number, d: number) => {
    for (let j = near(i, d), k = 0; j >= 0 && k < 40; j = near(j, d), k++) {
      if (grid[j]) return grid[j];
      if (kind[j] !== GREY) return 0;
    }
    return 0;
  };
  // What the lidar sees through windows, far from any room, is not part of the house.
  const far: number[] = [];
  for (let i = 0; i < n; i++) {
    if (kind[i] !== GREY) continue;
    const x = i % cols, y = (i / cols) | 0;
    let close = false;
    for (let b = Math.max(0, y - 2); b <= Math.min(rows - 1, y + 2) && !close; b++)
      for (let a = Math.max(0, x - 2); a <= Math.min(cols - 1, x + 2); a++) if (grid[b * cols + a]) { close = true; break; }
    if (!close && !((hit(i, -1) && hit(i, 1)) || (hit(i, -cols) && hit(i, cols)))) far.push(i);
  }
  for (const i of far) kind[i] = OUT;
  for (let i = 0; i < n; i++) {
    if (kind[i] !== GREY) continue;
    const x = i % cols, y = (i / cols) | 0;
    const seen = new Set<number>();
    let open = false;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const a = x + dx, b = y + dy;
        const j = b * cols + a;
        const off = a < 0 || b < 0 || a >= cols || b >= rows;
        if (off) open = true;
        else if (grid[j]) seen.add(grid[j]);
        else if (outside(j)) open = true;
      }
    const l = hit(i, -1), r = hit(i, 1), u = hit(i, -cols), d = hit(i, cols);
    const apart = (l && r && l !== r) || (u && d && u !== d);
    solid[i] = open || seen.size > 1 || apart ? 1 : 2;
  }
  // A room open to the outside (bay window, door) gets a wall: the plan is always closed.
  for (let i = 0; i < n; i++) {
    if (!outside(i) || solid[i]) continue;
    if (around.some((d) => { const j = near(i, d); return j >= 0 && grid[j]; })) solid[i] = 1;
  }
  // Isolated obstacles (chair legs, lidar noise) clutter the map without telling anything.
  const seenSolid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (solid[i] !== 2 || seenSolid[i]) continue;
    const group = [i];
    seenSolid[i] = 1;
    for (let k = 0; k < group.length; k++)
      for (const d of around) {
        const j = near(group[k], d);
        if (j >= 0 && solid[j] === 2 && !seenSolid[j]) { seenSolid[j] = 1; group.push(j); }
      }
    if (group.length < 6) for (const j of group) solid[j] = 0;
  }
  // Under furniture, the floor belongs to the room.
  for (let pass = 0; pass < 60; pass++) {
    const next: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      if (grid[i] || kind[i] !== GREY || solid[i] === 1) continue;
      for (const d of around) { const j = near(i, d); if (j >= 0 && grid[j]) { next.push([i, grid[j]]); break; } }
    }
    if (!next.length) break;
    for (const [i, g] of next) grid[i] = g;
  }

  // --- Rooms ---------------------------------------------------------------
  const rooms: ParsedRoom[] = [];
  let bx0 = cols, by0 = rows, bx1 = 0, by1 = 0;
  for (let i = 0; i < n; i++)
    if (grid[i] || solid[i]) {
      const x = i % cols, y = (i / cols) | 0;
      bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x + 1); by0 = Math.min(by0, y); by1 = Math.max(by1, y + 1);
    }
  for (const { id } of boxes) {
    let cells = 0, x0 = cols, y0 = rows, x1 = 0, y1 = 0;
    const dist = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (grid[i] !== id) continue;
      cells++;
      const x = i % cols, y = (i / cols) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (!cells) continue;
    // Two-pass distance transform (1 / √2 chamfer).
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : dist[y * cols + x]);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        if (grid[y * cols + x] === id)
          dist[y * cols + x] = Math.min(at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.4, at(x + 1, y - 1) + 1.4);
    let label = { x: 0, y: 0, radius: 0 };
    for (let y = y1; y >= y0; y--)
      for (let x = x1; x >= x0; x--) {
        const i = y * cols + x;
        if (grid[i] !== id) continue;
        dist[i] = Math.min(dist[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.4, at(x - 1, y + 1) + 1.4);
        if (dist[i] > label.radius) label = { x: x + 0.5, y: y + 0.5, radius: dist[i] };
      }
    rooms.push({
      id, cells, label,
      area: cells * (CELL_MM / 1000) ** 2,
      rects: mergeRects(cols, rows, (i) => grid[i] === id),
      // Rugs are drawn as a checkerboard: an empty cell between two rug cells is part of the rug.
      rugs: mergeRects(cols, rows, (i) => grid[i] === id &&
        (!!rug[i] || around.slice(0, 4).filter((d) => { const j = near(i, d); return j >= 0 && rug[j]; }).length >= 2)),
      box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 },
    });
  }
  return {
    cols, rows, grid, rooms, cellPx, robot, charger, toCell, toVacuum,
    walls: mergeRects(cols, rows, (i) => solid[i] === 1),
    furniture: mergeRects(cols, rows, (i) => solid[i] === 2),
    bounds: { x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0 },
    path: { width: W, height: H, mask, empty: !pathPixels },
  };
}
