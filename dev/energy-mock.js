// Test bench of the energy card, with a made-up house. URL options: dark, lang=fr, night (in the middle of a
// planned night: the battery charges from the grid), user (not an admin), red (a red day, load shedding at work),
// gas (a gas meter too), nowater (no water meters).
import * as mdi from "../node_modules/@mdi/js/mdi.js";
import "../dist/ha-lifelike-cards.js";
const q = new URLSearchParams(location.search);
document.documentElement.classList.toggle("dark", q.has("dark"));
customElements.define("ha-icon", class extends HTMLElement {
  static observedAttributes = ["icon"];
  attributeChangedCallback() { this.draw(); }
  draw() {
    const n = (this.getAttribute("icon") ?? "").replace(/^mdi:/, "mdi-").replace(/-(\w)/g, (_, c) => c.toUpperCase());
    (this.shadowRoot ?? this.attachShadow({ mode: "open" })).innerHTML = `<style>:host{display:inline-flex;width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px)}</style><svg viewBox="0 0 24 24" width="100%" height="100%"><path fill="currentColor" d="${mdi[n] ?? ""}"/></svg>`;
  }
});
customElements.define("ha-card", class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).innerHTML = "<style>:host{display:block;background:var(--card-background-color);border-radius:12px;border:1px solid var(--divider-color)}</style><slot></slot>";
  }
});

const night = q.has("night"), red = q.has("red"), H = 3600000, now = Date.now();
// The coming night, or the one in progress (started three hours ago).
const start = night ? now - 3 * H : now + 9 * H, end = start + 8 * H;
const iso = (t) => new Date(t).toISOString();
const states = {}, entities = {}, devices = {};
const dev = (id, name, via) => (devices[id] = { id, name, via_device_id: via });
const add = (id, state, attributes = {}, { device, platform = "demo", key, category, hidden } = {}) => {
  states[id] = { entity_id: id, state: String(state), attributes, last_changed: "" };
  entities[id] = { entity_id: id, device_id: device, platform, translation_key: key, entity_category: category, hidden };
};
dev("inv", "Home battery"); dev("p1", "Battery pack 1", "inv"); dev("p2", "Battery pack 2", "inv"); dev("car", "Hatchback"); dev("tp", "Tempo Planner");
const W = { unit_of_measurement: "W", device_class: "power" };
add("sensor.solar_power", night ? 0 : 3240, { ...W, friendly_name: "Solar power" });
add("sensor.grid_power", night ? 4300 : -310, { ...W, friendly_name: "Grid power" });
add("sensor.battery_power", night ? -2400 : -650, { ...W, friendly_name: "Battery power" });
add("sensor.battery_soc", night ? 46 : 62, { unit_of_measurement: "%", device_class: "battery", friendly_name: "Home battery State of charge" }, { device: "inv", hidden: true });
add("number.battery_reserve", 10, { friendly_name: "Home battery Backup reserve", min: 0, max: 100, step: 1, unit_of_measurement: "%" }, { device: "inv", category: "config" });
add("switch.battery_eco", "off", { friendly_name: "Home battery Eco mode" }, { device: "inv", category: "config" });
for (const [p, soc, soh, cyc, t] of [["p1", night ? 47 : 63, 99, 213, 14], ["p2", night ? 45 : 61, 100, 118, 15]]) {
  add(`sensor.${p}_soc`, soc, { unit_of_measurement: "%", device_class: "battery", friendly_name: `Battery ${p} State of charge` }, { device: p });
  add(`sensor.${p}_soh`, soh, { unit_of_measurement: "%", device_class: "battery", friendly_name: `Battery ${p} State of health` }, { device: p, category: "diagnostic" });
  add(`sensor.${p}_cycles`, cyc, { friendly_name: `Battery ${p} Charge cycles` }, { device: p, category: "diagnostic" });
  add(`sensor.${p}_temp`, t, { unit_of_measurement: "°C", device_class: "temperature", friendly_name: `Battery ${p} Cell temperature` }, { device: p, category: "diagnostic" });
}
const devs = [["Heat pump", 640], ["Network rack", 78], ["Freezer", 85], ["Oven", night ? 0 : 1150], ["Dishwasher", night ? 380 : 2], ["Washing machine", 0], ["TV", 95]];
devs.forEach(([n, w], i) => add(`sensor.dev${i}_power`, w, { ...W, friendly_name: `${n} power` }));
add("sensor.charger_power", night ? 0 : 0, { ...W, friendly_name: "Charger power" });
add("sensor.car_battery", 58, { unit_of_measurement: "%", device_class: "battery", friendly_name: "Hatchback Battery" }, { device: "car" });
add("sensor.car_range", 290, { unit_of_measurement: "km", device_class: "distance", friendly_name: "Hatchback Range" }, { device: "car" });
add("binary_sensor.car_plug", night ? "on" : "off", { device_class: "plug", friendly_name: "Hatchback Plug" }, { device: "car" });
add("number.car_target", 80, { friendly_name: "Hatchback Charge target", min: 55, max: 100, step: 5, unit_of_measurement: "%" }, { device: "car" });
add("sensor.price", red ? 0.7295 : 0.1921, { unit_of_measurement: "EUR/kWh", friendly_name: "Price" });
add("sensor.grid_import_cost", 1.61, { unit_of_measurement: "EUR" });
// Water: mains with a price, and a rainwater tank; gas on demand.
if (!q.has("nocarbon")) {
  add("sensor.co2_fossil", night ? 4.2 : 6.15, { unit_of_measurement: "%", friendly_name: "Grid fossil fuel percentage" }, { device: "co2", platform: "co2signal", key: "fossil_fuel_percentage" });
  add("sensor.co2_intensity", night ? 32 : 47, { unit_of_measurement: "gCO2eq/kWh", friendly_name: "CO2 intensity" }, { device: "co2", platform: "co2signal", key: "carbon_intensity" });
}
const water = !q.has("nowater"), gas = q.has("gas"), waterDevices = q.has("waterdevices");
const LPM = { unit_of_measurement: "L/min", device_class: "volume_flow_rate" };
add("sensor.mains_flow", night ? 0 : 7.8, { ...LPM, friendly_name: "Mains water flow" });
add("sensor.rain_flow", night ? 0 : 2.4, { ...LPM, friendly_name: "Rainwater flow" });
add("sensor.shower_flow", night ? 0 : 7.8, { ...LPM, friendly_name: "Shower flow" });
add("sensor.garden_flow", 0, { ...LPM, friendly_name: "Garden tap flow" });
add("sensor.toilets_flow", night ? 0 : 2.4, { ...LPM, friendly_name: "Toilets flow" });
add("sensor.gas_flow", night ? 0 : 0.9, { unit_of_measurement: "m³/h", device_class: "volume_flow_rate", friendly_name: "Gas flow" });
// Tempo Planner.
const tp = (id, state, key, a = {}) => add(id, state, a, { device: "tp", platform: "tempo_planner", key });
tp("sensor.tp_today", red ? "red" : "white", "today_color");
tp("sensor.tp_tomorrow_color", "blue", "tomorrow_color");
tp("sensor.tp_red_left", 18, "red_days_left"); tp("sensor.tp_white_left", 25, "white_days_left");
tp("sensor.tp_plan", "blue", "tomorrow", {
  night_start: iso(start), night_end: iso(end),
  explanation: ["Tomorrow is blue: charging the battery tonight saves 2 ct per kWh.", "The car charges to 80 % for tomorrow's trip.", "The dishwasher starts at the beginning of the night."],
});
tp("sensor.tp_bat_start", iso(start), "battery_charge_start"); tp("sensor.tp_bat_end", iso(start + 4 * H), "battery_charge_end");
tp("sensor.tp_car_start", iso(start + 2 * H), "car_charge_start"); tp("sensor.tp_car_end", iso(start + 5.5 * H), "car_charge_end");
tp("sensor.tp_dw_start", iso(start + 0.5 * H), "dishwasher_start"); tp("sensor.tp_dw_end", iso(start + 3.2 * H), "dishwasher_end");
tp("sensor.tp_peak", 2.2, "night_peak", { unit_of_measurement: "kW" });
tp("sensor.tp_level", red ? "soft" : "none", "power_level");
tp("sensor.tp_headroom", red ? 0.6 : 7.1, "power_headroom", { unit_of_measurement: "kW", power: red ? 7.4 : 0.9, soft_limit: 8, hard_limit: 11 });
for (const [n, on] of [["Towel rail", red], ["Christmas tree", false], ["Washing machine", false]]) tp(`binary_sensor.tp_shed_${n.length}`, on ? "on" : "off", "shed", { friendly_name: `Tempo Planner ${n} shed` });

const prefs = {
  energy_sources: [
    { type: "solar", stat_energy_from: "sensor.solar_energy", stat_rate: "sensor.solar_power", config_entry_solar_forecast: ["fc"] },
    { type: "battery", stat_energy_from: "sensor.bat_out", stat_energy_to: "sensor.bat_in", stat_rate: "sensor.battery_power", stat_soc: "sensor.battery_soc", capacity: 10.24 },
    { type: "grid", stat_energy_from: "sensor.grid_import", stat_energy_to: "sensor.grid_export", stat_rate: "sensor.grid_power", entity_energy_price: "sensor.price", number_energy_price_export: 0.04 },
    ...(water ? [
      { type: "water", name: "Mains water", stat_energy_from: "sensor.mains_water", stat_rate: "sensor.mains_flow", number_energy_price: 4.2 },
      { type: "water", name: "Rainwater", stat_energy_from: "sensor.rain_water", stat_rate: "sensor.rain_flow" },
    ] : []),
    ...(gas ? [{ type: "gas", name: "Gas", stat_energy_from: "sensor.gas_meter", stat_rate: "sensor.gas_flow", number_energy_price: 1.12 }] : []),
  ],
  device_consumption_water: water && waterDevices ? [
    { name: "Shower", stat_consumption: "sensor.shower_water", stat_rate: "sensor.shower_flow" },
    { name: "Garden tap", stat_consumption: "sensor.garden_water", stat_rate: "sensor.garden_flow" },
    { name: "Toilets", stat_consumption: "sensor.toilets_water", stat_rate: "sensor.toilets_flow" },
    { name: "Washing machine", stat_consumption: "sensor.washer_water" },
  ] : [],
  device_consumption_gas: [],
  device_consumption: [
    ...devs.map(([n], i) => ({ name: n, stat_consumption: `sensor.dev${i}_energy`, stat_rate: `sensor.dev${i}_power` })),
    { name: "Car", stat_consumption: "sensor.charger_energy", stat_rate: "sensor.charger_power" },
  ],
};
const day = new Date(); day.setHours(0, 0, 0, 0);
const wh = {};
for (const d of [0, 1]) for (let h = 8; h <= 17; h++) wh[iso(day.getTime() + d * 24 * H + h * H)] = Math.round(Math.sin(((h - 7.5) / 10) * Math.PI) * (d ? 900 : 1300));
const calls = (window.calls = []);
const hass = {
  states, entities, devices, themes: { darkMode: q.has("dark") }, locale: { language: q.get("lang") ?? "en" }, user: { is_admin: !q.has("user") },
  // Like Home Assistant, the formatted state carries the unit.
  formatEntityState: (e, s = e.state) => (e.attributes.unit_of_measurement ? `${s} ${e.attributes.unit_of_measurement}` : s),
  async callWS(msg) {
    if (msg.type === "energy/get_prefs") return prefs;
    if (msg.type === "energy/fossil_energy_consumption") return { [new Date().toISOString()]: 0.58 };
    if (msg.type === "energy/solar_forecast") return { fc: { wh_hours: wh } };
    if (msg.type === "recorder/statistic_during_period") {
      // Water in litres when asked so, as the recorder converts it; gas in cubic metres.
      const litres = { "sensor.mains_water": 0.212, "sensor.rain_water": 0.096, "sensor.shower_water": 0.118, "sensor.garden_water": 0.04, "sensor.toilets_water": 0.062, "sensor.washer_water": 0.048 };
      if (msg.statistic_id in litres) return { change: litres[msg.statistic_id] * (msg.units?.volume === "L" ? 1000 : 1) };
      return { change: { "sensor.solar_energy": 7.42, "sensor.grid_import": 9.4, "sensor.grid_import_cost": 1.61, "sensor.grid_export": 2.1, "sensor.bat_in": 4.6, "sensor.bat_out": 3.8, "sensor.gas_meter": 3.4 }[msg.statistic_id] };
    }
    if (msg.type === "recorder/get_statistics_metadata") return msg.statistic_ids.map((id) => ({ statistic_id: id, statistics_unit_of_measurement: "m³" }));
    if (msg.type === "history/history_during_period") {
      // The battery charged from the start of the night; the car has not started yet.
      return { "sensor.battery_power": [{ s: "-2400", lu: start / 1000 + 300 }], "sensor.charger_power": [{ s: "0", lu: start / 1000 }] };
    }
    if (msg.type === "tempo_planner/settings/get") return { values: { car_soc_entity: "sensor.car_battery", car_plugged_entity: "binary_sensor.car_plug" } };
    throw new Error(`unknown ${msg.type}`);
  },
  async callService(domain, service, data, target) {
    calls.push([domain, service, data, target]);
    const id = target?.entity_id;
    if (service === "toggle") states[id] = { ...states[id], state: states[id].state === "on" ? "off" : "on" };
    if (service === "set_value") states[id] = { ...states[id], state: String(data.value) };
    card.hass = { ...hass, states: { ...states } };
  },
};
const card = (window.card = document.createElement("lifelike-energy-card"));
card.setConfig({ type: "custom:lifelike-energy-card", solar: { peak: 4800 }, car: { name: "Hatchback", battery: "sensor.car_battery", range: "sensor.car_range", plugged: "binary_sensor.car_plug", power: "sensor.charger_power" } });
card.hass = hass;
document.body.append(card);
