import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["src/roborock/map-parse.ts"], bundle: true, format: "esm", write: false });
const { parseMap } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString("base64")}`);

const [A, B, WALL, PATH, WHITE, CARPET] = [[252, 212, 81], [72, 201, 176], [93, 109, 126], [147, 194, 238], [255, 255, 255], [169, 247, 169]];
const C = 4, N = 60;

/** Two rooms of 20 × 20 cells split by a wall with a doorway, drawn the way the integration does. */
function house() {
  const px = new Uint8ClampedArray((N * C) ** 2 * 4);
  const cell = (x, y, c) => { for (let b = 0; b < C; b++) for (let a = 0; a < C; a++) px.set([...c, 255], ((y * C + b) * N * C + x * C + a) * 4); };
  for (let y = 9; y <= 30; y++) for (let x = 9; x <= 51; x++) cell(x, y, WALL);
  for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) { cell(x, y, A); cell(x + 21, y, B); }
  for (let y = 18; y < 22; y++) cell(30, y, A);
  for (let x = 12; x < 48; x++) cell(x, 20, PATH);
  for (let y = 24; y < 28; y++) for (let x = 14; x < 18; x++) if ((x + y) % 2) cell(x, y, CARPET);
  for (let y = 12; y < 16; y++) for (let x = 40; x < 44; x++) cell(x, y, WALL);
  for (let y = 11; y < 14; y++) for (let x = 11; x < 14; x++) cell(x, y, WHITE);
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) cell(x, y, WALL);
  // 50 mm per cell, the robot's y axis pointing up.
  const calibration = [[25500, 25500, 80, 160], [35500, 25500, 880, 160], [25500, 35500, 80, -640]].map(([a, b, c, d]) => ({ vacuum: { x: a, y: b }, map: { x: c, y: d } }));
  const box = (x0, y0, x1, y1) => ({ x0: 25500 + (x0 - 20) * 50, x1: 25500 + (x1 - 20) * 50, y0: 25500 - (y1 - 40) * 50, y1: 25500 - (y0 - 40) * 50 });
  return { width: N * C, height: N * C, data: px, calibration, rooms: { 3: box(10, 10, 30, 29), 7: box(31, 10, 50, 29) } };
}
const m = parseMap(house());
const at = (x, y) => m.grid[y * m.cols + x];
const inside = (rects, x, y) => rects.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);

test("every room gets its number, path and robot included", () => {
  assert.equal(at(12, 25), 3);
  assert.equal(at(45, 25), 7);
  assert.equal(at(20, 20), 3);
  assert.equal(at(40, 20), 7);
  assert.equal(at(12, 12), 3);
  assert.deepEqual(m.rooms.map((r) => r.id), [3, 7]);
  assert.ok(Math.abs(m.rooms[1].area - 1) < 0.02);
});
test("walls and furniture are told apart", () => {
  assert.ok(inside(m.walls, 30, 12));
  assert.ok(inside(m.walls, 9, 20));
  assert.ok(inside(m.furniture, 41, 13));
  assert.ok(!inside(m.walls, 41, 13));
  assert.equal(at(41, 13), 7);
});
test("what is seen far from the house is ignored", () => assert.deepEqual([m.bounds.x, m.bounds.y], [9, 9]));
test("a checkerboard rug becomes solid again", () => assert.equal(m.rooms[0].rugs.reduce((s, r) => s + r.w * r.h, 0) >= 12, true));
test("the robot is located", () => assert.deepEqual(m.robot, { x: 12.5, y: 12.5 }));
test("coordinates survive the round trip", () => {
  const v = m.toVacuum(20, 40);
  assert.deepEqual(v, { x: 25500, y: 25500 });
  assert.deepEqual(m.toCell(v.x, v.y), { x: 20, y: 40 });
});
