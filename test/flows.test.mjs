import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({ entryPoints: ["src/energy/flows.ts"], bundle: true, format: "esm", write: false });
const { toWatts, topConsumers, along, spans, forecastBetween, currencySymbols } = await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`);

test("powers in watts", () => {
  assert.equal(toWatts(0.474, "kW"), 474);
  assert.equal(toWatts(452, "W"), 452);
  assert.equal(toWatts(12), 12);
});

test("the biggest consumers, and the rest of the house", () => {
  const devices = [
    { id: "a", name: "Freezer", power: 20 },
    { id: "b", name: "Heat pump", power: 263 },
    { id: "c", name: "Rack", power: 78 },
    { id: "d", name: "Hob", power: 9 },
    { id: "e", name: "TV", power: 0 },
  ];
  const { shown, other } = topConsumers(devices, 3, 476);
  assert.deepEqual(shown.map((d) => d.id), ["b", "c", "a"]);
  assert.equal(other, 115);
  // The car is drawn apart: it is not part of "others".
  assert.equal(topConsumers(devices, 3, 476, 100).other, 15);
  assert.equal(topConsumers(devices, 3, 300).other, 0);
  assert.equal(topConsumers(devices, 3, undefined).other, undefined);
});

test("position in the night", () => {
  assert.equal(along(5, 0, 10), 0.5);
  assert.equal(along(-1, 0, 10), 0);
  assert.equal(along(12, 0, 10), 1);
});

test("active stretches from a history", () => {
  const pts = [{ t: 0, v: 0 }, { t: 10, v: -2000 }, { t: 20, v: -1500 }, { t: 30, v: 0 }, { t: 40 }, { t: 50, v: -900 }];
  assert.deepEqual(spans(pts, 60, (v) => v < -100), [[10, 30], [50, 60]]);
  assert.deepEqual(spans(pts, 60, (v) => v < -100, 15), [[10, 30]]);
  assert.deepEqual(spans([], 60, () => true), []);
});

test("forecast energy between two times", () => {
  const wh = { "2026-12-16T09:00:00+01:00": 293, "2026-12-16T10:00:00+01:00": 382, "2026-12-17T10:00:00+01:00": 500 };
  const day = Date.parse("2026-12-16T00:00:00+01:00");
  assert.equal(forecastBetween(wh, day, day + 86400000), 675);
});

test("currency codes become symbols", () => {
  assert.equal(currencySymbols("0,1921 EUR/kWh", "fr"), "0,1921 €/kWh");
  assert.equal(currencySymbols("0.25 USD/kWh", "en"), "0.25 $/kWh");
  assert.equal(currencySymbols("12 kWh", "fr"), "12 kWh");
  assert.equal(currencySymbols("1 ZZZ/kWh", "fr"), "1 ZZZ/kWh");
});
