// Test bench outside Home Assistant. URL options: dark, view=3d, state=cleaning, alert, lang=fr, demo, user (not an admin).
// Maps are read from dev/local/ (ignored by git: a home's floor plan has no place in a public repository), or else
// from the made-up home of dev/demo/ (always with `demo`).
import * as mdi from "../node_modules/@mdi/js/mdi.js";
import "../dist/ha-lifelike-cards.js";
const q = new URLSearchParams(location.search);
document.documentElement.classList.toggle("dark", q.has("dark"));
customElements.define("ha-icon", class extends HTMLElement {
  static observedAttributes = ["icon"];
  attributeChangedCallback() { this.draw(); }
  set icon(v) { this.setAttribute("icon", v); }
  draw() {
    const n = (this.getAttribute("icon") ?? "").replace(/^mdi:/, "mdi-").replace(/-(\w)/g, (_, c) => c.toUpperCase());
    if (!mdi[n]) console.warn("unknown icon", this.getAttribute("icon"));
    // As in HA, the drawing lives in a shadow root, out of the way of lit templates.
    (this.shadowRoot ?? this.attachShadow({ mode: "open" })).innerHTML = `<style>:host{display:inline-flex;width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px)}</style><svg viewBox="0 0 24 24" width="100%" height="100%"><path fill="currentColor" d="${mdi[n] ?? ""}"/></svg>`;
  }
});
customElements.define("ha-card", class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).innerHTML = "<style>:host{display:block;background:var(--card-background-color);border-radius:12px;border:1px solid var(--divider-color)}</style><slot></slot>";
  }
});
const local = !q.has("demo") && (await fetch("local/maps.json").catch(() => null))?.ok;
const dir = local ? "local" : "demo";
const floors = await (await fetch(`${dir}/maps.json`)).json();
const run = q.get("state") === "cleaning", bad = q.has("alert");
const states = {}, entities = {}, V = "vacuum.robot";
const add = (id, state, attributes = {}, key, dev = "d1", platform = "roborock") => {
  states[id] = { entity_id: id, state: String(state), attributes, last_changed: "" };
  entities[id] = { entity_id: id, device_id: dev, platform, translation_key: key };
};
add(V, run ? "cleaning" : "docked", { friendly_name: "Qrevo Curv 2 Flow", fan_speed: "balanced", fan_speed_list: ["quiet", "balanced", "turbo", "max", "max_plus", "off", "smart_mode", "custom"] }, "roborock");
// The robot's saved maps, changed by the map commands (?unsaved: a mapping run just ended).
const maps = (window.maps = floors.map((f, flag) => ({ flag, name: f.floor, floor: f })));
add("select.f", q.has("unsaved") ? "unknown" : floors[0].floor, { options: floors.map((f) => f.floor) }, "selected_map");
add("select.m", "vac_and_mop", { options: ["vacuum", "vac_and_mop", "mop"] }, "cleaning_mode");
add("select.w", "medium", { options: ["off", "slight", "low", "gentle", "medium", "moderate", "high", "extreme"] }, "mop_intensity");
add("select.r", "standard", { options: ["standard", "deep_plus", "fast", "smart_mode", "custom"] }, "mop_mode");
for (const [k, v, a] of [["status", run ? "segment_cleaning" : "charging"], ["current_room", floors[0].names[local ? 9 : 1]], ["clean_percent", run ? 42 : 0], ["cleaning_time", run ? 21 : 73.4], ["cleaning_area", run ? 24.3 : 68.7], ["last_clean_end", "2026-12-14T08:56:30+00:00"], ["vacuum_error", "none"], ["main_brush_time_left", 232.2], ["side_brush_time_left", 119.1], ["filter_time_left", 82.2], ["sensor_time_left", bad ? 0.4 : 12.4], ["total_cleaning_area", 4704.1], ["total_cleaning_time", 80.8], ["total_cleaning_count", 107]]) add(`sensor.${k}`, v, a, k);
add("sensor.bat", run ? 81 : 100, { device_class: "battery" });
add("binary_sensor.c", run ? "on" : "off", {}, "in_cleaning");
add("binary_sensor.ws", "off", {}, "water_shortage");
add("switch.dnd", "on", {}, "dnd_switch");
add("time.dnd_start", "22:00:00", {}, "dnd_start_time"); add("time.dnd_end", "08:00:00", {}, "dnd_end_time");
for (const n of local ? ["Nettoyage complet", "Après les repas"] : ["Full clean", "After meals"]) add(`button.${n.length}`, "unknown", { friendly_name: `Qrevo Curv 2 Flow ${n}` });
add("sensor.de", "ok", {}, "dock_error", "d2"); add("sensor.st", 30, {}, "strainer_time_left", "d2"); add("sensor.dl", 0, {}, "mop_drying_remaining_time", "d2");
add("binary_sensor.cb", bad ? "on" : "off", {}, "clean_box_empty", "d2"); add("binary_sensor.db", "off", {}, "dirty_box_full", "d2"); add("binary_sensor.dr", "off", {}, "mop_drying_status", "d2");
for (const k of ["dust_emptying", "mop_washing", "mop_drying"]) add(`switch.${k}`, "off", {}, k, "d2");
floors.forEach((f, i) => add(`image.f${i}`, "2026-12-15T14:51:22", { friendly_name: `Qrevo Curv 2 Flow ${f.floor}_custom`, entity_picture: `${dir}/${f.png}?t=1`, calibration_points: f.calibration_points, rooms: f.rooms }, undefined, "d3", "roborock_custom_map"));
const FR = { charging: "En charge", segment_cleaning: "Nettoyage des pièces", docked: "À la base", quiet: "Silencieux", balanced: "Équilibré", turbo: "Turbo", max: "Max", max_plus: "Max+", off: "Désactivé", smart_mode: "Mode intelligent", custom: "Personnalisé", standard: "Standard", deep_plus: "Profond+", fast: "Rapide", slight: "Très léger", low: "Faible", gentle: "Doux", medium: "Moyen", moderate: "Modéré", high: "Élevé", extreme: "Extrême" };
const text = (s) => (q.get("lang") === "fr" && FR[s]) || s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const calls = (window.calls = []);
let k = 0;
const hass = {
  states, entities, themes: { darkMode: q.has("dark") }, locale: { language: q.get("lang") ?? "en" },
  devices: { d1: { id: "d1", name: "Qrevo Curv 2 Flow" }, d2: { id: "d2", name: "Qrevo Curv 2 Flow Dock" }, d3: { id: "d3", name: "Qrevo Curv 2 Flow" } },
  formatEntityState: (e, s) => text(s), formatEntityAttributeValue: (e, a, v) => text(v),
  async callService(domain, service, data, target) {
    if (service === "get_maps") return { response: { [V]: { maps: maps.map((m) => ({ flag: m.flag, name: m.name, rooms: m.floor.names })) } } };
    if (service === "get_vacuum_current_position") { k++; const s = floors[0].start ?? { x: 27200, y: 24600 }; return { response: { [V]: { x: s.x + 250 * k, y: s.y } } }; }
    calls.push([domain, service, data, target]);
    if (service === "send_command") {
      const p = data.params, flag = Array.isArray(p) ? (typeof p[0] === "number" ? p[0] : p[0]?.multi_map) : p?.map_flag;
      const m = maps.find((x) => x.flag === flag);
      if (data.command === "del_map") maps.splice(maps.indexOf(m), 1);
      if (data.command === "name_multi_map") { if (states["select.f"].state === (m.name || `Map ${m.flag}`)) states["select.f"].state = p[0].name; m.name = p[0].name; }
      if (data.command === "manual_segment_map") maps.push({ flag: Math.max(-1, ...maps.map((x) => x.flag)) + 1, name: "", floor: floors[0] });
      if (data.command === "manual_segment_map") states["select.f"].state = "";
    }
    if (service === "reload_config_entry") {
      const names = maps.map((x) => x.name || `Map ${x.flag}`), sel = states["select.f"];
      states["select.f"] = { ...sel, state: names.includes(sel.state) ? sel.state : sel.state === "" ? names.at(-1) : "unknown", attributes: { options: names } };
      refresh();
    }
    if (service === "set_value" && domain === "time") { states[target.entity_id] = { ...states[target.entity_id], state: data.time }; card.hass = { ...hass, states: { ...states } }; hass.states = states; }
    if (service === "select_option") { states[target.entity_id] = { ...states[target.entity_id], state: data.option }; card.hass = { ...hass, states: { ...states } }; hass.states = states; }
  },
};
// The card's programs are scripts, written through Home Assistant's configuration API.
const scripts = (window.scripts = {});
// As in Home Assistant, every change brings a new hass object.
const refresh = () => { card.hass = { ...card.hass, states: { ...states }, entities: { ...entities } }; };
const saveScript = (id, config) => { scripts[id] = config; add(`script.${id}`, "off", { friendly_name: config.alias, icon: config.icon }, undefined, undefined, "script"); };
if (!local) saveScript("lifelike_robot_quick_tidy", { alias: "Quick tidy", icon: "mdi:playlist-play", variables: { lifelike: { floor: floors[0].floor, rooms: [2, 1], repeat: 1, mode: "vacuum", fan_speed: "turbo", water: "", route: "" } }, sequence: [] });
hass.user = { is_admin: !q.has("user") };
hass.callApi = async (method, path, data) => {
  const id = path.split("/").pop();
  calls.push(["api", method, path, data]);
  if (method === "GET") { if (!scripts[id]) throw new Error("404"); return structuredClone(scripts[id]); }
  if (method === "POST") saveScript(id, data);
  if (method === "DELETE") { delete scripts[id]; delete states[`script.${id}`]; delete entities[`script.${id}`]; }
  refresh();
  return { result: "ok" };
};
const card = (window.card = document.createElement("lifelike-roborock-card"));
card.setConfig({ type: "custom:lifelike-roborock-card", entity: V, ...(local && { image: "local/qrevo-curv-2-flow.webp" }), default_view: q.get("view") ?? "2d" });
card.hass = hass;
document.body.append(card);
