// Test bench of the Remi card, with a made-up Remi. URL options: dark, lang=fr, color=yellow|blue|grey|red, image=<url>.
import "../dist/ha-lifelike-cards.js";
const q = new URLSearchParams(location.search);
document.documentElement.classList.toggle("dark", q.has("dark"));
customElements.define("ha-card", class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).innerHTML = "<style>:host{display:block;background:var(--card-background-color);border-radius:12px;border:1px solid var(--divider-color)}</style><slot></slot>";
  }
});

const D = "urbanhello_remi_unofficial", P = "remi_kids_room";
const states = {}, entities = {};
const devices = { remi: { id: "remi", name: "Remi Kids' room" } };
const add = (id, state, attributes = {}) => {
  states[id] = { entity_id: id, state: String(state), attributes, last_changed: "" };
  entities[id] = { entity_id: id, device_id: "remi", platform: D };
};
const name = (n) => `Remi Kids' room ${n}`;
add(`select.${P}_clock_face`, "Sleepy", { options: ["Off", "Awake", "Sleepy", "Semi-Awake", "Smiley"], friendly_name: name("Clock Face") });
add(`sensor.${P}_current_face`, "Sleepy", { friendly_name: name("Current Face") });
add(`sensor.${P}_temperature`, 20.6, { unit_of_measurement: "°C", device_class: "temperature", friendly_name: name("Temperature") });
add(`number.${P}_brightness`, 10, { min: 0, max: 100, step: 1, friendly_name: name("Brightness") });
add(`number.${P}_volume`, 28, { min: 0, max: 100, step: 1, friendly_name: name("Volume") });
add(`number.${P}_noise_alert_threshold`, 50, { min: 0, max: 100, step: 1, friendly_name: name("Noise Alert Threshold") });
add(`select.${P}_music_mode`, "Normal", { options: ["Normal", "Single track", "Repeat track", "Repeat playlist"], friendly_name: name("Music Mode") });
add(`select.${P}_clock_format`, "24h", { options: ["12h", "24h"], friendly_name: name("Clock Format") });
let n = 0;
const alarm = (label, time, recurrence, face, volume = 0, on = true) => {
  const slug = label.toLowerCase().replace(/[^a-z]+/g, "_"), id = `ev${++n}`;
  add(`switch.${P}_${slug}`, on ? "on" : "off", { time, recurrence, brightness: 0, volume, length_min: 0, face, friendly_name: name(label) });
  add(`time.${P}_time_of_${slug}`, `${time}:00`, { event_id: id, friendly_name: name(`Time of ${label}`) });
  return id;
};
alarm("Bedtime weekdays", "20:00", ["mon", "tue", "wed", "thu", "sun"], "Sleepy");
alarm("Bedtime weekend", "20:30", ["fri", "sat"], "Sleepy");
alarm("Wake-up weekdays", "06:45", ["mon", "tue", "wed", "thu", "fri"], "Semi-Awake");
alarm("Get up weekdays", "07:00", ["mon", "tue", "wed", "thu", "fri"], "Awake", 28);
alarm("Wake-up weekend", "07:15", ["sat", "sun"], "Semi-Awake");
alarm("Get up weekend", "07:30", ["sat", "sun"], "Awake");
alarm("Nap", "13:30", ["wed"], "Sleepy", 0, false);

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const FACE = { FACE_OFF: "Off", FACE_DAY: "Awake", FACE_NIGHT: "Sleepy", FACE_SEMI_AWAKE: "Semi-Awake", FACE_SMILY: "Smiley" };
const byEvent = (id) => Object.values(states).find((s) => s.attributes.event_id === id);
const calls = (window.calls = []);
const hass = {
  states, entities, devices, themes: { darkMode: q.has("dark") }, locale: { language: q.get("lang") ?? "en" }, user: { is_admin: true },
  formatEntityState: (e, s = e.state) => (e.attributes.unit_of_measurement ? `${s} ${e.attributes.unit_of_measurement}` : s),
  async callService(domain, service, data, target) {
    calls.push([domain, service, data, target]);
    const id = target?.entity_id;
    if (service === "toggle") states[id] = { ...states[id], state: states[id].state === "on" ? "off" : "on" };
    if (service === "set_value") states[id] = { ...states[id], state: String(data.value) };
    if (service === "select_option") {
      states[id] = { ...states[id], state: data.option };
      if (id.endsWith("_clock_face")) states[`sensor.${P}_current_face`].state = data.option;
    }
    if (service === "create_alarm") alarm(data.name, data.time, data.repeat.map((d) => DAYS[d]), FACE[data.face_define], data.volume, data.enabled);
    if (service === "update_alarm" || service === "delete_alarm") {
      const t = byEvent(data.event_id), sw = Object.values(states).find((s) => s.entity_id.startsWith("switch.") && t.attributes.friendly_name.endsWith(s.attributes.friendly_name.slice(name("").length)));
      if (service === "delete_alarm") for (const e of [t, sw]) { delete states[e.entity_id]; delete entities[e.entity_id]; }
      else {
        states[sw.entity_id] = { ...sw, state: data.enabled ? "on" : "off", attributes: { ...sw.attributes, time: data.time, recurrence: data.repeat.map((d) => DAYS[d]), face: FACE[data.face_define], volume: data.volume } };
        states[t.entity_id] = { ...t, state: `${data.time}:00` };
      }
    }
    card.hass = { ...hass, states: { ...states }, entities: { ...entities } };
  },
};
const card = (window.card = document.createElement("lifelike-remi-card"));
card.setConfig({ type: "custom:lifelike-remi-card", color: q.get("color") ?? "blue", ...(q.get("image") ? { image: q.get("image") } : {}) });
card.hass = hass;
document.body.append(card);
