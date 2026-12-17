import { LitElement, css, html, nothing, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "../core/styles";
import { known, label, moreInfo, num, registerCard, type HassEntity, type HomeAssistant } from "../core/ha";
import { language, translate, type Key } from "./localize";
import { mdiDeleteOutline, mdiPlus, mdiThermometer } from "@mdi/js";
import { DAYS, FACES, FACE_DEFINE, bands, next, toHHMM, toMinute, toRepeat, weekMinute, type Day, type Face, type Programme } from "./schedule";

const DOMAIN = "urbanhello_remi_unofficial";

interface RemiCardConfig {
  type: string;
  /** The Remi's device id or name, when there are several. */
  device?: string;
  name?: string;
  /** The Remi's colour, for the drawing. */
  color?: "yellow" | "blue" | "grey" | "red";
  /** A picture of the Remi instead of the drawing, e.g. /local/lifelike-cards/remi.png. */
  image?: string;
}

/** The body colours of the drawing, close to the four Remi colours. */
const BODY = { yellow: "#f2c94c", blue: "#6fb3dc", grey: "#a7adb5", red: "#e57373" };
/** A colour per face, for the week and the face buttons. */
const FACE_COLOR: Record<Face, string> = { Sleepy: "#5c6bc0", "Semi-Awake": "#f0a030", Awake: "#e8b400", Smiley: "#43a067", Off: "#9aa0a6" };

/** A programme as Home Assistant shows it: its switch, its time entity and the alarm's id. */
interface Found extends Programme { switchId: string; timeId?: string; eventId?: string; brightness: number }

@customElement("lifelike-remi-card")
export class RemiCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: RemiCardConfig;
  /** The programme being edited: its event id, or "new". */
  @state() private editing?: string;
  @state() private draft?: Programme;
  @state() private confirmDelete = false;
  @state() private busy = false;

  static getStubConfig() { return {}; }

  static getConfigForm() {
    return {
      schema: [
        { name: "device", selector: { device: { integration: DOMAIN } } },
        { name: "name", selector: { text: {} } },
        { name: "color", selector: { select: { mode: "dropdown", options: ["yellow", "blue", "grey", "red"] } } },
        { name: "image", selector: { text: {} } },
      ],
      computeLabel: (s: { name: string }) => translate(language((document.querySelector("home-assistant") as any)?.hass), `cfg_${s.name}` as Key),
    };
  }

  setConfig(config: RemiCardConfig) { this.config = config ?? { type: "custom:lifelike-remi-card" }; }
  getCardSize() { return 8; }
  getGridOptions() { return { columns: 12, min_columns: 6 }; }

  private t(key: Key, vars?: Record<string, string | number>) { return translate(language(this.hass), key, vars); }

  /** The Remi's device and its entities, found through the integration. */
  private get remi() {
    const h = this.hass!, mine = Object.values(h.entities ?? {}).filter((e) => e.platform === DOMAIN && e.device_id);
    const ids = [...new Set(mine.map((e) => e.device_id!))];
    const want = this.config!.device;
    const device = ids.find((id) => id === want || h.devices?.[id]?.name_by_user === want || h.devices?.[id]?.name === want) ?? ids[0];
    if (!device) return undefined;
    const dev = h.devices?.[device];
    const deviceName = dev?.name_by_user ?? dev?.name ?? "";
    const states = mine.filter((e) => e.device_id === device).map((e) => h.states[e.entity_id]).filter(Boolean);
    const pick = (domain: string, suffix: string) => states.find((s) => s.entity_id.startsWith(`${domain}.`) && s.entity_id.endsWith(suffix));
    return {
      deviceName,
      faceSelect: pick("select", "_clock_face"), face: pick("sensor", "_current_face"), temperature: pick("sensor", "_temperature"),
      brightness: pick("number", "_brightness"), volume: pick("number", "_volume"), noise: pick("number", "_noise_alert_threshold"),
      music: pick("select", "_music_mode"), clock: pick("select", "_clock_format"),
      programmes: this.programmes(states, deviceName),
    };
  }

  /** The device's name taken off an entity's name: "Remi Bedroom Wake-up" → "Wake-up". */
  private short(e: HassEntity, deviceName: string) {
    const n = String(e.attributes.friendly_name ?? e.entity_id);
    return deviceName && n.startsWith(deviceName) ? n.slice(deviceName.length).trim() : n;
  }

  /** Each programme's switch, matched with the time entity whose name ends with the switch's. */
  private programmes(states: HassEntity[], deviceName: string): Found[] {
    const times = states.filter((s) => s.entity_id.startsWith("time.") && s.attributes.event_id);
    return states
      .filter((s) => s.entity_id.startsWith("switch.") && Array.isArray(s.attributes.recurrence))
      .map((s) => {
        const name = this.short(s, deviceName), a = s.attributes;
        const time = times.filter((t) => this.short(t, deviceName).endsWith(name)).sort((x, y) => this.short(x, deviceName).length - this.short(y, deviceName).length)[0];
        return {
          name, switchId: s.entity_id, timeId: time?.entity_id, eventId: time?.attributes.event_id,
          minute: toMinute(String(a.time ?? time?.state ?? "00:00")),
          days: (a.recurrence as string[]).filter((d): d is Day => (DAYS as readonly string[]).includes(d)),
          face: ((FACES as readonly string[]).includes(a.face) ? a.face : "Awake") as Face,
          volume: Number(a.volume) || 0, brightness: Number(a.brightness) || 0, enabled: s.state === "on",
        };
      })
      .sort((a, b) => a.minute - b.minute || a.name.localeCompare(b.name));
  }

  private time(minute: number) {
    const d = new Date(2024, 0, 1, Math.floor(minute / 60), minute % 60);
    return d.toLocaleTimeString(language(this.hass), { hour: "numeric", minute: "2-digit" });
  }
  private dayName(i: number, weekday: "short" | "narrow" | "long" = "short") {
    return new Date(2024, 0, 1 + i).toLocaleDateString(language(this.hass), { weekday });
  }

  private call(domain: string, service: string, data: object, target?: object) {
    return this.hass!.callService(domain, service, data, target);
  }

  render() {
    if (!this.hass || !this.config) return nothing;
    const r = this.remi;
    if (!r) return html`<ha-card><div class="empty muted">${this.t("not_found")}</div></ha-card>`;
    return html`<ha-card>
      <div class="head">
        <h2>${this.config.name ?? r.deviceName ?? this.t("title")}</h2>
        ${known(r.temperature) ? html`<button class="chip" @click=${() => moreInfo(this, r.temperature!.entity_id)}>
          <svg viewBox="0 0 24 24" class="i"><path d=${mdiThermometer}></path></svg>${label(this.hass, r.temperature!)}</button>` : nothing}
      </div>
      <div class="main">
        <div class="now">${this.renderNow(r)}</div>
        <div class="plan">
          <h3>${this.t("week")}</h3>
          ${this.renderWeek(r.programmes)}
          <h3 class="gap">${this.t("programmes")}</h3>
          ${this.renderList(r.programmes)}
        </div>
      </div>
    </ha-card>`;
  }

  /** The Remi, its face now, the next change, and the settings to touch often. */
  private renderNow(r: NonNullable<RemiCard["remi"]>) {
    const face = ((FACES as readonly string[]).includes(r.face?.state ?? "") ? r.face!.state : r.faceSelect?.state) as Face | undefined;
    const n = next(r.programmes, new Date());
    const nextLine = n
      ? n.in < 1440 - weekMinute(new Date()) % 1440
        ? this.t("next", { name: n.p.name, time: this.time(n.p.minute) })
        : this.t("next_day", { name: n.p.name, day: n.in < 2880 - weekMinute(new Date()) % 1440 ? this.t("tomorrow") : this.dayName(DAYS.indexOf(this.dayOf(n))), time: this.time(n.p.minute) })
      : this.t("none_next");
    const slider = (e: HassEntity | undefined, key: Key) => known(e) ? html`<label class="slider">
      <span>${this.t(key)}</span><b>${num(e)} %</b>
      <input type="range" min=${e.attributes.min ?? 0} max=${e.attributes.max ?? 100} step=${e.attributes.step ?? 1} .value=${String(num(e) ?? 0)}
        @change=${(ev: Event) => this.call("number", "set_value", { value: Number((ev.target as HTMLInputElement).value) }, { entity_id: e.entity_id })}></label>` : nothing;
    const select = (e: HassEntity | undefined, key: Key) => known(e) ? html`<label class="row"><span>${this.t(key)}</span>
      <select @change=${(ev: Event) => this.call("select", "select_option", { option: (ev.target as HTMLSelectElement).value }, { entity_id: e.entity_id })}>
        ${(e.attributes.options as string[]).map((o) => html`<option .selected=${o === e.state} value=${o}>${label(this.hass!, e, o)}</option>`)}</select></label>` : nothing;
    return html`
      <div class="hero">
        <div class="device">${this.config!.image ? html`<img src=${this.config!.image} alt="" />` : this.drawRemi(face ?? "Off")}</div>
        <div class="status">
          <div class="facename" style=${`color:${FACE_COLOR[face ?? "Off"]}`}>${face ? this.t(`face_${face}` as Key) : "—"}</div>
          <div class="muted">${nextLine}</div>
        </div>
      </div>
      ${r.faceSelect ? html`<div class="label">${this.t("face_now")}</div>
        <div class="faces" role="group" aria-label=${this.t("face_now")}>
          ${FACES.map((f) => html`<button aria-pressed=${r.faceSelect!.state === f} title=${this.t(`face_${f}` as Key)} aria-label=${this.t(`face_${f}` as Key)}
            @click=${() => this.call("select", "select_option", { option: f }, { entity_id: r.faceSelect!.entity_id })}>${this.mini(f)}</button>`)}
        </div>` : nothing}
      ${slider(r.brightness, "night_light")}
      ${slider(r.volume, "volume")}
      <details>
        <summary>${this.t("more")}</summary>
        ${slider(r.noise, "noise")}
        ${select(r.music, "music_mode")}
        ${select(r.clock, "clock_format")}
      </details>`;
  }

  /** The day a coming start falls on. */
  private dayOf(n: { in: number }) {
    const at = (weekMinute(new Date()) + n.in) % (7 * 1440);
    return DAYS[Math.floor(at / 1440)];
  }

  /** One row per night, noon to noon: the face the Remi shows at each time, and where each programme starts. */
  private renderWeek(list: Found[]) {
    const now = weekMinute(new Date()), W = 7 * 1440;
    const rel = (at: number, from: number) => (((at - from) % W) + W) % W;
    return html`<div class="week">
      <div class="ticks"><span></span><div class="scale">${["12", "18", "0", "6", "12"].map((h, i) => html`<span style=${`left:${i * 25}%`}>${h} h</span>`)}</div></div>
      ${DAYS.map((_, i) => {
        const from = i * 1440 + 720;
        const marks = list.flatMap((p) => p.days.map((d) => ({ p, x: rel(DAYS.indexOf(d) * 1440 + p.minute, from) }))).filter((m) => m.x < 1440);
        const nowX = rel(now, from);
        return html`<div class="night">
          <span class="day">${this.dayName(i)}</span>
          <div class="track">
            ${bands(list, from, 1440).map((b) => html`<i class=${`band ${b.face === "Off" ? "off" : b.face === "Awake" ? "day" : ""}`} style=${`left:${(b.from / 14.4).toFixed(2)}%;width:${((b.to - b.from) / 14.4).toFixed(2)}%;background:${FACE_COLOR[b.face]}`}></i>`)}
            ${nowX < 1440 ? html`<i class="nowline" style=${`left:${(nowX / 14.4).toFixed(2)}%`}></i>` : nothing}
            ${marks.map((m) => html`<button class=${`mark ${m.p.enabled ? "" : "disabled"}`} style=${`left:${(m.x / 14.4).toFixed(2)}%;--c:${FACE_COLOR[m.p.face]}`}
              title=${`${m.p.name} · ${this.time(m.p.minute)}`} aria-label=${this.t("edit", { name: m.p.name })} @click=${() => this.edit(m.p)}></button>`)}
          </div>
        </div>`;
      })}
    </div>`;
  }

  private renderList(list: Found[]) {
    return html`<div class="list">
      ${list.map((p) => (this.editing && this.editing === (p.eventId ?? p.switchId) ? this.renderEditor(p) : html`<div class=${`prog ${p.enabled ? "" : "disabled"}`}>
        <button class="open" @click=${() => this.edit(p)} aria-label=${this.t("edit", { name: p.name })}>
          <span class="pface">${this.mini(p.face)}</span>
          <span class="ptime">${this.time(p.minute)}</span>
          <span class="pname">${p.name}<span class="pdays">${DAYS.map((d, i) => html`<i class=${p.days.includes(d) ? "on" : ""}>${this.dayName(i, "narrow")}</i>`)}</span></span>
        </button>
        <button class="toggle" role="switch" aria-checked=${p.enabled} aria-label=${p.name} @click=${() => this.call("switch", "toggle", {}, { entity_id: p.switchId })}><i></i></button>
      </div>`))}
      ${this.editing === "new" ? this.renderEditor() : html`<button class="btn add" @click=${() => this.edit()}><svg viewBox="0 0 24 24" class="i"><path d=${mdiPlus}></path></svg>${this.t("add")}</button>`}
    </div>`;
  }

  private edit(p?: Found) {
    this.editing = p ? p.eventId ?? p.switchId : "new";
    this.draft = p
      ? { name: p.name, minute: p.minute, days: [...p.days], face: p.face, volume: p.volume, enabled: p.enabled }
      : { name: "", minute: 7 * 60, days: ["mon", "tue", "wed", "thu", "fri"], face: "Awake", volume: 0, enabled: true };
    this.confirmDelete = false;
    this.updateComplete.then(() => this.renderRoot.querySelector<HTMLInputElement>(".editor input")?.focus());
  }

  private renderEditor(p?: Found) {
    const d = this.draft!, set = (patch: Partial<Programme>) => (this.draft = { ...d, ...patch });
    const canEdit = !p || !!p.eventId;
    return html`<div class="editor" style=${`--c:${FACE_COLOR[d.face]}`}>
      <div class="erow">
        <label class="field grow"><span>${this.t("name")}</span><input .value=${d.name} placeholder=${this.t("new_programme")} @input=${(e: Event) => set({ name: (e.target as HTMLInputElement).value })} /></label>
        <label class="field"><span>${this.t("time")}</span><input type="time" .value=${toHHMM(d.minute)} @input=${(e: Event) => set({ minute: toMinute((e.target as HTMLInputElement).value) })} /></label>
      </div>
      <div class="label">${this.t("days")}</div>
      <div class="days">${DAYS.map((day, i) => html`<button aria-pressed=${d.days.includes(day)} aria-label=${this.dayName(i, "long")}
        @click=${() => set({ days: d.days.includes(day) ? d.days.filter((x) => x !== day) : DAYS.filter((x) => x === day || d.days.includes(x)) })}>${this.dayName(i, "narrow")}</button>`)}</div>
      <div class="label">${this.t("face")}</div>
      <div class="faces">${FACES.map((f) => html`<button aria-pressed=${d.face === f} title=${this.t(`face_${f}` as Key)} @click=${() => set({ face: f })}>${this.mini(f)}<span>${this.t(`face_${f}` as Key)}</span></button>`)}</div>
      <label class="slider"><span>${this.t("volume")}</span><b>${d.volume ? `${d.volume} %` : this.t("silent")}</b>
        <input type="range" min="0" max="100" .value=${String(d.volume)} @input=${(e: Event) => set({ volume: Number((e.target as HTMLInputElement).value) })} /></label>
      ${p?.brightness ? html`<div class="muted small">${this.t("read_only", { pct: p.brightness })}</div>` : nothing}
      <div class="actions">
        ${p?.eventId ? html`<button class=${`btn ${this.confirmDelete ? "danger" : "icon"}`} ?disabled=${this.busy} aria-label=${this.t("delete")} @click=${() => this.deleteProgramme(p)}>
          <svg viewBox="0 0 24 24" class="i"><path d=${mdiDeleteOutline}></path></svg>${this.confirmDelete ? this.t("confirm_delete") : nothing}</button>` : nothing}
        <span class="grow"></span>
        <button class="btn" @click=${() => (this.editing = undefined)}>${this.t("cancel")}</button>
        <button class="btn primary" ?disabled=${this.busy || !canEdit || !d.days.length} @click=${() => this.save(p)}>${this.t("save")}</button>
      </div>
    </div>`;
  }

  private async save(p?: Found) {
    const d = this.draft!;
    const data = { name: d.name || this.t("new_programme"), time: toHHMM(d.minute), enabled: d.enabled, repeat: toRepeat(d.days), face_define: FACE_DEFINE[d.face], volume: d.volume };
    this.busy = true;
    try {
      await (p ? this.call(DOMAIN, "update_alarm", { event_id: p.eventId, ...data }) : this.call(DOMAIN, "create_alarm", data));
      this.editing = undefined;
    } finally { this.busy = false; }
  }

  private async deleteProgramme(p: Found) {
    if (!this.confirmDelete) { this.confirmDelete = true; return; }
    this.busy = true;
    try {
      await this.call(DOMAIN, "delete_alarm", { event_id: p.eventId });
      this.editing = undefined;
    } finally { this.busy = false; }
  }

  /** A face, drawn: on the Remi's screen, or alone in a small round button. */
  private face(f: Face, cx: number, cy: number, r: number, color = FACE_COLOR[f]) {
    const ex = r * 0.38, ey = cy - r * 0.12, er = r * 0.13, w = Math.max(1.5, r * 0.09);
    const stroke = `stroke:${color};stroke-width:${w};fill:none;stroke-linecap:round`;
    const eye = (x: number) => {
      if (f === "Sleepy") return svg`<path d=${`M${x - er} ${ey} Q${x} ${ey + er * 1.2} ${x + er} ${ey}`} style=${stroke}></path>`;
      if (f === "Semi-Awake") return svg`<path d=${`M${x - er} ${ey} A${er} ${er} 0 0 0 ${x + er} ${ey} Z`} style=${`fill:${color}`}></path><path d=${`M${x - er * 1.2} ${ey} L${x + er * 1.2} ${ey}`} style=${stroke}></path>`;
      return svg`<circle cx=${x} cy=${ey} r=${er} style=${`fill:${color}`}></circle>`;
    };
    const my = cy + r * 0.3, mw = r * 0.3;
    const mouth = {
      Sleepy: svg`<path d=${`M${cx - mw * 0.4} ${my} L${cx + mw * 0.4} ${my}`} style=${stroke}></path>
        <text x=${cx + r * 0.42} y=${cy - r * 0.42} style=${`fill:${color};font-size:${r * 0.32}px;font-weight:700`}>z</text>`,
      "Semi-Awake": svg`<path d=${`M${cx - mw * 0.6} ${my} Q${cx} ${my + r * 0.08} ${cx + mw * 0.6} ${my}`} style=${stroke}></path>`,
      Awake: svg`<path d=${`M${cx - mw} ${my - r * 0.04} Q${cx} ${my + r * 0.22} ${cx + mw} ${my - r * 0.04}`} style=${stroke}></path>`,
      Smiley: svg`<path d=${`M${cx - mw * 1.2} ${my - r * 0.08} Q${cx} ${my + r * 0.42} ${cx + mw * 1.2} ${my - r * 0.08} Z`} style=${`fill:${color}`}></path>`,
      Off: svg``,
    }[f];
    return f === "Off" ? nothing : svg`${eye(cx - ex)}${eye(cx + ex)}${mouth}`;
  }

  private mini(f: Face): TemplateResult {
    return html`<svg viewBox="0 0 32 32" class="mini" aria-hidden="true">
      <circle cx="16" cy="16" r="15" style=${`fill:color-mix(in srgb, ${FACE_COLOR[f]} 18%, transparent)`}></circle>
      ${f === "Off" ? svg`<path d="M10 16 L22 16" style=${`stroke:${FACE_COLOR.Off};stroke-width:2;stroke-linecap:round`}></path>` : this.face(f, 16, 17, 14)}</svg>`;
  }

  /** A stylised night light in the Remi's colour, its screen showing the face. Not the maker's artwork. */
  private drawRemi(f: Face) {
    const body = BODY[this.config!.color ?? "blue"] ?? BODY.blue;
    const lit = f !== "Off";
    return html`<svg viewBox="0 0 140 150" aria-hidden="true">
      <defs><radialGradient id="glow"><stop offset="0" stop-color=${FACE_COLOR[f]} stop-opacity="0.35"></stop><stop offset="1" stop-color=${FACE_COLOR[f]} stop-opacity="0"></stop></radialGradient></defs>
      ${lit ? svg`<circle cx="70" cy="66" r="70" fill="url(#glow)"></circle>` : nothing}
      <ellipse cx="70" cy="142" rx="46" ry="5" class="shadow"></ellipse>
      <path d="M70 12 C112 12 126 44 126 82 C126 118 104 138 70 138 C36 138 14 118 14 82 C14 44 28 12 70 12 Z" style=${`fill:${body}`}></path>
      <path d="M70 12 C112 12 126 44 126 82 C126 118 104 138 70 138" class="shade"></path>
      <circle cx="70" cy="72" r="38" class="screen"></circle>
      ${this.face(f, 70, 74, 34, lit ? FACE_COLOR[f] : "#555")}
    </svg>`;
  }

  static styles = [baseStyles, css`
    .empty { padding: 8px; }
    .head { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
    .head h2 { margin: 0; font-size: 20px; font-weight: 600; flex: 1; }
    .i { width: 18px; height: 18px; fill: currentColor; flex: none; }
    .main { display: grid; gap: 16px; }
    @container (min-width: 720px) { .main { grid-template-columns: 280px minmax(0, 1fr); } }
    .hero { display: flex; align-items: center; gap: 14px; margin-bottom: 12px; }
    .device { width: 110px; flex: none; }
    .device svg, .device img { width: 100%; display: block; }
    .device img { object-fit: contain; max-height: 130px; }
    .shadow { fill: rgba(0, 0, 0, 0.18); }
    .shade { fill: none; stroke: rgba(0, 0, 0, 0.12); stroke-width: 6; }
    .screen { fill: #1c2027; }
    .facename { font-size: 24px; font-weight: 700; }
    .label { font-size: 13px; color: var(--secondary-text-color); margin: 10px 0 6px; }
    .faces { display: flex; gap: 6px; flex-wrap: wrap; }
    .faces button { display: inline-flex; flex-direction: column; align-items: center; gap: 2px; min-width: 44px; min-height: 44px; padding: 4px; border: 2px solid transparent; border-radius: 12px; background: var(--mc-soft); cursor: pointer; font-size: 11px; }
    .faces button[aria-pressed="true"] { border-color: var(--mc-accent); background: color-mix(in srgb, var(--mc-accent) 12%, transparent); }
    .mini { width: 32px; height: 32px; display: block; }
    .slider { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; margin-top: 12px; font-size: 14px; }
    .slider input { grid-column: 1 / -1; width: 100%; accent-color: var(--mc-accent); min-height: 28px; }
    details { margin-top: 12px; }
    summary { cursor: pointer; color: var(--secondary-text-color); font-size: 14px; min-height: 32px; display: flex; align-items: center; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 10px; font-size: 14px; }
    select { min-height: 36px; border-radius: 10px; border: 1px solid var(--mc-line); background: var(--card-background-color); padding: 0 8px; }
    .gap { margin-top: 18px; }
    .week { display: grid; gap: 4px; }
    .ticks, .night { display: grid; grid-template-columns: 44px 1fr; align-items: center; }
    .ticks { font-size: 11px; color: var(--secondary-text-color); }
    .scale { position: relative; height: 16px; }
    .scale span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
    .scale span:first-child { transform: none; }
    .scale span:last-child { transform: translateX(-100%); }
    .day { font-size: 13px; color: var(--secondary-text-color); text-transform: capitalize; }
    .track { position: relative; height: 22px; border-radius: 7px; background: var(--mc-soft); overflow: visible; }
    .band { position: absolute; top: 3px; bottom: 3px; opacity: 0.75; }
    .band:first-child { border-radius: 5px 0 0 5px; }
    .band.off { opacity: 0.25; }
    .band.day { opacity: 0.4; }
    .nowline { position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; background: var(--primary-text-color); border-radius: 1px; }
    .mark { position: absolute; top: 50%; width: 14px; height: 14px; margin: -7px 0 0 -7px; padding: 0; border-radius: 50%; border: 2px solid var(--card-background-color); background: var(--c); cursor: pointer; }
    .mark.disabled { background: var(--card-background-color); border-color: var(--c); }
    .mark::before { content: ""; position: absolute; inset: -10px; }
    .list { display: grid; gap: 8px; }
    .prog { display: flex; align-items: center; gap: 8px; padding: 6px 10px 6px 6px; border-radius: 12px; background: var(--mc-soft); }
    .prog.disabled .open { opacity: 0.5; }
    .open { flex: 1; display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 0 4px; border: 0; background: none; cursor: pointer; text-align: left; min-width: 0; }
    .ptime { font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums; min-width: 64px; }
    .pname { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: 14px; }
    .pdays { display: flex; gap: 3px; }
    .pdays i { font-style: normal; font-size: 11px; width: 16px; text-align: center; color: var(--secondary-text-color); opacity: 0.45; text-transform: uppercase; }
    .pdays i.on { opacity: 1; color: var(--primary-text-color); font-weight: 700; }
    .toggle { width: 48px; height: 44px; border: 0; padding: 0; background: none; cursor: pointer; flex: none; display: grid; place-items: center; }
    .toggle i { width: 38px; height: 22px; border-radius: 11px; background: var(--mc-line); position: relative; transition: background 0.2s; }
    .toggle i::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform 0.2s; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3); }
    .toggle[aria-checked="true"] i { background: var(--mc-accent); }
    .toggle[aria-checked="true"] i::after { transform: translateX(16px); }
    .add { justify-self: start; }
    .editor { padding: 12px; border-radius: 12px; border: 2px solid var(--c); background: color-mix(in srgb, var(--c) 6%, transparent); }
    .erow { display: flex; gap: 10px; flex-wrap: wrap; }
    .field { display: grid; gap: 4px; font-size: 13px; color: var(--secondary-text-color); }
    .field input { min-height: 40px; border-radius: 10px; border: 1px solid var(--mc-line); background: var(--card-background-color); color: var(--primary-text-color); padding: 0 10px; font: inherit; font-size: 16px; }
    .grow { flex: 1; }
    .days { display: flex; gap: 6px; }
    .days button { width: 40px; height: 40px; border-radius: 50%; border: 0; background: var(--mc-soft); cursor: pointer; text-transform: uppercase; font-weight: 600; }
    .days button[aria-pressed="true"] { background: var(--mc-accent); color: var(--text-primary-color, #fff); }
    .actions { display: flex; gap: 8px; margin-top: 14px; align-items: center; }
    .btn.danger { background: var(--mc-err); color: #fff; }
    .small { font-size: 12px; margin-top: 6px; }
  `];
}

declare global { interface HTMLElementTagNameMap { "lifelike-remi-card": RemiCard } }

registerCard("lifelike-remi-card", "Sleep trainer (Lifelike)", "A Remi night light: its face now, the week's programmes, and their settings.");
