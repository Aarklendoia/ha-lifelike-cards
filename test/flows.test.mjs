import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({ entryPoints: ["src/energy/flows.ts"], bundle: true, format: "esm", write: false });
const { toWatts, topConsumers, along, spans, forecastBetween, currencySymbols, dotMotion, split, toLitresPerMinute } = await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`);

test("powers in watts", () => {
  assert.equal(toWatts(0.474, "kW"), 474);
  assert.equal(toWatts(452, "W"), 452);
  assert.equal(toWatts(12), 12);
});

test("flow rates in litres per minute", () => {
  assert.equal(toLitresPerMinute(12, "L/min"), 12);
  assert.equal(toLitresPerMinute(0.6, "m³/h"), 10);
  assert.equal(toLitresPerMinute(120, "L/h"), 2);
  assert.equal(toLitresPerMinute(0.5, "L/s"), 30);
  assert.equal(toLitresPerMinute(3), 3);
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

test("dots move faster with a bigger share of the flows", () => {
  const slow = dotMotion(14, 120, 450), fast = dotMotion(400, 120, 450);
  assert.ok(slow.dur >= fast.dur * 2.5);
  assert.ok(fast.r > slow.r);
  assert.equal(dotMotion(-400, 120, 450).dur, fast.dur);
  assert.equal(dotMotion(4000, 120, 450).dur, dotMotion(450, 120, 450).dur);
  assert.equal(dotMotion(1000, 60, 1000).count, 1);
  assert.equal(dotMotion(1000, 200, 1000).count, 2);
  assert.equal(dotMotion(300, 120, 1000).dur * 4 % 1, 0);
});

test("each source's power goes where it really goes", () => {
  // Sunny day: 3 kW of sun, the battery takes 1 kW, 500 W go out to the grid.
  assert.deepEqual(split(3000, -500, -1000), { solarToHome: 1500, solarToBattery: 1000, solarToGrid: 500, gridToHome: 0, gridToBattery: 0, batteryToHome: 0, batteryToGrid: 0 });
  // Night charge: no sun, the battery takes 2.4 kW from a 4.3 kW import.
  assert.deepEqual(split(0, 4300, -2400), { solarToHome: 0, solarToBattery: 0, solarToGrid: 0, gridToHome: 1900, gridToBattery: 2400, batteryToHome: 0, batteryToGrid: 0 });
  // Evening: the battery covers the house with a little import.
  assert.deepEqual(split(0, 200, 800), { solarToHome: 0, solarToBattery: 0, solarToGrid: 0, gridToHome: 200, gridToBattery: 0, batteryToHome: 800, batteryToGrid: 0 });
  // The sun is not enough to charge the battery: the rest comes from the grid.
  assert.deepEqual(split(400, 1600, -1000), { solarToHome: 0, solarToBattery: 400, solarToGrid: 0, gridToHome: 1000, gridToBattery: 600, batteryToHome: 0, batteryToGrid: 0 });
  // Unknown meters count as zero.
  assert.equal(split(undefined, 700, undefined).gridToHome, 700);
});

test("each consumer gets an icon for its kind of device", async () => {
  const icons = await build({ entryPoints: ["src/energy/icons.ts"], bundle: true, format: "esm", write: false });
  const { deviceIcon } = await import(`data:text/javascript,${encodeURIComponent(icons.outputFiles[0].text)}`);
  const mdi = await import("@mdi/js");
  const cases = {
    "T.One (unité extérieure)": "mdiHeatPumpOutline", "T.One appoint eau chaude": "mdiWaterBoiler", "Heat pump": "mdiHeatPumpOutline",
    "Plaque à induction": "mdiStove", "Four Bora X-BO": "mdiToasterOven", "Micro-ondes": "mdiMicrowave",
    "Lave-linge": "mdiWashingMachine", "Lave-vaisselle": "mdiDishwasher", "Dishwasher": "mdiDishwasher",
    "Réfrigérateur": "mdiFridgeOutline", "Congélateur": "mdiFridgeIndustrialOutline", "Sèche-serviettes": "mdiHeatingCoil",
    "Baie réseau": "mdiServerNetwork", "Switch réseau (bureau)": "mdiServerNetwork", "Nintendo Switch 2": "mdiGamepadVariantOutline",
    "Xbox Série X": "mdiGamepadVariantOutline", "Écran ordinateur": "mdiMonitor", "Ordinateur": "mdiDesktopTowerMonitor",
    "Imprimante": "mdiPrinter", "Télévision": "mdiTelevision", "Barre de son": "mdiSoundbar",
    "Caisson + enceintes arrière (estimé)": "mdiSpeaker", "Voiture": "mdiEvStation", "Shower": "mdiShowerHead", "Garden tap": "mdiSprinkler",
  };
  for (const [name, icon] of Object.entries(cases)) assert.equal(deviceIcon(name), mdi[icon], name);
  assert.equal(deviceIcon("Something"), mdi.mdiPowerPlugOutline);
  assert.equal(deviceIcon("Something", "water"), mdi.mdiFaucet);
  assert.equal(deviceIcon("Something", "gas"), mdi.mdiFire);
});
