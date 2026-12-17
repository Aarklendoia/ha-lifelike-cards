import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({ entryPoints: ["src/remi/schedule.ts"], bundle: true, format: "esm", write: false });
const { bands, next, toRepeat, toMinute, toHHMM } = await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`);

const p = (name, time, days, face, enabled = true) => ({ name, minute: toMinute(time), days, face, volume: 0, enabled });
const week = [
  p("Bed", "20:00", ["sun", "mon", "tue", "wed", "thu"], "Sleepy"),
  p("Bed late", "20:30", ["fri", "sat"], "Sleepy"),
  p("Wake", "06:45", ["mon", "tue", "wed", "thu", "fri"], "Semi-Awake"),
  p("Up", "07:00", ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], "Awake"),
  p("Nap", "13:30", ["wed"], "Sleepy", false),
];

test("times and repeat days", () => {
  assert.equal(toMinute("06:45"), 405);
  assert.equal(toHHMM(405), "06:45");
  // The integration counts from Sunday, 0.
  assert.deepEqual(toRepeat(["mon", "fri", "sun"]), [0, 1, 5]);
});

test("each face lasts until the next programme, noon to noon", () => {
  // Monday night: awake until 20:00, asleep until 06:45, half awake until 07:00, awake until noon.
  assert.deepEqual(bands(week, 720, 1440).map((b) => [b.from, b.to, b.face]), [
    [0, 480, "Awake"], [480, 1125, "Sleepy"], [1125, 1140, "Semi-Awake"], [1140, 1440, "Awake"],
  ]);
  // Sunday night runs into Monday morning, across the end of the week; the disabled nap is left out.
  const sun = bands(week, 6 * 1440 + 720, 1440);
  assert.deepEqual(sun.map((b) => b.face), ["Awake", "Sleepy", "Semi-Awake", "Awake"]);
  assert.equal(bands([], 0, 1440).length, 0);
});

test("the next programme, round the week", () => {
  // Wednesday 2024-01-03 21:00 → Thursday 06:45.
  const n = next(week, new Date(2024, 0, 3, 21, 0));
  assert.equal(n.p.name, "Wake");
  assert.equal(n.in, 3 * 60 + 6 * 60 + 45);
  // Sunday 23:00 → Monday 06:45.
  assert.equal(next(week, new Date(2024, 0, 7, 23, 0)).in, 7 * 60 + 45);
});
