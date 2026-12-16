// Draws a made-up two-floor home the way the Roborock integration draws its map images, for the test bench
// and the README screenshots. Run: node dev/demo/generate.mjs (writes maps.json and the PNGs next to this file).
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const DIR = new URL(".", import.meta.url);
const C = 4; // pixels per 5 cm cell, as in the integration's images
const WALL = [93, 109, 126], PATH = [147, 194, 238], CHARGER = [102, 254, 218], CARPET = [169, 247, 169], ROBOT = [255, 255, 255];
const COLORS = [[252, 212, 81], [72, 201, 176], [171, 135, 214], [246, 140, 110], [118, 176, 247], [235, 160, 205]];

function png(w, h, rgba) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (b) => { let c = ~0; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); out.write(type, 4, "ascii"); data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/**
 * rooms: [name, x0, y0, x1, y1] in cells, neighbors sharing an edge; doors: [x0, y0, x1, y1, room index] carved
 * through the walls; furniture: grey blocks; rug, path (lawnmower strokes over a box), charger and robot cells.
 */
function floor({ file, name, cols, rows, rooms, doors, furniture, rug, path, charger, robot }) {
  const W = cols * C, H = rows * C, px = new Uint8ClampedArray(W * H * 4);
  const dot = (x, y, c) => px.set([...c, 255], (y * W + x) * 4);
  const cell = (x, y, c) => { for (let b = 0; b < C; b++) for (let a = 0; a < C; a++) dot(x * C + a, y * C + b, c); };
  const box = (x0, y0, x1, y1, c) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cell(x, y, c); };
  const xs = rooms.flatMap((r) => [r[1], r[3]]), ys = rooms.flatMap((r) => [r[2], r[4]]);
  box(Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2, WALL);
  rooms.forEach(([, x0, y0, x1, y1], i) => box(x0 + 1, y0 + 1, x1 - 1, y1 - 1, COLORS[i]));
  for (const [x0, y0, x1, y1, i] of doors) box(x0, y0, x1, y1, COLORS[i]);
  for (const f of furniture) box(...f, WALL);
  if (rug) for (let y = rug[1]; y < rug[3]; y++) for (let x = rug[0]; x < rug[2]; x++) if ((x + y) % 2) cell(x, y, CARPET);
  for (const [x0, y0, x1, y1] of path ?? [])
    for (let y = y0 * C, k = 0; y < y1 * C; y += 3 * C, k++) {
      for (let x = x0 * C; x < x1 * C; x++) dot(x, y, PATH);
      const turn = k % 2 ? x0 * C : x1 * C - 1;
      for (let t = y; t < Math.min(y + 3 * C, y1 * C); t++) dot(turn, t, PATH);
    }
  box(...charger, CHARGER);
  box(...robot, ROBOT);
  writeFileSync(new URL(file, DIR), png(W, H, px));
  // 50 mm per cell, the robot's y axis pointing up; cell (20, rows - 20) is (25500, 25500).
  const oy = rows - 20;
  const vac = (x, y) => ({ x: 25500 + (x - 20) * 50, y: 25500 - (y - oy) * 50 });
  const calibration_points = [[25500, 25500, 20, oy], [35500, 25500, 220, oy], [25500, 35500, 20, oy - 200]]
    .map(([vx, vy, x, y]) => ({ vacuum: { x: vx, y: vy }, map: { x: x * C, y: y * C } }));
  const boxes = {}, names = {};
  rooms.forEach(([n, x0, y0, x1, y1], i) => {
    const a = vac(x0, y1), b = vac(x1, y0);
    boxes[i + 1] = { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
    names[i + 1] = n;
  });
  return { png: file, w: W, h: H, floor: name, calibration_points, rooms: boxes, names, start: vac(robot[0], robot[1]) };
}

// Ground floor, 10 m × 8 m.
const ground = floor({
  file: "ground.png", name: "Ground floor", cols: 220, rows: 180,
  rooms: [["Living room", 10, 10, 120, 95], ["Kitchen", 120, 10, 210, 95], ["Hallway", 10, 95, 210, 115], ["Bedroom", 10, 115, 90, 170], ["Bathroom", 90, 115, 135, 170], ["Office", 135, 115, 210, 170]],
  doors: [[119, 30, 121, 75, 0], [60, 94, 76, 96, 0], [160, 94, 176, 96, 1], [40, 114, 56, 116, 3], [104, 114, 120, 116, 4], [160, 114, 176, 116, 5]],
  furniture: [[16, 13, 64, 27], [180, 13, 207, 40], [145, 45, 175, 70], [25, 140, 65, 168], [175, 150, 207, 167]],
  rug: [30, 40, 85, 75],
  path: [[14, 30, 116, 90], [14, 98, 206, 112]],
  charger: [11, 60, 13, 68],
  robot: [14, 61, 20, 67],
});
// Upstairs, 7 m × 5 m.
const upstairs = floor({
  file: "upstairs.png", name: "Upstairs", cols: 170, rows: 130,
  rooms: [["Landing", 10, 10, 50, 110], ["Kids' room", 50, 10, 150, 60], ["Guest room", 50, 60, 110, 110], ["Shower room", 110, 60, 150, 110]],
  doors: [[49, 25, 51, 41, 0], [49, 75, 51, 91, 0], [109, 80, 111, 96, 2]],
  furniture: [[110, 13, 147, 30], [55, 85, 85, 107]],
  path: [[54, 14, 146, 56]],
  charger: [11, 50, 13, 58],
  robot: [14, 51, 20, 57],
});
writeFileSync(new URL("maps.json", DIR), JSON.stringify([ground, upstairs], null, 1) + "\n");
