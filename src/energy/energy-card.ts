import { LitElement, css, html, nothing, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "../core/styles";
import { known, label, moreInfo, num, registerCard, type HassEntity, type HomeAssistant } from "../core/ha";
import { language, translate, type Key } from "./localize";
import { mdiBatteryOutline, mdiCarElectricOutline, mdiDotsHorizontal, mdiFactory, mdiFire, mdiHomeOutline, mdiLeaf, mdiSolarPowerVariant, mdiTransmissionTower, mdiWater } from "@mdi/js";
import { deviceIcon, type Kind } from "./icons";
import { along, currencySymbols, dotMotion, forecastBetween, spans, split, toLitresPerMinute, toWatts, topConsumers, type Split } from "./flows";

export interface EnergyCardConfig {
  type: string;
  name?: string;
  /** How many of the biggest consumers to draw. */
  consumers?: number;
  /** The car: its battery, range, plug and charger power. Read from Tempo Planner when left out. */
  car?: { name?: string; battery?: string; range?: string; plugged?: string; power?: string };
  /** Pictures that replace the drawings, e.g. /local/lifelike-cards/battery.webp. */
  images?: { solar?: string; grid?: string; home?: string; battery?: string; car?: string };
  /** The grid's fossil share (%) and carbon intensity. Read from Electricity Maps when left out. */
  carbon?: { fossil?: string; intensity?: string };
  /** The solar array's peak power, in watts: rings the solar circle with its share and rates the production. */
  solar?: { peak?: number };
  /** horizontal, vertical, or auto (default): vertical when the card is narrower than 600 px. */
  layout?: "auto" | "horizontal" | "vertical";
}

interface Source { type: string; name?: string; number_energy_price?: number | null; number_energy_price_export?: number | null; stat_energy_to?: string; stat_compensation?: string | null; stat_rate?: string; power_config?: { stat_rate?: string; stat_rate_inverted?: string }; stat_energy_from?: string; stat_cost?: string | null; stat_soc?: string; capacity?: number; entity_energy_price?: string | null; config_entry_solar_forecast?: string[] }
interface Device { name?: string; stat_consumption: string; stat_rate?: string; included_in_stat?: string }
interface Prefs { energy_sources: Source[]; device_consumption: Device[]; device_consumption_water?: Device[]; device_consumption_gas?: Device[] }
type Fluid = "water" | "gas";
type Node = "solar" | "grid" | "home" | "battery" | "car" | `dev:${string}` | `src:${Fluid}:${number}` | `fhome:${Fluid}` | `fdev:${Fluid}:${string}`;

const COLOR = { blue: "#1e5bb8", white: "#ffffff", red: "#c62828" } as Record<string, string>;
const MINUTE = 60000;
const SOLAR = "#e8a33d", GRID = "#4a8fd4", BATTERY = "#2e9e6b", CAR = "#3b82c4", USE = "#e07a4f";
/** The grid's low-carbon and fossil shares. */
const LOW_CARBON = "#0f9d58", FOSSIL = "#a1887f";
/** The grid circle is a little bigger than the others, to fit its carbon ring and both totals. */
const GRID_R = 52;
// Energy sold to the grid and energy put into the battery.
const EXPORT = "#9b6bd6", CHARGE = "#d0608e";

type Point = [number, number];
type Path = [d: string, length: number];
/** Where the nodes sit and the lines between the sources, for each layout; carbon is where the grid ring's legend starts. */
interface Layout { x: number; width: number; solar: Point; grid: Point; battery: Point; home: Point; water: Point; gas: Point; carbon: Point; solarHome: Path; solarBattery: Path; solarGrid: Path; gridHome: Path; gridBattery: Path; batteryHome: Path }
/** A consumer drawn in the scene, and where it goes. */
interface Row { n: Node; name: string; w?: number; car?: boolean }
interface Placed { r: Row; x: number; y: number; left: boolean; d: string; length: number }
/** Wide: the sources left of the house, the consumers in a column on its right. */
const WIDE: Layout = {
  x: 0, width: 720, solar: [210, 70], grid: [86, 230], carbon: [44, 308], battery: [210, 390], home: [360, 230], water: [360, 68], gas: [360, 392],
  solarHome: ["M226 113 Q226 214 306 214", 146], solarBattery: ["M210 116 L210 344", 228], solarGrid: ["M194 113 Q194 214 136 214", 131],
  gridHome: ["M138 230 L304 230", 166], gridBattery: ["M136 246 Q194 246 194 347", 131], batteryHome: ["M226 347 Q226 246 306 246", 146],
};
/** Narrow: turned a quarter, the grid on top and the consumers in two columns under the house. */
const TALL: Layout = {
  x: -6, width: 452, solar: [360, 190], grid: [220, 70], carbon: [282, 58], battery: [80, 190], home: [220, 330], water: [80, 330], gas: [360, 330],
  solarHome: ["M317 206 Q236 206 236 276", 125], solarBattery: ["M314 190 L126 190", 188], solarGrid: ["M317 174 Q236 174 236 120", 110],
  gridHome: ["M220 122 L220 274", 152], gridBattery: ["M204 120 Q204 174 123 174", 110], batteryHome: ["M123 206 Q204 206 204 276", 125],
};
/** Water and gas: a colour per source, and one for their consumers. */
const FLUID = {
  water: { sources: ["#2f86c9", "#3fb0a8", "#7a9fd8", "#2b6f9e"], use: "#5aa9e6", icon: mdiWater },
  gas: { sources: ["#b06ad0", "#d0883a", "#8a6ad0", "#c45f8f"], use: "#c08ad8", icon: mdiFire },
};
/** A charge's colour: red when low, amber when middling, green otherwise. */
const level = (v?: number) => (v === undefined ? "var(--secondary-text-color)" : v < 15 ? "#c0392b" : v < 40 ? "#e8a33d" : "#2e9e6b");

@customElement("lifelike-energy-card")
export class EnergyCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: EnergyCardConfig;
  @state() private prefs?: Prefs | null;
  @state() private selected?: Node;
  /** The card's width, to choose the layout. */
  @state() private width = 0;
  private resize?: ResizeObserver;
  @state() private whHours: Record<string, number> = {};
  /** Today's totals in kWh: produced, bought and its cost, sold and its earnings, stored and taken back from the battery. */
  @state() private today: { solar?: number; grid?: number; cost?: number; exported?: number; earned?: number; charged?: number; discharged?: number; fossil?: number } = {};
  /** Today's water and gas, by statistic: volumes, and costs under `cost:<statistic>`. */
  @state() private fluidToday: Record<string, number> = {};
  /** The unit of each water and gas statistic. */
  private fluidUnit: Record<string, string> = {};
  @state() private night: Record<string, { t: number; v?: number }[]> = {};
  @state() private plannerCar?: EnergyCardConfig["car"];
  private tp: Record<string, string> = {};
  private shed: string[] = [];
  private tpOf?: object;
  private timers: number[] = [];
  private loading = false;

  static getStubConfig() { return { grid_options: { columns: "full" } }; }

  static getConfigForm() {
    return {
      schema: [
        { name: "name", selector: { text: {} } },
        { name: "consumers", selector: { number: { min: 0, max: 8, mode: "box" } } },
        {
          name: "car", type: "expandable", title: "Car", schema: [
            { name: "battery", selector: { entity: { domain: "sensor" } } },
            { name: "range", selector: { entity: { domain: "sensor" } } },
            { name: "plugged", selector: { entity: { domain: "binary_sensor" } } },
            { name: "power", selector: { entity: { domain: "sensor" } } },
          ],
        },
      ],
      computeLabel: (s: { name: string }) => {
        const lang = language((document.querySelector("home-assistant") as any)?.hass);
        const key = (["battery", "range", "plugged", "power"].includes(s.name) ? `cfg_car_${s.name}` : `cfg_${s.name}`) as Key;
        return translate(lang, key);
      },
    };
  }

  setConfig(config: EnergyCardConfig) {
    this.config = config ?? { type: "custom:lifelike-energy-card" };
  }

  getCardSize() { return 12; }
  getGridOptions() { return { columns: "full", min_columns: 6 }; }

  connectedCallback() {
    super.connectedCallback();
    this.resize = new ResizeObserver(([e]) => { if (Math.abs(e.contentRect.width - this.width) > 1) this.width = e.contentRect.width; });
    this.resize.observe(this);
    // Today's totals and the night's history every 5 minutes, the solar forecast every half hour.
    this.timers = [
      window.setInterval(() => { void this.loadToday(); void this.loadNight(); }, 5 * MINUTE),
      window.setInterval(() => void this.loadForecast(), 30 * MINUTE),
    ];
    if (this.prefs) this.loadAll();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.resize?.disconnect();
    this.timers.forEach((t) => clearInterval(t));
    this.timers = [];
  }

  protected willUpdate() {
    if (this.hass && this.prefs === undefined && !this.loading) void this.loadPrefs();
    if (this.hass?.entities && this.tpOf !== this.hass.entities) this.findPlanner();
  }

  private t(key: Key, vars?: Record<string, string | number>) { return translate(language(this.hass), key, vars); }

  // --- Data ----------------------------------------------------------------
  private async loadPrefs() {
    this.loading = true;
    try {
      this.prefs = (await this.hass!.callWS?.<Prefs>({ type: "energy/get_prefs" })) ?? null;
    } catch {
      this.prefs = null;
    }
    this.loading = false;
    this.loadAll();
  }

  private loadAll() {
    void this.loadForecast();
    void this.loadToday();
    void this.loadNight();
    void this.loadPlannerCar();
  }

  /** Tempo Planner's entities, by their role. */
  private findPlanner() {
    this.tpOf = this.hass!.entities;
    this.tp = {};
    this.shed = [];
    for (const e of Object.values(this.hass!.entities!)) {
      if (e.platform !== "tempo_planner" || !e.translation_key) continue;
      if (e.translation_key === "shed") this.shed.push(e.entity_id);
      else this.tp[e.translation_key] ??= e.entity_id;
    }
  }

  /** Without a car in the card's settings, the one Tempo Planner plans for (admins only can read its settings). */
  private async loadPlannerCar() {
    if (this.config?.car || !this.hass?.user?.is_admin || !this.tp.tomorrow) return;
    try {
      const r = await this.hass.callWS?.<{ values: Record<string, string> }>({ type: "tempo_planner/settings/get" });
      const v = r?.values ?? {};
      if (v.car_soc_entity) this.plannerCar = { battery: v.car_soc_entity, plugged: v.car_plugged_entity || undefined };
    } catch { /* not installed, or an older version */ }
  }

  private async loadForecast() {
    const ids = this.sources("solar").flatMap((s) => s.config_entry_solar_forecast ?? []);
    if (!ids.length || !this.hass?.callWS) return;
    try {
      const r = await this.hass.callWS<Record<string, { wh_hours: Record<string, number> }>>({ type: "energy/solar_forecast" });
      const out: Record<string, number> = {};
      for (const id of ids) for (const [t, wh] of Object.entries(r?.[id]?.wh_hours ?? {})) out[t] = (out[t] ?? 0) + wh;
      this.whHours = out;
    } catch { /* no forecast */ }
  }

  private async change(id?: string | null, units?: Record<string, string>) {
    if (!id || !this.hass?.callWS) return undefined;
    try {
      const r = await this.hass.callWS<{ change?: number }>({ type: "recorder/statistic_during_period", statistic_id: id, calendar: { period: "day" }, types: ["change"], ...(units ? { units } : {}) });
      return r?.change ?? undefined;
    } catch { return undefined; }
  }

  private async loadToday() {
    if (!this.prefs) return;
    const kwh = { energy: "kWh" };
    const solar = await Promise.all(this.sources("solar").map((s) => this.change(s.stat_energy_from, kwh)));
    const grid = this.sources("grid")[0];
    const costId = grid?.stat_cost || (grid?.stat_energy_from && this.hass?.states[`${grid.stat_energy_from}_cost`] ? `${grid.stat_energy_from}_cost` : undefined);
    const to = grid?.stat_energy_to;
    const earnId = grid?.stat_compensation || (to && this.hass?.states[`${to}_compensation`] ? `${to}_compensation` : undefined);
    const bats = this.sources("battery");
    const total = async (ids: (string | undefined)[]) => {
      const v = (await Promise.all(ids.map((id) => this.change(id, kwh)))).filter((x): x is number => x !== undefined);
      return v.length ? v.reduce((a, b) => a + b, 0) : undefined;
    };
    const [imported, cost, exported, earnedStat, charged, discharged, fossil] = await Promise.all([
      this.change(grid?.stat_energy_from, kwh), this.change(costId), this.change(to, kwh), this.change(earnId),
      total(bats.map((b) => b.stat_energy_to)), total(bats.map((b) => b.stat_energy_from)), this.fossilToday(grid?.stat_energy_from),
    ]);
    // Earnings from their statistic, or from a fixed export price.
    const fixed = grid?.number_energy_price_export;
    const earned = earnedStat ?? (exported !== undefined && typeof fixed === "number" ? exported * fixed : undefined);
    const s = solar.filter((x): x is number => x !== undefined);
    this.today = { solar: s.length ? s.reduce((a, b) => a + b, 0) : undefined, grid: imported, cost, exported, earned, charged, discharged, fossil };
    await this.loadFluids();
  }

  /** The grid's fossil share and carbon intensity: the configured entities, or those of Electricity Maps. */
  private carbon() {
    const own = this.config!.carbon ?? {};
    const find = (key: string) => Object.values(this.hass?.entities ?? {}).find((e) => e.platform === "co2signal" && e.translation_key === key)?.entity_id;
    return { fossil: own.fossil ?? find("fossil_fuel_percentage"), intensity: own.intensity ?? find("carbon_intensity") };
  }

  /** Today's fossil energy taken from the grid, as Home Assistant's Energy dashboard counts it. */
  private async fossilToday(id?: string) {
    const co2 = this.carbon().fossil;
    if (!id || !co2 || !this.hass?.callWS) return undefined;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    try {
      const r = await this.hass.callWS<Record<string, number>>({ type: "energy/fossil_energy_consumption", start_time: start.toISOString(), end_time: new Date().toISOString(), energy_statistic_ids: [id], co2_statistic_id: co2, period: "day" });
      const v = Object.values(r ?? {});
      return v.length ? v.reduce((a, b) => a + b, 0) : undefined;
    } catch { return undefined; }
  }

  /** Today's water in litres and gas in its meter's unit, for each source and consumer, with each source's cost. */
  private async loadFluids() {
    const kinds = (["water", "gas"] as Fluid[]).filter((k) => this.sources(k).length);
    if (!kinds.length || !this.hass?.callWS) return;
    const ids = kinds.flatMap((k) => [...this.sources(k).map((x) => x.stat_energy_from!), ...this.fluidDevices(k).map((d) => d.stat_consumption)]).filter(Boolean);
    try {
      const meta = await this.hass.callWS<{ statistic_id: string; statistics_unit_of_measurement?: string }[]>({ type: "recorder/get_statistics_metadata", statistic_ids: ids });
      for (const m of meta ?? []) if (m.statistics_unit_of_measurement) this.fluidUnit[m.statistic_id] = m.statistics_unit_of_measurement;
    } catch { /* units unknown */ }
    const out: Record<string, number> = {};
    await Promise.all(kinds.flatMap((k) => {
      const units = k === "water" ? { volume: "L" } : undefined;
      return [
        ...this.sources(k).map(async (src) => {
          const id = src.stat_energy_from!;
          const v = await this.change(id, units);
          if (v !== undefined) out[id] = v;
          const costId = src.stat_cost || (this.hass!.states[`${id}_cost`] ? `${id}_cost` : undefined);
          const cost = costId ? await this.change(costId) : this.priced(src, v);
          if (cost !== undefined) out[`cost:${id}`] = cost;
        }),
        ...this.fluidDevices(k).map(async (d) => { const v = await this.change(d.stat_consumption, units); if (v !== undefined) out[d.stat_consumption] = v; }),
      ];
    }));
    this.fluidToday = out;
  }

  /** A volume's cost at the source's price: water prices are per m³ unless their unit says per litre. */
  private priced(src: Source, v?: number) {
    if (v === undefined) return undefined;
    const e = src.entity_energy_price ? this.hass!.states[src.entity_energy_price] : undefined;
    const price = e ? num(e) : src.number_energy_price ?? undefined;
    if (price === undefined || price === null) return undefined;
    const perLitre = /\/\s*L$/i.test(e?.attributes.unit_of_measurement ?? "");
    return src.type === "water" && !perLitre ? (v / 1000) * price : v * price;
  }

  /** Tonight's battery and car power, to set what happened against the plan. */
  private async loadNight() {
    const w = this.nightWindow();
    const ids = [this.batteryRate(), this.car()?.power].filter((x): x is string => !!x);
    if (!w || !ids.length || Date.now() < w.start || !this.hass?.callWS) return;
    try {
      const r = await this.hass.callWS<Record<string, { s: string; lu: number }[]>>({
        type: "history/history_during_period", start_time: new Date(w.start).toISOString(), end_time: new Date(Math.min(Date.now(), w.end)).toISOString(),
        entity_ids: ids, minimal_response: true, no_attributes: true,
      });
      const out: typeof this.night = {};
      for (const id of ids) {
        const unit = this.hass.states[id]?.attributes.unit_of_measurement;
        out[id] = (r?.[id] ?? []).map((p) => { const v = Number(p.s); return { t: p.lu * 1000, v: Number.isFinite(v) ? toWatts(v, unit) : undefined }; });
      }
      this.night = out;
    } catch { /* no history */ }
  }

  // --- Reading the house ---------------------------------------------------
  private sources(type: string) { return (this.prefs?.energy_sources ?? []).filter((s) => s.type === type); }

  private watts(id?: string | null, inverted = false) {
    const e = id ? this.hass?.states[id] : undefined;
    const v = num(e);
    return v === undefined ? undefined : toWatts(v, e!.attributes.unit_of_measurement) * (inverted ? -1 : 1);
  }

  private rate(s?: Source) {
    if (!s) return undefined;
    if (s.stat_rate) return this.watts(s.stat_rate);
    if (s.power_config?.stat_rate) return this.watts(s.power_config.stat_rate);
    return this.watts(s.power_config?.stat_rate_inverted, true);
  }

  private sum(type: string) {
    const v = this.sources(type).map((s) => this.rate(s)).filter((x): x is number => x !== undefined);
    return v.length ? v.reduce((a, b) => a + b, 0) : undefined;
  }

  private batteryRate() { const b = this.sources("battery")[0]; return b?.stat_rate ?? b?.power_config?.stat_rate; }

  private car() { return this.config?.car ?? this.plannerCar; }

  private devices() {
    const carPower = this.car()?.power;
    return (this.prefs?.device_consumption ?? [])
      .filter((d) => d.stat_rate && !d.included_in_stat && d.stat_rate !== carPower)
      .map((d) => ({ id: d.stat_rate!, name: d.name || this.name(d.stat_rate!), power: this.watts(d.stat_rate) ?? 0 }));
  }

  /** The water or gas consumers the house counts on its own (not those inside another's meter). */
  private fluidDevices(k: Fluid) {
    return ((k === "water" ? this.prefs?.device_consumption_water : this.prefs?.device_consumption_gas) ?? []).filter((d) => !d.included_in_stat);
  }

  /** A water or gas rate in litres per minute. */
  private litres(id?: string) {
    const e = id ? this.hass?.states[id] : undefined;
    const v = num(e);
    return v === undefined ? undefined : toLitresPerMinute(v, e!.attributes.unit_of_measurement);
  }

  /** A flow rate: litres per minute for water, cubic metres per hour for gas. */
  private rateLabel(k: Fluid, lpm?: number) {
    if (lpm === undefined) return "—";
    const f = (v: number, d: number) => new Intl.NumberFormat(language(this.hass), { maximumFractionDigits: d }).format(v);
    return k === "water" ? `${f(lpm, lpm < 10 ? 1 : 0)} L/min` : `${f((lpm * 60) / 1000, 2)} m³/h`;
  }

  /** A volume of today: litres (or cubic metres past 1000 L) for water, the meter's unit for gas. */
  private volume(k: Fluid, id: string, v?: number) {
    if (v === undefined) return "—";
    if (k === "water") return v >= 1000 ? `${this.kwh(v / 1000, 2)} m³` : `${this.kwh(v, 0)} L`;
    return `${this.kwh(v, 2)} ${this.fluidUnit[id] ?? "m³"}`;
  }

  private sourceName(k: Fluid, src: Source, i: number) {
    return src.name || (this.sources(k).length > 1 ? `${this.t(k)} ${i + 1}` : this.t(k));
  }

  private name(id: string): string {
    const e = this.hass?.states[id];
    return e?.attributes.friendly_name ?? id;
  }

  /** An entity's name without its device's name in front. */
  private shortName(id: string) {
    const full = this.name(id);
    const dev = this.hass?.devices?.[this.hass.entities?.[id]?.device_id ?? ""];
    const d = dev?.name_by_user || dev?.name;
    return d && full.startsWith(`${d} `) ? full.slice(d.length + 1).replace(/^./, (c) => c.toUpperCase()) : full;
  }

  private nightWindow() {
    const a = this.hass?.states[this.tp.tomorrow ?? ""]?.attributes;
    const start = Date.parse(a?.night_start ?? ""), end = Date.parse(a?.night_end ?? "");
    return Number.isFinite(start) && Number.isFinite(end) ? { start, end } : undefined;
  }

  private time(t: number) { return new Date(t).toLocaleTimeString(language(this.hass), { hour: "2-digit", minute: "2-digit" }); }

  private power(w?: number) {
    if (w === undefined) return "—";
    const n = new Intl.NumberFormat(language(this.hass), { maximumFractionDigits: Math.abs(w) >= 1000 ? 2 : 0 });
    return Math.abs(w) >= 1000 ? `${n.format(w / 1000)} kW` : `${n.format(w)} W`;
  }

  private kwh(v?: number, digits = 2) {
    return v === undefined ? "—" : new Intl.NumberFormat(language(this.hass), { maximumFractionDigits: digits }).format(v);
  }

  private money(v: number) {
    const grid = this.sources("grid")[0];
    const id = grid?.stat_cost || `${grid?.stat_energy_from}_cost`;
    const cur = this.hass?.states[id]?.attributes.unit_of_measurement ?? "EUR";
    try { return new Intl.NumberFormat(language(this.hass), { style: "currency", currency: cur }).format(v); } catch { return `${v.toFixed(2)} ${cur}`; }
  }

  // --- Rendering -------------------------------------------------------------
  protected render() {
    if (!this.hass || !this.config) return nothing;
    if (this.prefs === null) return html`<ha-card><p class="muted">${this.t("no_prefs")}</p></ha-card>`;
    if (!this.prefs) return html`<ha-card></ha-card>`;
    return html`<ha-card>
      ${this.renderHeader()}
      <div class="body">
        <div class="scene">${this.renderScene()}</div>
        <div class="side">${this.selected ? this.renderDetail(this.selected) : [this.renderNight(), this.renderShedding()]}</div>
      </div>
    </ha-card>`;
  }

  private renderHeader() {
    const w = this.nightWindow(), now = Date.now();
    const hours = !w ? undefined : now >= w.start && now < w.end ? this.t("offpeak_until", { time: this.time(w.end) }) : now < w.start ? this.t("peak_until", { time: this.time(w.start) }) : undefined;
    const grid = this.sources("grid")[0];
    const price = grid?.entity_energy_price ? this.hass!.states[grid.entity_energy_price] : undefined;
    const chip = (key: Key, id?: string, withPrice = false) => {
      const e = id ? this.hass!.states[id] : undefined;
      if (!e) return nothing;
      const c = known(e) ? e.state : "unknown";
      return html`<span class="tempo"><span class="dot" style="background:${COLOR[c] ?? "transparent"}"></span>${this.t(key)} <b>${this.t(`color_${COLOR[c] ? c : "unknown"}` as Key)}</b>${withPrice && known(price) ? html` · ${currencySymbols(label(this.hass!, price!), this.hass!.locale?.language)}` : nothing}</span>`;
    };
    const red = this.hass!.states[this.tp.red_days_left ?? ""], white = this.hass!.states[this.tp.white_days_left ?? ""];
    return html`<div class="head">
      <h2>${this.config!.name ?? this.t("title")}</h2>
      ${hours ? html`<span class="muted">${this.time(now)} · ${hours}</span>` : nothing}
      <span class="grow"></span>
      ${chip("today", this.tp.today_color, true)}
      ${chip("tomorrow", this.tp.tomorrow_color)}
      ${known(red) && known(white) ? html`<span class="muted small">${this.t("days_left", { red: red!.state, white: white!.state })}</span>` : nothing}
    </div>`;
  }

  private open(n: Node) { this.selected = this.selected === n ? undefined : n; }

  private node(n: Node, name: string, cx: number, cy: number, r: number, content: TemplateResult) {
    const key = (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.open(n); } };
    return svg`<g class="node ${this.selected === n ? "on" : ""}" role="button" tabindex="0" aria-label=${this.t("open", { name })} aria-pressed=${this.selected === n}
      @click=${() => this.open(n)} @keydown=${key}>
      <circle class="hit" cx=${cx} cy=${cy} r=${r + 6}></circle>${content}</g>`;
  }

  /** The scene's biggest flow, in watts: every flow's dots move at a speed relative to it. */
  private scale = 1;

  /** A thin line between two nodes, with dots that travel at the speed of the power, or a faded line when idle. */
  private flow(d: string, length: number, w: number | undefined, color: string, reverse = false, scale = this.scale, min = 5) {
    // An idle line keeps its colour, faded, so the drawing still says what links to what.
    if (w === undefined || Math.abs(w) < min) return svg`<path d=${d} stroke=${color} class="idle"></path>`;
    const { dur, r, count } = dotMotion(w, length, scale);
    const way = reverse ? { keyPoints: "1;0", keyTimes: "0;1" } : { keyPoints: "0;1", keyTimes: "0;1" };
    return svg`<path d=${d} stroke=${color} class="line"></path>
      ${Array.from({ length: count }, (_, i) => svg`<circle r=${r} fill=${color} class="dot">
        <animateMotion dur=${`${dur}s`} begin=${`${(-dur * i) / count}s`} repeatCount="indefinite" path=${d}
          keyPoints=${way.keyPoints} keyTimes=${way.keyTimes} calcMode="linear"></animateMotion></circle>`)}`;
  }

  /** A ring around a node: `parts` are [share 0..1, colour] drawn clockwise from the top over the first colour, faded. */
  private ring(cx: number, cy: number, r: number, parts: [number, string][], track = true) {
    const c = 2 * Math.PI * r;
    let start = 0;
    // The rest of the ring is its own colour, faded like an idle line.
    return svg`${track ? svg`<circle cx=${cx} cy=${cy} r=${r} class="rest" stroke=${parts[0]?.[1] ?? nothing}></circle>` : nothing}
      ${parts.filter(([v]) => v > 0.005).map(([v, color]) => {
        const len = Math.min(1, v) * c, arc = svg`<circle cx=${cx} cy=${cy} r=${r} class="arc" stroke=${color}
          stroke-dasharray=${`${len} ${c - len}`} stroke-dashoffset=${-start} transform=${`rotate(-90 ${cx} ${cy})`}></circle>`;
        start += len;
        return arc;
      })}`;
  }

  /** A consumer's icon: the one set on its entity in Home Assistant, otherwise one guessed from its name. */
  private deviceGlyph(id: string | undefined, name: string, kind: Kind, cx: number, cy: number) {
    const own = id ? this.hass?.entities?.[id]?.icon : undefined;
    if (own) return svg`<foreignObject x=${cx - 12} y=${cy - 12} width="24" height="24"><ha-icon icon=${own} class="glyph"></ha-icon></foreignObject>`;
    return svg`<path d=${deviceIcon(name, kind)} transform=${`translate(${cx - 12} ${cy - 12})`} class="icon"></path>`;
  }

  /** The node's picture from the `images` option, cut to its circle, or its icon. */
  private face(key: keyof NonNullable<EnergyCardConfig["images"]>, cx: number, cy: number, r: number, icon: string, iconY: number, size = 24) {
    const src = this.config!.images?.[key];
    if (src) return svg`<clipPath id=${`clip-${key}`}><circle cx=${cx} cy=${cy} r=${r - 3}></circle></clipPath>
      <image href=${src} x=${cx - r} y=${cy - r} width=${r * 2} height=${r * 2} preserveAspectRatio="xMidYMid slice" clip-path=${`url(#clip-${key})`} class="photo"></image>`;
    return svg`<path d=${icon} transform=${`translate(${cx - size / 2} ${iconY}) scale(${size / 24})`} class="icon"></path>`;
  }

  /** Vertical when asked, or when the card is too narrow for the wide drawing. */
  private get vertical() {
    const l = this.config!.layout;
    return l === "vertical" || (l !== "horizontal" && this.width > 0 && this.width < 600);
  }

  private renderScene() {
    const solar = this.sum("solar"), grid = this.sum("grid"), battery = this.sum("battery");
    const parts = [solar, grid, battery].filter((x): x is number => x !== undefined);
    const home = parts.length ? parts.reduce((a, b) => a + b, 0) : undefined;
    const f = split(solar, grid, battery);
    this.scale = Math.max(100, home ?? 0, ...Object.values(f));
    const car = this.car();
    const carPower = this.watts(car?.power);
    const { shown, other } = topConsumers(this.devices(), this.config!.consumers ?? 4, home, carPower);
    const rows: Row[] = [
      ...shown.map((d) => ({ n: `dev:${d.id}` as Node, name: d.name, w: d.power })),
      ...(other !== undefined ? [{ n: "home" as Node, name: this.t("others"), w: other }] : []),
      ...(car?.battery ? [{ n: "car" as Node, name: car.name ?? this.carName(car.battery), w: carPower, car: true }] : []),
    ];
    const hasSolar = this.sources("solar").length > 0, hasGrid = this.sources("grid").length > 0, hasBattery = this.sources("battery").length > 0;
    const v = this.vertical, L = v ? TALL : WIDE;
    const placed = v ? this.tallRows(rows) : this.wideRows(rows);
    const height = v ? Math.max(400, ...placed.map((p) => p.y + (p.r.car ? 48 : 36))) : 470;
    // A flow drawn only between nodes that exist; the grid and battery flows run either way on the same path.
    const link = (on: boolean, [d, length]: Path, w: number, color: string, reverse = false) => (on ? this.flow(d, length, w, color, reverse) : nothing);
    const gb = f.gridToBattery || f.batteryToGrid;
    return html`<svg viewBox=${`${L.x} 0 ${L.width} ${height}`} class=${v ? "tall" : "wide"} role="group" aria-label=${this.t("title")}>
      ${link(hasSolar, L.solarHome, f.solarToHome, SOLAR)}
      ${link(hasSolar && hasBattery, L.solarBattery, f.solarToBattery, SOLAR)}
      ${link(hasSolar && hasGrid, L.solarGrid, f.solarToGrid, SOLAR)}
      ${link(hasGrid, L.gridHome, f.gridToHome, GRID)}
      ${link(hasGrid && hasBattery, L.gridBattery, gb, f.batteryToGrid ? BATTERY : GRID, !!f.batteryToGrid)}
      ${link(hasBattery, L.batteryHome, f.batteryToHome, BATTERY)}
      ${placed.map((p) => this.flow(p.d, p.length, p.r.w, p.r.car ? CAR : USE))}
      ${hasSolar ? this.renderSolar(solar, L.solar) : nothing}
      ${hasGrid ? this.renderGrid(grid, L.grid, L.carbon) : nothing}
      ${this.renderFluid("water", L.water, L.home)}
      ${this.renderFluid("gas", L.gas, L.home)}
      ${this.renderHome(home, f, L.home)}
      ${hasBattery ? this.renderBattery(L.battery) : nothing}
      ${placed.map((p) => this.renderConsumer(p.r, p.x, p.y, p.left, v ? 12 : 16))}
    </svg>`;
  }

  /** Wide: the consumers in a column right of the house, each line leaving from the house's edge at its own height. */
  private wideRows(rows: Row[]): Placed[] {
    const top = 44, bottom = 416, step = rows.length > 1 ? (bottom - top) / (rows.length - 1) : 0;
    return rows.map((r, i) => {
      const y = rows.length > 1 ? top + i * step : 230, sy = 230 + (i - (rows.length - 1) / 2) * 12;
      const x = Math.round((360 + Math.sqrt(56 ** 2 - (sy - 230) ** 2) - 1) * 10) / 10;
      return { r, x: 546, y, left: false, d: `M${x} ${sy} C475 ${sy} 475 ${y} 522 ${y}`, length: 130 + (415 - x) + Math.abs(y - sy) * 0.5 };
    });
  }

  /**
   * Tall: the consumers in two columns under the house. Each line drops from the house's bottom down a lane
   * between the columns, then turns to its node; the top rows take the outer lanes so no line crosses another.
   */
  private tallRows(rows: Row[]): Placed[] {
    const perSide = Math.ceil(rows.length / 2), gap = Math.min(8, 22 / Math.max(1, perSide - 1));
    return rows.map((r, i) => {
      const left = i % 2 === 0, k = Math.floor(i / 2), y = 440 + k * 66;
      const sx = left ? 196 + k * gap : 244 - k * gap, sy = Math.round((330 + Math.sqrt(56 ** 2 - (sx - 220) ** 2) - 1) * 10) / 10;
      const turn = left ? sx - 22 : sx + 22, edge = left ? 170 : 270;
      return { r, x: left ? 146 : 294, y, left, d: `M${sx} ${sy} L${sx} ${y - 22} Q${sx} ${y} ${turn} ${y} L${edge} ${y}`, length: y - sy + Math.abs(sx - edge) };
    });
  }

  /** A consumer: its node, with its name and power beside it, on its outer side. */
  private renderConsumer(r: Row, cx: number, y: number, left: boolean, max: number) {
    const name = r.name.length > max ? `${r.name.slice(0, max - 1)}…` : r.name;
    if (r.car) return this.renderCar(cx, y, name, r.w, left);
    const tx = left ? cx - 32 : cx + 32, anchor = left ? "end" : "start";
    return this.node(r.n, r.name, cx, y, 24, svg`
      <circle cx=${cx} cy=${y} r="24" class="disc" stroke=${USE}></circle>
      ${r.n === "home" ? svg`<path d=${mdiDotsHorizontal} transform=${`translate(${cx - 12} ${y - 12})`} class="icon"></path>` : this.deviceGlyph(r.n.slice(4), r.name, "power", cx, y)}
      <text x=${tx} y=${y - 4} class="lbl" text-anchor=${anchor}>${name}</text>
      <text x=${tx} y=${y + 15} class="val" text-anchor=${anchor}>${this.power(r.w)}</text>`);
  }

  /** Water and gas beside the house, like the Energy dashboard: one node ringed with each source's share, its flow running into the house. */
  private renderFluid(k: Fluid, [cx, cy]: Point, [hx, hy]: Point) {
    const srcs = this.sources(k);
    if (!srcs.length) return nothing;
    const pal = FLUID[k];
    const items = srcs.map((src, i) => ({
      rate: this.litres(src.stat_rate), color: pal.sources[i % pal.sources.length], today: this.fluidToday[src.stat_energy_from ?? ""],
    }));
    // The ring and the dots follow the flow while something runs, today's volumes otherwise.
    const live = items.some((x) => (x.rate ?? 0) >= 0.01);
    const shares = items.map((x) => (live ? x.rate ?? 0 : x.today ?? 0));
    const sum = shares.reduce((a, b) => a + b, 0);
    const rate = live ? items.reduce((a, x) => a + (x.rate ?? 0), 0) : undefined;
    const today = items.some((x) => x.today !== undefined) ? items.reduce((a, x) => a + (x.today ?? 0), 0) : undefined;
    const vol = today !== undefined ? this.volume(k, srcs[0].stat_energy_from ?? "", today) : undefined;
    // The flow runs straight from the node's edge to the house's.
    const r = 46, dist = Math.hypot(hx - cx, hy - cy), ux = (hx - cx) / dist, uy = (hy - cy) / dist;
    const [ax, ay, bx, by] = [cx + ux * r, cy + uy * r, hx - ux * 56, hy - uy * 56].map((n) => Math.round(n));
    const main = items.length > 1 ? pal.use : items[0].color;
    return svg`${this.flow(`M${ax} ${ay} L${bx} ${by}`, Math.hypot(bx - ax, by - ay), rate, main, false, Math.max(0.5, rate ?? 0), 0.01)}
      ${this.node(`fhome:${k}`, this.t(k), cx, cy, r, svg`
        <circle cx=${cx} cy=${cy} r=${r} class="disc" stroke=${items.length > 1 ? "none" : main}></circle>
        ${items.length > 1 && sum > 0 ? this.ring(cx, cy, r, items.map((x, i) => [shares[i] / sum, x.color]), false) : nothing}
        <path d=${pal.icon} transform=${`translate(${cx - 12} ${cy - 36})`} class="icon"></path>
        <text x=${cx} y=${cy + 9} class="val" text-anchor="middle">${rate !== undefined ? this.rateLabel(k, rate) : vol ?? "—"}</text>
        <text x=${cx} y=${cy + 26} class="lbl small" text-anchor="middle">${rate !== undefined ? vol ?? "" : this.t("today_short")}</text>`)}`;
  }

  private renderSolar(w: number | undefined, [cx, cy]: Point) {
    const peak = this.peakShare(w);
    return this.node("solar", this.t("solar"), cx, cy, 46, svg`
      <circle cx=${cx} cy=${cy} r="46" class="disc" stroke=${peak === undefined ? SOLAR : nothing}></circle>
      ${peak !== undefined ? this.ring(cx, cy, 46, [[peak, SOLAR]]) : nothing}
      <text x=${cx} y=${cy - 22} class="lbl small" text-anchor="middle">${this.today.solar !== undefined ? `${this.kwh(this.today.solar, 1)} kWh` : ""}</text>
      ${this.face("solar", cx, cy, 46, mdiSolarPowerVariant, cy - 17, 20)}
      <text x=${cx} y=${cy + 26} class="val" text-anchor="middle">${this.power(w)}</text>`);
  }

  /** The solar power as a share of the array's peak, 0..1, when the peak is set. */
  private peakShare(w?: number) {
    const peak = this.config!.solar?.peak;
    return peak && peak > 0 && w !== undefined ? Math.max(0, Math.min(1, w / peak)) : undefined;
  }

  /** How good the production is, from its share of the peak. */
  private productionLevel(share: number): Key {
    return share < 0.1 ? "production_low" : share < 0.4 ? "production_moderate" : share < 0.75 ? "production_good" : "production_high";
  }

  private renderGrid(w: number | undefined, [cx, cy]: Point, legend: Point) {
    const exporting = w !== undefined && w < -5;
    // Ringed with the grid's low-carbon and fossil shares when they are known.
    const fossil = num(this.hass!.states[this.carbon().fossil ?? ""]);
    return this.node("grid", this.t("grid"), cx, cy, GRID_R, svg`
      <circle cx=${cx} cy=${cy} r=${GRID_R} class="disc" stroke=${GRID}></circle>
      ${fossil !== undefined ? svg`<g class="carbon">${this.ring(cx, cy, GRID_R - 7, [[1 - fossil / 100, LOW_CARBON], [fossil / 100, FOSSIL]], false)}</g>` : nothing}
      ${this.face("grid", cx, cy, GRID_R, mdiTransmissionTower, cy - 42, 16)}
      <text x=${cx} y=${cy - 9} class="lbl small" text-anchor="middle" style="fill:${GRID}">${this.today.grid !== undefined ? `→ ${this.kwh(this.today.grid, 1)} kWh` : ""}</text>
      <text x=${cx} y=${cy + 7} class="lbl small" text-anchor="middle" style="fill:${EXPORT}">${this.today.exported !== undefined ? `← ${this.kwh(this.today.exported, 1)} kWh` : ""}</text>
      <text x=${cx} y=${cy + 29} class="val" text-anchor="middle" style=${exporting ? `fill:${EXPORT}` : nothing}>${this.power(w === undefined ? undefined : Math.abs(w))}</text>
      ${fossil !== undefined ? this.carbonLegend(fossil, legend) : nothing}`);
  }

  /** What the grid's ring means: a leaf for its low-carbon share, a factory for its fossil share. */
  private carbonLegend(fossil: number, [x, y]: Point) {
    const line = (icon: string, color: string, share: number, key: Key, dy: number) => svg`
      <path d=${icon} transform=${`translate(${x} ${y + dy - 12}) scale(${14 / 24})`} style=${`fill:${color}`}></path>
      <text x=${x + 19} y=${y + dy} class="lbl small"><tspan style=${`fill:${color}`} font-weight="600">${Math.round(share)} %</tspan> ${this.t(key).toLowerCase()}</text>`;
    return svg`<g class="legend">${line(mdiLeaf, LOW_CARBON, 100 - fossil, "low_carbon", 0)}${line(mdiFactory, FOSSIL, fossil, "fossil", 19)}</g>`;
  }

  /** The house, ringed with where its power comes from right now. */
  private renderHome(w: number | undefined, f: Split, [cx, cy]: Point) {
    const from: [number, string][] = [[f.solarToHome, SOLAR], [f.gridToHome, GRID], [f.batteryToHome, BATTERY]];
    const total = from.reduce((s, [v]) => s + v, 0);
    return this.node("home", this.t("home"), cx, cy, 56, svg`
      <circle cx=${cx} cy=${cy} r="56" class="disc"></circle>
      ${total > 0 ? this.ring(cx, cy, 56, from.map(([v, c]) => [v / total, c]), false) : nothing}
      <text x=${cx} y=${cy - 27} class="lbl small" text-anchor="middle">${this.consumedToday() !== undefined ? `${this.kwh(this.consumedToday(), 1)} kWh` : ""}</text>
      ${this.face("home", cx, cy, 56, mdiHomeOutline, cy - 20)}
      <text x=${cx} y=${cy + 30} class="val big" text-anchor="middle">${this.power(w)}</text>`);
  }

  /** The battery, ringed with its charge. */
  private renderBattery([cx, cy]: Point) {
    const b = this.sources("battery")[0];
    const soc = num(this.hass!.states[b?.stat_soc ?? ""]);
    return this.node("battery", this.t("battery"), cx, cy, 46, svg`
      <circle cx=${cx} cy=${cy} r="46" class="disc"></circle>
      ${this.ring(cx, cy, 46, [[(soc ?? 0) / 100, level(soc)]])}
      ${this.face("battery", cx, cy, 46, mdiBatteryOutline, cy - 38, 16)}
      <text x=${cx} y=${cy - 5} class="val" text-anchor="middle">${soc === undefined ? "—" : `${Math.round(soc)} %`}</text>
      <text x=${cx} y=${cy + 13} class="lbl small" text-anchor="middle" style="fill:${CHARGE}">${this.today.charged !== undefined ? `↓ ${this.kwh(this.today.charged, 1)} kWh` : ""}</text>
      <text x=${cx} y=${cy + 28} class="lbl small" text-anchor="middle" style="fill:${BATTERY}">${this.today.discharged !== undefined ? `↑ ${this.kwh(this.today.discharged, 1)} kWh` : ""}</text>`);
  }

  private carName(battery: string) {
    const dev = this.hass?.devices?.[this.hass.entities?.[battery]?.device_id ?? ""];
    return dev?.name_by_user || dev?.name || this.t("car");
  }

  private renderCar(cx: number, y: number, name: string, w: number | undefined, left: boolean) {
    const car = this.car()!;
    const soc = num(this.hass!.states[car.battery ?? ""]);
    const range = num(this.hass!.states[car.range ?? ""]);
    const plug = this.hass!.states[car.plugged ?? ""];
    const charging = w !== undefined && w > 100;
    const sub = [range !== undefined ? this.t("range", { km: Math.round(range) }) : "", charging ? this.power(w) : plug ? this.t(plug.state === "on" ? "plugged" : "unplugged") : ""].filter(Boolean).join(" · ");
    const tx = left ? cx - 32 : cx + 32, anchor = left ? "end" : "start";
    return this.node("car", name, cx, y, 24, svg`
      <circle cx=${cx} cy=${y} r="24" class="disc"></circle>
      ${this.ring(cx, y, 24, [[(soc ?? 0) / 100, CAR]])}
      ${this.face("car", cx, y, 24, mdiCarElectricOutline, y - 12)}
      <text x=${tx} y=${y - 4} class="lbl" text-anchor=${anchor}>${name}</text>
      <text x=${tx} y=${y + 14} class="val" text-anchor=${anchor}>${soc === undefined ? "—" : `${Math.round(soc)} %`}</text>
      <text x=${tx} y=${y + 31} class="lbl small" text-anchor=${anchor}>${sub}</text>`);
  }

  // --- Side panel: tonight, shedding, today --------------------------------------
  private renderNight() {
    const w = this.nightWindow();
    if (!w) return nothing;
    const now = Date.now(), live = now >= w.start && now < w.end;
    const s = this.hass!.states;
    const at = (key: string) => Date.parse(s[this.tp[key] ?? ""]?.state ?? "");
    const pct = (t: number) => `${(along(t, w.start, w.end) * 100).toFixed(2)}%`;
    const width = (a: number, b: number) => `${((along(b, w.start, w.end) - along(a, w.start, w.end)) * 100).toFixed(2)}%`;
    const car = this.car();
    const rows: { name: string; from: number; to: number; color: string; done?: [number, number][] }[] = [];
    const bat = this.batteryRate();
    if (this.sources("battery").length) rows.push({ name: this.t("battery"), from: at("battery_charge_start"), to: at("battery_charge_end"), color: "#2e9e6b", done: bat ? spans(this.night[bat] ?? [], Math.min(now, w.end), (v) => v < -100, 5 * MINUTE) : [] });
    if (car?.battery) rows.push({ name: car.name ?? this.t("car"), from: at("car_charge_start"), to: at("car_charge_end"), color: "#3b82c4", done: car.power ? spans(this.night[car.power] ?? [], Math.min(now, w.end), (v) => v > 100, 5 * MINUTE) : [] });
    if (this.tp.dishwasher_start) rows.push({ name: this.t("dishwasher"), from: at("dishwasher_start"), to: at("dishwasher_end"), color: "#6b8fc7" });
    const hours = [0, 1, 2, 3, 4].map((i) => w.start + (i * (w.end - w.start)) / 4);
    const peak = num(s[this.tp.night_peak ?? ""]);
    const why: string[] = s[this.tp.tomorrow ?? ""]?.attributes.explanation ?? [];
    return html`<section class="box">
      <div class="hd"><h3>${this.t("tonight")}</h3><span class="muted small">${this.time(w.start)} → ${this.time(w.end)}${peak !== undefined ? html` · ${this.t("night_peak", { kw: this.kwh(peak, 1) })}` : nothing}</span></div>
      <div class="plan">
        <span></span><div class="ticks">${hours.map((h, i) => html`<span style="left:${i * 25}%">${new Date(h).toLocaleTimeString(language(this.hass), { hour: "numeric" })}</span>`)}</div>
        ${rows.map((r) => html`<span class="small">${r.name}</span>
          <div class="track">
            ${live ? html`<div class="past" style="width:${pct(now)}"></div>` : nothing}
            ${Number.isFinite(r.from) && Number.isFinite(r.to) && r.to > r.from ? html`<div class="bar" title=${`${this.t("planned")} ${this.time(r.from)} → ${this.time(r.to)}`} style="left:${pct(r.from)};width:${width(r.from, r.to)};background:${r.color}"></div>` : nothing}
            ${(r.done ?? []).map(([a, b]) => html`<div class="real" title=${`${this.t("done")} ${this.time(a)} → ${this.time(b)}`} style="left:${pct(a)};width:${width(a, b)};background:${r.color}"></div>`)}
            ${live ? html`<div class="now" style="left:${pct(now)}" title=${this.t("now")}></div>` : nothing}
          </div>`)}
      </div>
      ${why.length ? html`<ul>${why.map((x) => html`<li>${x}</li>`)}</ul>` : nothing}
    </section>`;
  }

  private renderShedding() {
    const s = this.hass!.states;
    const level = s[this.tp.power_level ?? ""], room = s[this.tp.power_headroom ?? ""];
    if (!level && !this.shed.length) return nothing;
    const a = room?.attributes ?? {};
    const hard = Number(a.hard_limit), soft = Number(a.soft_limit), used = Math.max(0, Number(a.power) || 0);
    const lv = known(level) ? level!.state : "none";
    return html`<section class="box">
      <div class="hd"><h3>${this.t("shedding")}</h3><span class="muted small">${this.t(`shed_${["soft", "hard"].includes(lv) ? lv : "none"}` as Key)}${known(room) ? html` · ${this.t("headroom", { kw: this.kwh(Number(room!.state), 1) })}` : nothing}</span></div>
      ${hard > 0 ? html`<div class="meter"><div class="use ${lv}" style="width:${Math.min(100, (used / hard) * 100)}%"></div>${soft > 0 ? html`<div class="soft" style="left:${Math.min(100, (soft / hard) * 100)}%"></div>` : nothing}</div>` : nothing}
      <div class="chips">${this.shed.map((id) => {
        const e = s[id];
        if (!e) return nothing;
        const name = this.shortName(id).replace(/\s+(délesté|shed)$/i, "");
        return html`<button class="chip ${e.state === "on" ? "warn" : ""}" @click=${() => moreInfo(this, id)}>${name}${e.state === "on" ? html` · ${this.t("shed_now")}` : nothing}</button>`;
      })}</div>
    </section>`;
  }

  private dayForecast(offset: number) {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + offset);
    const wh = forecastBetween(this.whHours, d.getTime(), d.getTime() + 86400000);
    return wh > 0 ? wh / 1000 : undefined;
  }

  /** What the house used today: everything that came in, less what went out or into the battery. */
  private consumedToday() {
    const t = this.today;
    if (t.grid === undefined && t.solar === undefined) return undefined;
    return Math.max(0, (t.solar ?? 0) + (t.grid ?? 0) + (t.discharged ?? 0) - (t.exported ?? 0) - (t.charged ?? 0));
  }

  // --- Side panel: one device ------------------------------------------------------
  /** Settings of an entity's device: numbers, switches and selects, the hidden ones left out. */
  private controls(id?: string): string[] {
    const dev = id ? this.hass?.entities?.[id]?.device_id : undefined;
    if (!dev) return [];
    return Object.values(this.hass!.entities!)
      .filter((e) => e.device_id === dev && !e.hidden && /^(number|switch|select)\./.test(e.entity_id) && known(this.hass!.states[e.entity_id]))
      .map((e) => e.entity_id);
  }

  /** The battery's packs: devices attached to the battery's own, with their charge, health and temperature. */
  private packs() {
    const soc = this.sources("battery")[0]?.stat_soc;
    const parent = soc ? this.hass?.entities?.[soc]?.device_id : undefined;
    if (!parent || !this.hass?.devices) return [];
    const ents = Object.values(this.hass.entities ?? {});
    return Object.values(this.hass.devices).filter((d) => d.via_device_id === parent).map((d) => {
      const mine = ents.filter((e) => e.device_id === d.id).map((e) => this.hass!.states[e.entity_id]).filter((e): e is HassEntity => known(e));
      const pick = (re: RegExp, cls?: string) => mine.find((e) => (!cls || e.attributes.device_class === cls) && re.test(`${e.entity_id} ${e.attributes.friendly_name ?? ""}`));
      const soc = pick(/soc|state of charge|niveau de charge|charge$/i, "battery");
      return {
        id: d.id, name: d.name_by_user || d.name || "",
        soc: num(soc), soh: num(pick(/soh|health|santé/i, "battery")),
        cycles: num(pick(/cycle/i)), temp: num(pick(/temp/i, "temperature")),
        tempUnit: pick(/temp/i, "temperature")?.attributes.unit_of_measurement ?? "°C",
      };
    }).filter((p) => p.soc !== undefined);
  }

  private renderControl(id: string) {
    const e = this.hass!.states[id];
    const name = this.shortName(id);
    const domain = id.split(".")[0];
    if (domain === "switch") {
      return html`<div class="row"><span>${name}</span><button class="btn small ${e.state === "on" ? "on" : ""}" aria-pressed=${e.state === "on"}
        @click=${() => this.hass!.callService("switch", "toggle", {}, { entity_id: id })}>${label(this.hass!, e)}</button></div>`;
    }
    if (domain === "select") {
      return html`<div class="row"><label for=${id}>${name}</label><select id=${id} @change=${(ev: Event) => this.hass!.callService("select", "select_option", { option: (ev.target as HTMLSelectElement).value }, { entity_id: id })}>
        ${(e.attributes.options as string[]).map((o) => html`<option value=${o} ?selected=${o === e.state}>${label(this.hass!, e, o)}</option>`)}</select></div>`;
    }
    const a = e.attributes, unit = a.unit_of_measurement ?? "";
    return html`<div class="row col"><label for=${id}>${name} <b>${e.state} ${unit}</b></label>
      <input id=${id} type="range" min=${a.min} max=${a.max} step=${a.step ?? 1} .value=${e.state}
        @change=${(ev: Event) => this.hass!.callService("number", "set_value", { value: Number((ev.target as HTMLInputElement).value) }, { entity_id: id })}></div>`;
  }

  private renderDetail(n: Node) {
    const s = this.hass!.states;
    let title = "", main: string | undefined, body: unknown = nothing, info: string | undefined, settings: string[] = [];
    if (n === "solar") {
      const src = this.sources("solar")[0];
      title = this.t("solar"); main = this.power(this.sum("solar")); info = src?.stat_rate;
      const share = this.peakShare(this.sum("solar"));
      body = html`${share !== undefined ? html`<div class="hd"><span class="num">${this.t("of_peak", { pct: Math.round(share * 100) })}</span><span class="muted">${this.t(this.productionLevel(share))}</span></div>` : nothing}<div class="sums">
        <div><div class="muted small">${this.t("solar_today")}</div><div class="num">${this.kwh(this.today.solar)} kWh</div></div>
        <div><div class="muted small">${this.t("forecast_today")}</div><div class="num">${this.kwh(this.dayForecast(0))} kWh</div></div>
        <div><div class="muted small">${this.t("forecast_tomorrow")}</div><div class="num">${this.kwh(this.dayForecast(1))} kWh</div></div>
      </div>${this.renderForecast()}`;
    } else if (n === "grid") {
      const src = this.sources("grid")[0], w = this.sum("grid");
      const price = src?.entity_energy_price ? s[src.entity_energy_price] : undefined;
      title = this.t("grid"); main = `${this.power(w === undefined ? undefined : Math.abs(w))} ${w !== undefined && w < -5 ? this.t("exporting") : this.t("importing")}`; info = src?.stat_rate;
      body = html`<div class="sums">
        <div><div class="muted small">${this.t("bought")}</div><div class="num">${this.kwh(this.today.grid, 1)} kWh</div>${this.today.cost !== undefined ? html`<div class="muted small">${this.money(this.today.cost)}</div>` : nothing}</div>
        ${src?.stat_energy_to ? html`<div><div class="muted small">${this.t("sold")}</div><div class="num">${this.kwh(this.today.exported, 1)} kWh</div>${this.today.earned !== undefined ? html`<div class="muted small">${this.money(this.today.earned)}</div>` : nothing}</div>` : nothing}
        ${known(price) ? html`<div><div class="muted small">${this.t("price_now")}</div><div class="num">${currencySymbols(label(this.hass!, price!), this.hass!.locale?.language)}</div></div>` : nothing}
      </div>${this.renderCarbon()}`;
    } else if (n === "battery") {
      const b = this.sources("battery")[0];
      title = this.t("battery"); main = known(s[b?.stat_soc ?? ""]) ? `${Math.round(num(s[b!.stat_soc!])!)} %` : undefined; info = b?.stat_soc;
      settings = this.controls(b?.stat_soc);
      const packs = this.packs();
      const sums = html`<div class="sums">
        <div><div class="muted small">${this.t("stored")}</div><div class="num">${this.kwh(this.today.charged, 1)} kWh</div></div>
        <div><div class="muted small">${this.t("taken_back")}</div><div class="num">${this.kwh(this.today.discharged, 1)} kWh</div></div>
      </div>`;
      body = html`${sums}${packs.length ? html`<h3>${this.t("packs")}</h3>${packs.map((p) => html`<div class="pack">
        <div class="gauge"><div style="width:${p.soc}%"></div></div>
        <div><b>${Math.round(p.soc!)} %</b> <span class="muted small">${p.name}</span></div>
        <div class="muted small">${[p.soh !== undefined ? this.t("health", { pct: Math.round(p.soh) }) : "", p.cycles !== undefined ? this.t("cycles", { n: p.cycles }) : "", p.temp !== undefined ? `${p.temp} ${p.tempUnit}` : ""].filter(Boolean).join(" · ")}</div>
      </div>`)}` : nothing}`;
    } else if (n === "car") {
      const car = this.car()!;
      title = car.name ?? this.carName(car.battery!); main = known(s[car.battery!]) ? `${Math.round(num(s[car.battery!])!)} %` : undefined; info = car.battery;
      settings = this.controls(car.battery);
      const range = s[car.range ?? ""], plug = s[car.plugged ?? ""];
      body = html`<div class="sums">
        ${known(range) ? html`<div><div class="muted small">${this.shortName(car.range!)}</div><div class="num">${label(this.hass!, range!)}</div></div>` : nothing}
        ${plug ? html`<div><div class="muted small">${this.shortName(car.plugged!)}</div><div class="num">${label(this.hass!, plug)}</div></div>` : nothing}
        ${car.power ? html`<div><div class="muted small">${this.t("power_now")}</div><div class="num">${this.power(this.watts(car.power))}</div></div>` : nothing}
      </div>`;
    } else if (n === "home") {
      const all = this.devices().sort((a, b) => b.power - a.power);
      title = this.t("home");
      const parts = [this.sum("solar"), this.sum("grid"), this.sum("battery")].filter((x): x is number => x !== undefined);
      main = this.power(parts.length ? parts.reduce((a, b) => a + b, 0) : undefined);
      const used = this.consumedToday(), t = this.today;
      const own = used && t.grid !== undefined ? Math.max(0, Math.min(100, 100 * (1 - t.grid / used))) : undefined;
      body = html`<div class="sums">
        <div><div class="muted small">${this.t("consumed")}</div><div class="num">${this.kwh(used, 1)} kWh</div>${own !== undefined ? html`<div class="muted small">${this.t("self_sufficient", { pct: Math.round(own) })}</div>` : nothing}</div>
        ${t.solar !== undefined ? html`<div><div class="muted small">${this.t("produced")}</div><div class="num">${this.kwh(t.solar, 1)} kWh</div></div>` : nothing}
      </div><div class="list">${all.map((d) => html`<button class="row link" @click=${() => (this.selected = `dev:${d.id}`)}><span>${d.name}</span><b>${this.power(d.power)}</b></button>`)}</div>`;
    } else if (n.startsWith("src:")) {
      const [, k, i] = n.split(":") as [string, Fluid, string];
      const src = this.sources(k)[Number(i)], id = src?.stat_energy_from ?? "";
      const today = this.fluidToday[id], cost = this.fluidToday[`cost:${id}`];
      const price = src?.entity_energy_price ? s[src.entity_energy_price] : undefined;
      const fixed = src?.number_energy_price;
      title = src ? this.sourceName(k, src, Number(i)) : this.t(k);
      main = src?.stat_rate ? this.rateLabel(k, this.litres(src.stat_rate)) : undefined;
      info = src?.stat_rate || (s[id] ? id : undefined);
      body = html`<div class="sums">
        <div><div class="muted small">${this.t("today")}</div><div class="num">${this.volume(k, id, today)}</div>${cost !== undefined ? html`<div class="muted small">${this.money(cost)}</div>` : nothing}</div>
        ${known(price) ? html`<div><div class="muted small">${this.t("price_now")}</div><div class="num">${currencySymbols(label(this.hass!, price!), this.hass!.locale?.language)}</div></div>`
          : typeof fixed === "number" ? html`<div><div class="muted small">${this.t("price_now")}</div><div class="num">${this.money(fixed)}/${k === "water" ? "m³" : this.fluidUnit[id] ?? "m³"}</div></div>` : nothing}
      </div>`;
    } else if (n.startsWith("fhome:")) {
      const k = n.slice(6) as Fluid;
      const srcs = this.sources(k).map((src, i) => ({ i, name: this.sourceName(k, src, i), id: src.stat_energy_from ?? "", rate: src.stat_rate ? this.litres(src.stat_rate) : undefined }));
      const rate = srcs.some((x) => x.rate !== undefined) ? srcs.reduce((a, x) => a + (x.rate ?? 0), 0) : undefined;
      title = this.t(k); main = rate !== undefined ? this.rateLabel(k, rate) : undefined;
      const devs = this.fluidDevices(k).map((d) => ({ d, rate: this.litres(d.stat_rate), today: this.fluidToday[d.stat_consumption] })).sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0) || (b.today ?? 0) - (a.today ?? 0));
      body = html`<h3>${this.t("sources")}</h3><div class="list">${srcs.map((x) => html`<button class="row link" @click=${() => (this.selected = `src:${k}:${x.i}`)}>
        <span>${x.name}</span>
        <b>${x.rate !== undefined && x.rate >= 0.01 ? this.rateLabel(k, x.rate) : this.volume(k, x.id, this.fluidToday[x.id])}</b></button>`)}</div>
        ${devs.length ? html`<h3>${this.t("consumers")}</h3><div class="list">${devs.map(({ d, rate, today }) => html`<button class="row link" @click=${() => (this.selected = `fdev:${k}:${d.stat_consumption}`)}>
        <span>${d.name || this.name(d.stat_rate ?? d.stat_consumption)}</span><b>${d.stat_rate ? this.rateLabel(k, rate) : this.volume(k, d.stat_consumption, today)}</b></button>`)}</div>` : nothing}`;
    } else if (n.startsWith("fdev:")) {
      const [, k] = n.split(":") as [string, Fluid];
      const id = n.slice(6 + k.length);
      const d = this.fluidDevices(k).find((x) => x.stat_consumption === id);
      title = d?.name || this.name(d?.stat_rate ?? id);
      main = d?.stat_rate ? this.rateLabel(k, this.litres(d.stat_rate)) : undefined;
      info = d?.stat_rate || (s[id] ? id : undefined);
      body = html`<div class="sums"><div><div class="muted small">${this.t("today")}</div><div class="num">${this.volume(k, id, this.fluidToday[id])}</div></div></div>`;
    } else {
      const id = n.slice(4);
      const d = this.devices().find((x) => x.id === id);
      title = d?.name ?? this.name(id); main = this.power(this.watts(id)); info = id;
      settings = this.controls(id);
    }
    return html`<section class="box detail">
      <div class="hd"><button class="btn icon" @click=${() => (this.selected = undefined)} aria-label=${this.t("back")}><ha-icon icon="mdi:arrow-left"></ha-icon></button>
        <h3>${title}</h3><span class="grow"></span>${main ? html`<span class="num">${main}</span>` : nothing}</div>
      ${body}
      ${settings.length ? html`<h3>${this.t("settings")}</h3>${settings.map((id) => this.renderControl(id))}` : nothing}
      ${info ? html`<button class="btn" @click=${() => moreInfo(this, info)}><ha-icon icon="mdi:information-outline"></ha-icon>${this.t("more_info")}</button>` : nothing}
    </section>`;
  }

  /** The grid's carbon: its low-carbon share now, its intensity, and today's low-carbon energy. */
  private renderCarbon() {
    const { fossil: fid, intensity: iid } = this.carbon();
    const fossil = num(this.hass!.states[fid ?? ""]), intensity = this.hass!.states[iid ?? ""];
    if (fossil === undefined && !known(intensity)) return nothing;
    const grid = this.today.grid, f = this.today.fossil;
    const low = grid !== undefined && f !== undefined ? Math.max(0, grid - f) : undefined;
    const pct = (v: number) => `${this.kwh(v, 1)} %`;
    return html`<h3>${this.t("carbon")}</h3>
      ${fossil !== undefined ? html`<div class="mix"><div style=${`width:${100 - fossil}%;background:${LOW_CARBON}`}></div><div style=${`width:${fossil}%;background:${FOSSIL}`}></div></div>
        <div class="row tight"><span><i class="swatch" style=${`background:${LOW_CARBON}`}></i>${this.t("low_carbon")}</span><b>${pct(100 - fossil)}</b></div>
        <div class="row tight"><span><i class="swatch" style=${`background:${FOSSIL}`}></i>${this.t("fossil")}</span><b>${pct(fossil)}</b></div>` : nothing}
      <div class="sums">
        ${known(intensity) ? html`<div><div class="muted small">${this.t("carbon_intensity")}</div><div class="num">${Math.round(num(intensity)!)} g/kWh</div></div>` : nothing}
        ${low !== undefined ? html`<div><div class="muted small">${this.t("low_carbon_today")}</div><div class="num">${this.kwh(low, 1)} kWh</div>${grid ? html`<div class="muted small">${pct((100 * low) / grid)}</div>` : nothing}</div>` : nothing}
      </div>`;
  }

  /** Today's hourly solar forecast, with the hour we are in. */
  private renderForecast() {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    const day = Object.entries(this.whHours).map(([t, wh]) => ({ t: Date.parse(t), wh })).filter((p) => p.t >= d.getTime() && p.t < d.getTime() + 86400000).sort((a, b) => a.t - b.t);
    if (!day.length) return nothing;
    const max = Math.max(...day.map((p) => p.wh), 1), now = Date.now();
    return html`<div class="hours" role="img" aria-label=${this.t("forecast_today")}>${day.map((p) => html`<div class="h ${now >= p.t && now < p.t + 3600000 ? "cur" : ""}" style="height:${(p.wh / max) * 100}%" title=${`${this.time(p.t)} · ${p.wh} Wh`}></div>`)}</div>`;
  }

  static styles = [baseStyles, css`
    .head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
    .head h2 { margin: 0; font-size: 20px; font-weight: 600; }
    .grow { flex: 1; }
    .small { font-size: 12px; }
    .tempo { display: inline-flex; align-items: center; gap: 7px; padding: 5px 12px; border-radius: 999px; border: 1px solid var(--mc-line); font-size: 13px; }
    .dot { width: 11px; height: 11px; border-radius: 50%; border: 2px solid #9aa0a6; box-sizing: border-box; }
    .body { display: grid; gap: 16px; }
    /* Side by side, the drawing alone sets the height: the panel scrolls rather than resize the card on each tap. */
    @container (min-width: 860px) {
      .body { grid-template-columns: minmax(0, 820px) 340px; justify-content: center; }
      .side { height: 0; min-height: 100%; overflow-y: auto; scrollbar-width: thin; }
      /* The panel scrolls as a whole: no second scroll bar inside it. */
      .side .list { max-height: none; overflow: visible; }
    }
    .scene { background: var(--mc-soft); border-radius: 12px; }
    .scene svg { display: block; width: 100%; height: auto; }
    .side { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
    .box { border: 1px solid var(--mc-line); border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
    .box h3 { margin: 0; }
    .hd { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
    .detail .hd { align-items: center; }
    .num { font-size: 17px; font-weight: 700; }
    ul { margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.45; }
    /* Scene */
    .node { cursor: pointer; outline: none; }
    .hit { fill: transparent; stroke: transparent; stroke-width: 2; }
    .node:hover .hit { fill: color-mix(in srgb, var(--primary-text-color) 5%, transparent); }
    .node:focus-visible .hit, .node.on .hit { stroke: var(--mc-accent); }
    text { fill: var(--primary-text-color); font-family: inherit; }
    .lbl { fill: var(--secondary-text-color); font-size: 14px; }
    .lbl.small { font-size: 12px; }
    .val { font-size: 16px; font-weight: 600; }
    .val.big { font-size: 20px; }
    .disc { fill: var(--card-background-color, #fff); stroke-width: 2.5; }
    .disc:not([stroke]) { stroke: none; }
    .rest { fill: none; stroke-width: 2.5; opacity: 0.3; }
    .arc { fill: none; stroke-width: 3; }
    .icon { fill: var(--secondary-text-color); }
    .glyph { display: block; color: var(--secondary-text-color); --mdc-icon-size: 24px; }
    .photo { opacity: 0.35; }
    path { fill: none; }
    .line { stroke-width: 2; opacity: 0.9; }
    .idle { stroke-width: 1.5; opacity: 0.3; }
    @media (prefers-reduced-motion: reduce) { .dot { display: none; } .line { opacity: 0.9; } }
    /* Tonight */
    .plan { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px 10px; align-items: center; }
    .ticks { position: relative; height: 14px; font-size: 11px; color: var(--secondary-text-color); }
    .ticks span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
    .ticks span:first-child { transform: none; } .ticks span:last-child { transform: translateX(-100%); }
    .track { position: relative; height: 16px; background: var(--mc-soft); border-radius: 8px; overflow: hidden; }
    .past { position: absolute; left: 0; top: 0; bottom: 0; background: color-mix(in srgb, var(--primary-text-color) 6%, transparent); }
    .bar { position: absolute; top: 0; bottom: 0; opacity: 0.35; border-radius: 8px; }
    .real { position: absolute; top: 5px; bottom: 5px; border-radius: 3px; }
    .now { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--mc-accent); }
    /* Shedding */
    .meter { position: relative; height: 8px; background: var(--mc-soft); border-radius: 4px; }
    .use { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 4px; background: var(--mc-ok); }
    .use.soft { background: var(--mc-warn); } .use.hard { background: var(--mc-err); }
    .soft { position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--mc-warn); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chips .chip { padding: 5px 12px; font-size: 12px; }
    /* Totals */
    .sums { display: grid; grid-template-columns: repeat(auto-fit, minmax(90px, 1fr)); gap: 8px; }
    /* Device */
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 14px; min-height: 36px; }
    .row.col { flex-direction: column; align-items: stretch; gap: 2px; }
    .row select { max-width: 55%; min-height: 36px; border-radius: 8px; border: 1px solid var(--mc-line); background: none; }
    .row input[type="range"] { width: 100%; accent-color: var(--mc-accent); }
    .btn.small { min-height: 36px; font-size: 13px; }
    .list { display: flex; flex-direction: column; max-height: 420px; overflow: auto; }
    .row.link { border: 0; background: none; padding: 4px 6px; border-radius: 8px; cursor: pointer; text-align: left; }
    .row.link:hover { background: var(--mc-soft); }
    .pack { display: grid; gap: 4px; }
    .gauge { height: 10px; background: var(--mc-soft); border-radius: 5px; overflow: hidden; }
    .gauge div { height: 100%; background: #2e9e6b; }
    .mix { display: flex; height: 10px; border-radius: 5px; overflow: hidden; }
    .carbon .arc { stroke-width: 3; }
    .row.tight { min-height: 26px; }
    .swatch { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-inline-end: 8px; }
    .hours { display: flex; align-items: flex-end; gap: 3px; height: 70px; }
    .h { flex: 1; background: color-mix(in srgb, #e8a33d 45%, transparent); border-radius: 3px 3px 0 0; min-height: 2px; }
    .h.cur { background: #e8a33d; }
  `];
}

registerCard("lifelike-energy-card", "Energy (Lifelike)", "The house's energy: live flows, devices, and tonight's Tempo plan.");
