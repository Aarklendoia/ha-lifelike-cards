import { LitElement, css, html, nothing, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "../core/styles";
import { known, label, moreInfo, num, registerCard, type HassEntity, type HomeAssistant } from "../core/ha";
import { language, translate, type Key } from "./localize";
import { along, flowWidth, forecastBetween, spans, toWatts, topConsumers } from "./flows";

export interface EnergyCardConfig {
  type: string;
  name?: string;
  /** How many of the biggest consumers to draw. */
  consumers?: number;
  /** The car: its battery, range, plug and charger power. Read from Tempo Planner when left out. */
  car?: { name?: string; battery?: string; range?: string; plugged?: string; power?: string };
  /** Pictures that replace the drawings, e.g. /local/lifelike-cards/battery.webp. */
  images?: { solar?: string; grid?: string; home?: string; battery?: string; car?: string };
}

interface Source { type: string; stat_rate?: string; power_config?: { stat_rate?: string; stat_rate_inverted?: string }; stat_energy_from?: string; stat_cost?: string | null; stat_soc?: string; capacity?: number; entity_energy_price?: string | null; config_entry_solar_forecast?: string[] }
interface Prefs { energy_sources: Source[]; device_consumption: { name?: string; stat_consumption: string; stat_rate?: string; included_in_stat?: string }[] }
type Node = "solar" | "grid" | "home" | "battery" | "car" | `dev:${string}`;

const COLOR = { blue: "#1e5bb8", white: "#ffffff", red: "#c62828" } as Record<string, string>;
const MINUTE = 60000;

@customElement("lifelike-energy-card")
export class EnergyCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: EnergyCardConfig;
  @state() private prefs?: Prefs | null;
  @state() private selected?: Node;
  @state() private whHours: Record<string, number> = {};
  @state() private today: { solar?: number; grid?: number; cost?: number } = {};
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
    // Today's totals and the night's history every 5 minutes, the solar forecast every half hour.
    this.timers = [
      window.setInterval(() => { void this.loadToday(); void this.loadNight(); }, 5 * MINUTE),
      window.setInterval(() => void this.loadForecast(), 30 * MINUTE),
    ];
    if (this.prefs) this.loadAll();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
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

  private async change(id?: string | null) {
    if (!id || !this.hass?.callWS) return undefined;
    try {
      const r = await this.hass.callWS<{ change?: number }>({ type: "recorder/statistic_during_period", statistic_id: id, calendar: { period: "day" }, types: ["change"] });
      return r?.change ?? undefined;
    } catch { return undefined; }
  }

  private async loadToday() {
    if (!this.prefs) return;
    const solar = await Promise.all(this.sources("solar").map((s) => this.change(s.stat_energy_from)));
    const grid = this.sources("grid")[0];
    const costId = grid?.stat_cost || (grid?.stat_energy_from && this.hass?.states[`${grid.stat_energy_from}_cost`] ? `${grid.stat_energy_from}_cost` : undefined);
    const [imported, cost] = await Promise.all([this.change(grid?.stat_energy_from), this.change(costId)]);
    const s = solar.filter((x): x is number => x !== undefined);
    this.today = { solar: s.length ? s.reduce((a, b) => a + b, 0) : undefined, grid: imported, cost };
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
        <div class="side">${this.selected ? this.renderDetail(this.selected) : [this.renderNight(), this.renderShedding(), this.renderToday()]}</div>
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
      return html`<span class="tempo"><span class="dot" style="background:${COLOR[c] ?? "transparent"}"></span>${this.t(key)} <b>${this.t(`color_${COLOR[c] ? c : "unknown"}` as Key)}</b>${withPrice && known(price) ? html` · ${label(this.hass!, price!)} ${price!.attributes.unit_of_measurement ?? ""}` : nothing}</span>`;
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

  private node(n: Node, name: string, box: [number, number, number, number], content: TemplateResult) {
    const [x, y, w, h] = box;
    const key = (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.open(n); } };
    return svg`<g class="node ${this.selected === n ? "on" : ""}" role="button" tabindex="0" aria-label=${this.t("open", { name })} aria-pressed=${this.selected === n}
      @click=${() => this.open(n)} @keydown=${key}>
      <rect class="hit" x=${x} y=${y} width=${w} height=${h} rx="12"></rect>${content}</g>`;
  }

  private flow(d: string, w: number | undefined, color: string, reverse = false) {
    const on = w !== undefined && Math.abs(w) >= 5;
    if (!on) return svg`<path d=${d} class="idle"></path>`;
    // Faster dots for more power.
    const dur = 1.6 - 1.2 * Math.min(1, Math.abs(w!) / 4000);
    return svg`<path d=${d} stroke=${color} stroke-width=${flowWidth(w!) + 3} class="glow"></path>
      <path d=${d} stroke=${color} stroke-width=${flowWidth(w!)} class="flow ${reverse ? "rev" : ""}" style="animation-duration:${dur}s"></path>`;
  }

  private picture(key: keyof NonNullable<EnergyCardConfig["images"]>, x: number, y: number, w: number, h: number, drawing: TemplateResult) {
    const src = this.config!.images?.[key];
    return src ? svg`<image href=${src} x=${x} y=${y} width=${w} height=${h} preserveAspectRatio="xMidYMid meet"></image>` : drawing;
  }

  private renderScene() {
    const solar = this.sum("solar"), grid = this.sum("grid"), battery = this.sum("battery");
    const parts = [solar, grid, battery].filter((x): x is number => x !== undefined);
    const home = parts.length ? parts.reduce((a, b) => a + b, 0) : undefined;
    const car = this.car();
    const carPower = this.watts(car?.power);
    const { shown, other } = topConsumers(this.devices(), this.config!.consumers ?? 4, home, carPower);
    const rows: { n: Node; name: string; w?: number; car?: boolean }[] = [
      ...shown.map((d) => ({ n: `dev:${d.id}` as Node, name: d.name, w: d.power })),
      ...(other !== undefined ? [{ n: "home" as Node, name: this.t("others"), w: other }] : []),
      ...(car?.battery ? [{ n: "car" as Node, name: car.name ?? this.carName(car.battery), w: carPower, car: true }] : []),
    ];
    const hasSolar = this.sources("solar").length > 0, hasGrid = this.sources("grid").length > 0, hasBattery = this.sources("battery").length > 0;
    const step = rows.length > 1 ? 400 / (rows.length - 1) : 0;
    return html`<svg viewBox="0 0 720 520" role="group" aria-label=${this.t("title")}>
      ${hasSolar ? this.flow("M360 118 L360 206", solar, "#e8a33d") : nothing}
      ${hasGrid ? this.flow("M132 262 L296 262", grid, "#4a6fa5", (grid ?? 0) < 0) : nothing}
      ${hasBattery ? this.flow("M360 400 L360 324", battery, "#2e9e6b", (battery ?? 0) < 0) : nothing}
      ${rows.map((r, i) => {
        const y = 60 + i * step, sy = 262 + (i - (rows.length - 1) / 2) * 10;
        return this.flow(`M426 ${sy} C510 ${sy} 510 ${y} 588 ${y}`, r.w, r.car ? "#3b82c4" : "#e07a4f");
      })}
      ${hasSolar ? this.renderSolar(solar) : nothing}
      ${hasGrid ? this.renderGrid(grid) : nothing}
      ${this.renderHome(home)}
      ${hasBattery ? this.renderBattery(battery) : nothing}
      ${rows.map((r, i) => {
        const y = 60 + i * step;
        const name = r.name.length > 17 ? `${r.name.slice(0, 16)}…` : r.name;
        if (r.car) return this.renderCar(y, name, r.w);
        return this.node(r.n, r.name, [592, y - 26, 124, 50], svg`
          <text x="602" y=${y - 5} class="lbl">${name}</text>
          <text x="602" y=${y + 15} class="val">${this.power(r.w)}</text>`);
      })}
    </svg>`;
  }

  private renderSolar(w?: number) {
    return this.node("solar", this.t("solar"), [286, 8, 148, 108], svg`
      ${this.picture("solar", 300, 14, 120, 62, svg`<path d="M314 70 L334 22 L406 22 L386 70 Z" class="panel"></path>
        <path d="M330 38 L400 38 M322 54 L393 54 M352 22 L340 70 M370 22 L358 70 M388 22 L376 70" class="cells"></path>
        <circle cx="414" cy="18" r="6" class="sun"></circle>`)}
      <text x="360" y="94" class="lbl" text-anchor="middle">${this.t("solar")}</text>
      <text x="374" y="160" class="val solar">${this.power(w)}</text>`);
  }

  private renderGrid(w?: number) {
    const cost = this.today.cost;
    return this.node("grid", this.t("grid"), [16, 186, 124, 162], svg`
      ${this.picture("grid", 46, 194, 64, 82, svg`<path d="M78 198 L62 274 M78 198 L94 274 M68 246 L88 246 M65 260 L91 260 M72 226 L84 226 M56 214 L100 214" class="line"></path>`)}
      <text x="78" y="294" class="lbl" text-anchor="middle">${this.t("grid")}</text>
      <text x="78" y="316" class="val grid" text-anchor="middle">${this.power(w === undefined ? undefined : Math.abs(w))}</text>
      <text x="78" y="336" class="lbl small" text-anchor="middle">${w !== undefined && w < -5 ? this.t("exporting") : cost !== undefined ? this.t("cost_today", { cost: this.money(cost) }) : ""}</text>`);
  }

  private renderHome(w?: number) {
    return this.node("home", this.t("home"), [292, 200, 136, 126], svg`
      ${this.picture("home", 296, 204, 128, 116, svg`<path d="M298 252 L360 206 L422 252 L422 318 L298 318 Z" class="house"></path>`)}
      <text x="360" y="284" class="lbl" text-anchor="middle">${this.t("home")}</text>
      <text x="360" y="308" class="val big" text-anchor="middle">${this.power(w)}</text>`);
  }

  /** The battery as installed: the inverter on top, then each pack with its own charge. */
  private renderBattery(w?: number) {
    const b = this.sources("battery")[0];
    const soc = num(this.hass!.states[b?.stat_soc ?? ""]);
    const packs = this.packs();
    const levels = packs.length ? packs.map((p) => p.soc ?? soc) : [soc];
    const n = levels.length, ph = Math.min(32, 78 / n), top = 402, pw = 56, x = 360 - pw / 2, tx = x + pw + 14;
    const level = (v?: number) => (v === undefined ? "" : v < 15 ? "low" : v < 40 ? "mid" : "ok");
    const state = w === undefined || Math.abs(w) < 5 ? (soc !== undefined && b?.stat_soc && this.atReserve(soc) ? this.t("reserve") : this.t("idle")) : w > 0 ? this.t("discharging") : this.t("charging");
    const cap = b?.capacity;
    return this.node("battery", this.t("battery"), [x - 8, 396, 200, 120], svg`
      ${this.picture("battery", x - 10, top, pw + 20, 22 + n * (ph + 3), svg`
        <rect x=${x} y=${top} width=${pw} height="18" rx="4" class="unit"></rect>
        <rect x=${x + 8} y=${top + 7} width=${pw - 16} height="3" rx="1.5" class=${`led ${level(soc)}`}></rect>
        ${levels.map((v, i) => svg`
          <rect x=${x} y=${top + 21 + i * (ph + 3)} width=${pw} height=${ph} rx="4" class="unit"></rect>
          <rect x=${x + 4} y=${top + 21 + i * (ph + 3) + 4} width=${Math.max(0, ((pw - 8) * (v ?? 0)) / 100)} height=${ph - 8} rx="2" class=${`fill ${level(v)}`}></rect>`)}`)}
      <text x=${tx} y=${top + 20} class="val">${soc === undefined ? "—" : `${Math.round(soc)} %`}</text>
      <text x=${tx} y=${top + 38} class="lbl small">${this.t("battery")} · ${state}</text>
      <text x=${tx} y=${top + 54} class="lbl small">${soc !== undefined && cap ? this.t("battery_left", { left: this.kwh((soc / 100) * cap, 1), cap: this.kwh(cap, 1) }) : ""}</text>
      ${w !== undefined && Math.abs(w) >= 5 ? svg`<text x=${tx} y=${top + 70} class="lbl small">${this.power(Math.abs(w))}</text>` : nothing}`);
  }

  private atReserve(soc: number) {
    // A number entity of the battery's device whose name says reserve or backup, else 5 %.
    const id = this.controls(this.sources("battery")[0]?.stat_soc).find((c) => c.startsWith("number.") && /reserve|réserve|backup|secours/i.test(this.name(c)));
    const r = num(this.hass!.states[id ?? ""]) ?? 5;
    return soc <= r + 0.5;
  }

  private carName(battery: string) {
    const dev = this.hass?.devices?.[this.hass.entities?.[battery]?.device_id ?? ""];
    return dev?.name_by_user || dev?.name || this.t("car");
  }

  private renderCar(y: number, name: string, w?: number) {
    const car = this.car()!;
    const soc = num(this.hass!.states[car.battery ?? ""]);
    const range = num(this.hass!.states[car.range ?? ""]);
    const plug = this.hass!.states[car.plugged ?? ""];
    const charging = w !== undefined && w > 100;
    const sub = [range !== undefined ? this.t("range", { km: Math.round(range) }) : "", charging ? this.power(w) : plug ? this.t(plug.state === "on" ? "plugged" : "unplugged") : ""].filter(Boolean).join(" · ");
    return this.node("car", name, [592, y - 30, 124, 64], svg`
      <text x="602" y=${y - 9} class="lbl">${name}</text>
      <text x="602" y=${y + 11} class="val">${soc === undefined ? "—" : `${Math.round(soc)} %`}</text>
      <text x="602" y=${y + 27} class="lbl small">${sub}</text>`);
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
        <span></span><div class="ticks">${hours.map((h, i) => html`<span style="left:${i * 25}%">${new Date(h).getHours().toString().padStart(2, "0")}</span>`)}</div>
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

  private renderToday() {
    const today = this.dayForecast(0), tomorrow = this.dayForecast(1);
    return html`<section class="box sums">
      ${this.sources("solar").length ? html`<div><div class="muted small">${this.t("solar_today")}</div><div class="num">${this.kwh(this.today.solar)} kWh</div>${today !== undefined ? html`<div class="muted small">${this.t("of_forecast", { kwh: this.kwh(today) })}</div>` : nothing}</div>` : nothing}
      ${tomorrow !== undefined ? html`<div><div class="muted small">${this.t("tomorrow")}</div><div class="num">${this.kwh(tomorrow)} kWh</div><div class="muted small">${this.t("forecast")}</div></div>` : nothing}
      ${this.sources("grid").length ? html`<div><div class="muted small">${this.t("grid_today")}</div><div class="num">${this.kwh(this.today.grid, 1)} kWh</div>${this.today.cost !== undefined ? html`<div class="muted small">${this.money(this.today.cost)}</div>` : nothing}</div>` : nothing}
    </section>`;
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
      body = html`<div class="sums">
        <div><div class="muted small">${this.t("solar_today")}</div><div class="num">${this.kwh(this.today.solar)} kWh</div></div>
        <div><div class="muted small">${this.t("forecast_today")}</div><div class="num">${this.kwh(this.dayForecast(0))} kWh</div></div>
        <div><div class="muted small">${this.t("forecast_tomorrow")}</div><div class="num">${this.kwh(this.dayForecast(1))} kWh</div></div>
      </div>${this.renderForecast()}`;
    } else if (n === "grid") {
      const src = this.sources("grid")[0], w = this.sum("grid");
      const price = src?.entity_energy_price ? s[src.entity_energy_price] : undefined;
      title = this.t("grid"); main = `${this.power(w === undefined ? undefined : Math.abs(w))} ${w !== undefined && w < -5 ? this.t("exporting") : this.t("importing")}`; info = src?.stat_rate;
      body = html`<div class="sums">
        <div><div class="muted small">${this.t("grid_today")}</div><div class="num">${this.kwh(this.today.grid, 1)} kWh</div>${this.today.cost !== undefined ? html`<div class="muted small">${this.money(this.today.cost)}</div>` : nothing}</div>
        ${known(price) ? html`<div><div class="muted small">${this.t("price_now")}</div><div class="num">${label(this.hass!, price!)}</div><div class="muted small">${price!.attributes.unit_of_measurement ?? ""}</div></div>` : nothing}
      </div>`;
    } else if (n === "battery") {
      const b = this.sources("battery")[0];
      title = this.t("battery"); main = known(s[b?.stat_soc ?? ""]) ? `${Math.round(num(s[b!.stat_soc!])!)} %` : undefined; info = b?.stat_soc;
      settings = this.controls(b?.stat_soc);
      const packs = this.packs();
      body = packs.length ? html`<h3>${this.t("packs")}</h3>${packs.map((p) => html`<div class="pack">
        <div class="gauge"><div style="width:${p.soc}%"></div></div>
        <div><b>${Math.round(p.soc!)} %</b> <span class="muted small">${p.name}</span></div>
        <div class="muted small">${[p.soh !== undefined ? this.t("health", { pct: Math.round(p.soh) }) : "", p.cycles !== undefined ? this.t("cycles", { n: p.cycles }) : "", p.temp !== undefined ? `${p.temp} ${p.tempUnit}` : ""].filter(Boolean).join(" · ")}</div>
      </div>`)}` : nothing;
    } else if (n === "car") {
      const car = this.car()!;
      title = car.name ?? this.carName(car.battery!); main = known(s[car.battery!]) ? `${Math.round(num(s[car.battery!])!)} %` : undefined; info = car.battery;
      settings = this.controls(car.battery);
      const range = s[car.range ?? ""], plug = s[car.plugged ?? ""];
      body = html`<div class="sums">
        ${known(range) ? html`<div><div class="muted small">${this.shortName(car.range!)}</div><div class="num">${label(this.hass!, range!)} ${range!.attributes.unit_of_measurement ?? ""}</div></div>` : nothing}
        ${plug ? html`<div><div class="muted small">${this.shortName(car.plugged!)}</div><div class="num">${label(this.hass!, plug)}</div></div>` : nothing}
        ${car.power ? html`<div><div class="muted small">${this.t("power_now")}</div><div class="num">${this.power(this.watts(car.power))}</div></div>` : nothing}
      </div>`;
    } else if (n === "home") {
      const all = this.devices().sort((a, b) => b.power - a.power);
      title = this.t("home");
      const parts = [this.sum("solar"), this.sum("grid"), this.sum("battery")].filter((x): x is number => x !== undefined);
      main = this.power(parts.length ? parts.reduce((a, b) => a + b, 0) : undefined);
      body = html`<div class="list">${all.map((d) => html`<button class="row link" @click=${() => (this.selected = `dev:${d.id}`)}><span>${d.name}</span><b>${this.power(d.power)}</b></button>`)}</div>`;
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
    @container (min-width: 860px) { .body { grid-template-columns: minmax(0, 1fr) 340px; } }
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
    .lbl { fill: var(--secondary-text-color); font-size: 13px; }
    .lbl.small { font-size: 11.5px; }
    .val { font-size: 16px; font-weight: 700; }
    .val.big { font-size: 21px; }
    .val.solar { fill: color-mix(in srgb, #e8a33d 70%, var(--primary-text-color)); font-size: 18px; }
    .val.grid { fill: color-mix(in srgb, #4a6fa5 70%, var(--primary-text-color)); font-size: 18px; }
    .panel { fill: #2e3e57; }
    .cells { stroke: #8fa6c8; stroke-width: 1.2; fill: none; }
    .sun { fill: #e8a33d; }
    .line { stroke: var(--secondary-text-color); stroke-width: 2.5; fill: none; stroke-linecap: round; }
    .house { fill: var(--card-background-color, #fff); stroke: var(--secondary-text-color); stroke-width: 2.5; stroke-linejoin: round; }
    rect.unit { fill: color-mix(in srgb, var(--card-background-color, #fff) 70%, #d9dde2); stroke: color-mix(in srgb, var(--secondary-text-color) 60%, transparent); stroke-width: 1.5; }
    .fill.ok, .led.ok { fill: #2e9e6b; } .fill.mid, .led.mid { fill: #e8a33d; } .fill.low, .led.low { fill: #c0392b; }
    path { fill: none; }
    .idle { stroke: var(--secondary-text-color); stroke-width: 1.5; stroke-dasharray: 2 6; opacity: 0.6; }
    .glow { opacity: 0.18; stroke-linecap: round; }
    .flow { stroke-dasharray: 3 9; stroke-linecap: round; animation: flow 1s linear infinite; }
    .flow.rev { animation-direction: reverse; }
    @keyframes flow { to { stroke-dashoffset: -12; } }
    @media (prefers-reduced-motion: reduce) { .flow { animation: none; } }
    /* Tonight */
    .plan { display: grid; grid-template-columns: 92px minmax(0, 1fr); gap: 8px 10px; align-items: center; }
    .ticks { position: relative; height: 14px; font-size: 11px; color: var(--secondary-text-color); }
    .ticks span { position: absolute; transform: translateX(-50%); }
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
    .hours { display: flex; align-items: flex-end; gap: 3px; height: 70px; }
    .h { flex: 1; background: color-mix(in srgb, #e8a33d 45%, transparent); border-radius: 3px 3px 0 0; min-height: 2px; }
    .h.cur { background: #e8a33d; }
  `];
}

registerCard("lifelike-energy-card", "Energy (Lifelike)", "The house's energy: live flows, devices, and tonight's Tempo plan.");
