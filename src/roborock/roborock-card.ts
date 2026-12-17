import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { baseStyles } from "../core/styles";
import { known, label, moreInfo, num, registerCard, type HassEntity, type HomeAssistant } from "../core/ha";
import { language, translate, type Key } from "./localize";
import { findEntities, roomIcon, type Found } from "./entities";
import { parseMap, type ParsedMap } from "./map-parse";
import { MapView, type MapTool, type Zone } from "./map-view";
import { emptyProgram, programId, programScript, readProgram, type Program } from "./programs";
import { backupMap, deleteMap, renameMap, restoreMap, saveNewMap, startMapping, type MapCommand } from "./maps";

export interface RoborockCardConfig {
  type: string;
  entity: string;
  name?: string;
  /** Cut-out picture of the device, e.g. /local/ha-roborock-card/qrevo.webp. */
  image?: string;
  map_height?: number;
  default_view?: "2d" | "3d";
  /** App routines to show (button entities), in this order. The card's own programs are always shown. */
  /** Script that cleans another floor: unlike the card, it carries on once the page is closed. */
  clean_script?: string;
  /** Names of the script's two variables, `floor` (floor name) and `rooms` (list of room numbers) by default. */
  clean_script_variables?: { floor?: string; rooms?: string };
  /** Seconds between two position requests while cleaning. 0: never. */
  position_interval?: number;
  entities?: Record<string, string>;
  programs?: string[];
  room_icons?: Record<string, string>;
}

interface Floor { name: string; image: string; rooms: Record<string, string> }

/** Role, icon, rated life in hours. */
const WEAR: [Key, string, number][] = [
  ["main_brush", "mdi:brush", 300],
  ["side_brush", "mdi:pinwheel-outline", 200],
  ["filter", "mdi:air-filter", 150],
  ["sensors", "mdi:eye-outline", 30],
  ["strainer", "mdi:filter-variant", 150],
];
/** Below these thresholds (in hours), the card asks for maintenance. */
const WEAR_LOW: Record<string, number> = { main_brush: 10, side_brush: 10, filter: 10, sensors: 1, strainer: 1 };
const PAUSED = new Set(["paused"]);
// The last 2D/3D choice, per robot, on this device: it applies to every floor and every card of the robot.
const VIEW_KEY = "roborock-card:view:";
const VIEW_EVENT = "roborock-card-view";
function storedView(entity: string) {
  try { return localStorage.getItem(VIEW_KEY + entity) ?? undefined; } catch { return undefined; }
}
const WASHING = /washing|wash_the_mop/;

@customElement("roborock-card")
export class RoborockCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: RoborockCardConfig;
  @state() private floors: Floor[] = [];
  @state() private floor?: string;
  @state() private map?: ParsedMap;
  @state() private picked: number[] = [];
  @state() private tool: MapTool = "rooms";
  @state() private zones: Zone[] = [];
  @state() private goal?: { x: number; y: number };
  @state() private repeat = 1;
  @state() private view3d = false;
  @state() private big = false;
  @state() private pathOn?: boolean;
  /** A question before acting. `where` puts it in the robot maps section instead of under the map. */
  @state() private ask?: { text: string; go: string; run: () => Promise<unknown>; where?: "maps" };
  @state() private renaming?: { flag: number; name: string };
  @state() private mapsOpen = false;
  /** Program being created (no id) or edited. Its floor and rooms are the ones picked on the map. */
  @state() private edit?: Program & { id?: string };
  @state() private busy = false;
  @state() private note?: { text: string; error?: boolean };
  /** No WebGL in this browser: show the plain map image. */
  @state() private noGl = false;
  @query(".gl") private gl?: HTMLElement;
  @query(".stage") private stage?: HTMLElement;
  @query(".labels") private labels?: HTMLElement;

  private found: Found = { roles: {}, programs: [], maps: [], scripts: [] };
  private watched: string[] = [];
  @state() private names?: { flag: number; name: string; rooms: Record<string, string> }[];
  private view?: MapView;
  private canvas?: HTMLCanvasElement;
  private loaded?: string;
  private loadedFloor?: string;
  private ro?: ResizeObserver;
  private poll = 0;
  private noteTimer = 0;
  private live?: { x: number; y: number };

  static getStubConfig(hass: HomeAssistant) {
    const v = Object.values(hass.entities ?? {}).find((e) => e.platform === "roborock" && e.entity_id.startsWith("vacuum."));
    return { entity: v?.entity_id ?? "", grid_options: { columns: "full" } };
  }

  static getConfigForm() {
    const t = (k: string) => translate(language((document.querySelector("home-assistant") as any)?.hass), `cfg_${k}` as Key);
    return {
      schema: [
        { name: "entity", required: true, selector: { entity: { domain: "vacuum", integration: "roborock" } } },
        { name: "name", selector: { text: {} } },
        { name: "image", selector: { text: {} } },
        { name: "default_view", selector: { select: { mode: "dropdown", options: [{ value: "2d", label: "2D" }, { value: "3d", label: "3D" }] } } },
        { name: "map_height", selector: { number: { min: 260, max: 1000, step: 20, unit_of_measurement: "px" } } },
        { name: "position_interval", selector: { number: { min: 0, max: 60, unit_of_measurement: "s" } } },
        { name: "clean_script", selector: { entity: { domain: "script" } } },
        {
          name: "clean_script_variables", type: "expandable", title: t("clean_script_variables"), schema: [
            { name: "floor", selector: { text: {} } },
            { name: "rooms", selector: { text: {} } },
          ],
        },
        { name: "programs", selector: { entity: { multiple: true, domain: "button", integration: "roborock" } } },
        {
          name: "", type: "expandable", flatten: true, title: t("advanced"), schema: [
            { name: "room_icons", selector: { object: {} } },
            { name: "entities", selector: { object: {} } },
          ],
        },
      ],
      computeLabel: (s: { name: string }) => t(s.name),
    };
  }

  setConfig(config: RoborockCardConfig) {
    if (!config?.entity?.startsWith("vacuum.")) throw new Error("Set the robot: entity: vacuum.…");
    this.config = config;
    this.view3d = (storedView(config.entity) ?? config.default_view) === "3d";
    this.watched = [];
  }

  getCardSize() { return 14; }
  getGridOptions() { return { columns: "full", min_columns: 6 }; }

  // --- Lifecycle ---------------------------------------------------------
  connectedCallback() {
    super.connectedCallback();
    document.addEventListener("keydown", this.onKey);
    window.addEventListener(VIEW_EVENT, this.onView);
    if (this.hasUpdated) this.requestUpdate();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener("keydown", this.onKey);
    window.removeEventListener(VIEW_EVENT, this.onView);
    this.ro?.disconnect();
    this.ro = undefined;
    this.view?.dispose();
    this.view = undefined;
    this.canvas?.remove();
    this.canvas = undefined;
    this.stage?.removeAttribute("popover");
    this.big = false;
    window.clearTimeout(this.poll);
    this.poll = 0;
  }

  private onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape" && this.big) this.expand(false); };
  /** Another card of the same robot switched between 2D and 3D. */
  private onView = (ev: Event) => {
    const { entity, view } = (ev as CustomEvent).detail;
    if (entity === this.config?.entity && (view === "3d") !== this.view3d) this.set3d(view === "3d", false);
  };

  protected shouldUpdate(changed: PropertyValues) {
    if (!changed.has("hass") || changed.size > 1) return true;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!old || !this.hass || !this.watched.length) return true;
    return old.themes !== this.hass.themes || old.entities !== this.hass.entities || this.watched.some((id) => old.states[id] !== this.hass!.states[id]);
  }

  protected willUpdate(changed: PropertyValues) {
    const { hass, config } = this;
    if (!hass || !config) return;
    const old = changed.get("hass") as HomeAssistant | undefined;
    if (!this.watched.length || (old && old.entities !== hass.entities)) {
      this.found = findEntities(hass, config.entity, config.entities);
      if (config.programs) this.found.programs = config.programs;
      this.watched = [config.entity, ...Object.values(this.found.roles), ...this.found.maps, ...this.found.programs, ...this.found.scripts];
    }
    if (changed.has("hass") || changed.has("config")) this.readFloors();
    const sel = this.ent("floor")?.state;
    const was = old && this.found.roles.floor ? old.states[this.found.roles.floor]?.state : undefined;
    if (!this.floor || (was !== undefined && was !== sel)) this.show(this.floors.find((f) => f.name === sel)?.name ?? this.floors[0]?.name);
  }

  protected updated() {
    if (!this.hass || !this.isConnected) return;
    if (!this.names) { this.names = []; void this.fetchNames(); }
    this.startView();
    const dark = !!this.hass.themes?.darkMode;
    const accent = getComputedStyle(this).getPropertyValue("--primary-color").trim() || "#03a9f4";
    this.view?.setTheme({ dark, accent });
    this.view?.setSelection(this.tool === "rooms" ? this.picked : [], this.activeRoom());
    this.view?.setPath(this.pathShown);
    void this.loadMap();
    this.schedulePoll();
  }

  private startView() {
    if (this.view || !this.gl || this.noGl) return;
    // Home Assistant detaches and re-attaches the card when switching views. That takes a fresh canvas:
    // a released WebGL context cannot be recovered.
    this.canvas = document.createElement("canvas");
    this.gl.append(this.canvas);
    try {
      this.view = new MapView(this.canvas, {
        room: (id) => this.toggle(id),
        zone: (z) => { if (this.zones.length < 5) this.zones = [...this.zones, z]; this.syncZones(); },
        point: (p) => { this.goal = p; this.syncZones(); },
        frame: (project) => this.placeLabels(project),
      });
    } catch (err) {
      console.error("roborock-card", err);
      this.canvas.remove();
      this.noGl = true;
      return;
    }
    this.view.set3d(this.view3d, false);
    this.ro = new ResizeObserver(() => this.canvas && this.view?.resize(this.canvas.clientWidth, this.canvas.clientHeight));
    this.ro.observe(this.canvas);
    this.loaded = undefined;
    if (this.map) this.view.setMap(this.map, false);
  }

  // --- Data ----------------------------------------------------------------
  private t(key: Key, vars?: Record<string, string | number>) { return translate(language(this.hass), key, vars); }
  private ent(role: string): HassEntity | undefined { return this.hass?.states[this.found.roles[role]]; }
  private on(role: string) { return this.ent(role)?.state === "on"; }
  private get vacuum() { return this.hass?.states[this.config!.entity]; }
  private get running() { return ["cleaning", "returning"].includes(this.vacuum?.state ?? "") || this.on("cleaning"); }
  private get paused() { return PAUSED.has(this.vacuum?.state ?? ""); }
  private get here() { const s = this.ent("floor")?.state; return !s || s === this.floor; }
  private get pathShown() { return this.pathOn ?? (this.running && this.here); }

  private async fetchNames() {
    try {
      const r = await this.hass!.callService("roborock", "get_maps", {}, { entity_id: this.config!.entity }, false, true);
      const maps = r?.response?.[this.config!.entity]?.maps ?? [];
      this.names = maps.map((m: any) => ({ flag: Number(m.flag), name: m.name || `Map ${m.flag}`, rooms: Object.fromEntries(Object.entries(m.rooms ?? {})) }));
      this.readFloors();
    } catch (err) {
      console.warn("roborock-card: room names unavailable", err);
    }
  }

  private readFloors() {
    const next = this.found.maps.map((image) => {
      const a = this.hass!.states[image]?.attributes ?? {};
      const full = String(a.friendly_name ?? image);
      const m = this.names?.find((n) => full.endsWith(`${n.name}_custom`));
      const name = m?.name ?? ((this.ent("floor")?.attributes.options ?? []) as string[]).find((o) => full.endsWith(`${o}_custom`)) ?? full;
      const rooms = m?.rooms ?? Object.fromEntries(Object.entries(a.rooms ?? {}).map(([id, r]: [string, any]) => [id, r.name ?? this.t("room_n", { id })]));
      return { name, image, rooms };
    });
    const order = (this.ent("floor")?.attributes.options ?? []) as string[];
    next.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    if (JSON.stringify(next) !== JSON.stringify(this.floors)) this.floors = next;
  }

  private get current() { return this.floors.find((f) => f.name === this.floor); }

  private async loadMap() {
    const f = this.current, e = f && this.hass!.states[f.image];
    if (!f || !e || !known(e) || !this.view) return;
    const key = `${f.image}|${e.state}|${JSON.stringify(e.attributes.calibration_points)}`;
    if (key === this.loaded) return;
    this.loaded = key;
    try {
      const res = await fetch(`${e.attributes.entity_picture}&state=${encodeURIComponent(e.state)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
      const c = document.createElement("canvas");
      c.width = bmp.width; c.height = bmp.height;
      const ctx = c.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(bmp, 0, 0);
      const map = parseMap({
        width: bmp.width, height: bmp.height, data: ctx.getImageData(0, 0, bmp.width, bmp.height).data,
        calibration: e.attributes.calibration_points, rooms: e.attributes.rooms ?? {},
      });
      bmp.close();
      if (this.loaded !== key || !this.view) return;
      this.map = map;
      this.view.setMap(map, this.loadedFloor === f.name);
      this.loadedFloor = f.name;
      this.view.setPath(this.pathShown);
      this.placeRobot();
      this.syncZones();
    } catch (err) {
      console.error("roborock-card", err);
      // Retried when the image changes next; the map already on screen stays.
      if (!this.map) this.note = { text: this.t("map_failed"), error: true };
    }
  }

  private placeRobot() {
    const m = this.map;
    if (!m || !this.view || this.loadedFloor !== this.floor) return;
    const live = this.here && this.running && this.live ? m.toCell(this.live.x, this.live.y) : undefined;
    const p = this.here ? live ?? m.robot : undefined;
    this.view.setRobot(p, this.running);
    this.view.extendPath(live);
  }

  /** The map only comes once in a while: in between, ask the robot where it is. */
  private schedulePoll() {
    const every = this.config!.position_interval ?? 5;
    if (!this.running || !this.here || !every) { window.clearTimeout(this.poll); this.poll = 0; this.live = undefined; return; }
    if (this.poll) return;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        try {
          const r = await this.hass!.callService("roborock", "get_vacuum_current_position", {}, { entity_id: this.config!.entity }, false, true);
          const p = r?.response?.[this.config!.entity];
          if (Number.isFinite(p?.x)) { this.live = p; this.placeRobot(); }
        } catch { /* The robot does not always answer: keep the last position. */ }
      }
      if (this.poll && this.isConnected) this.poll = window.setTimeout(tick, every * 1000);
    };
    this.poll = window.setTimeout(tick, 300);
  }

  private activeRoom() {
    if (!this.running || !this.here) return undefined;
    const name = this.ent("room")?.state;
    const id = Object.entries(this.current?.rooms ?? {}).find(([, n]) => n === name)?.[0];
    return id ? Number(id) : undefined;
  }

  // --- Room labels ----------------------------------------------------
  private placeLabels(project: (x: number, y: number, z?: number) => { x: number; y: number }) {
    const box = this.labels, m = this.map;
    if (!box || !m) return;
    const z = this.view!.labelHeight;
    const els = new Map([...box.querySelectorAll<HTMLElement>("[data-room]")].map((e) => [Number(e.dataset.room), e]));
    const W = box.clientWidth, H = box.clientHeight;
    const order = [...m.rooms].sort((a, b) => Number(this.picked.includes(b.id)) - Number(this.picked.includes(a.id)) || b.area - a.area);
    // First an icon for every room, then the full name where it fits: no room is left out.
    const boxes = new Map<number, number[]>();
    const free = (id: number, b: number[]) => ![...boxes].some(([k, t]) => k !== id && b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
    const spot = (p: { x: number; y: number }, el: HTMLElement) => {
      const w = el.offsetWidth + 4, h = el.offsetHeight + 4;
      // A wide label stays inside the frame.
      const x = p.x > 0 && p.x < W ? Math.max(w / 2, Math.min(W - w / 2, p.x)) : p.x;
      return [x - w / 2, p.y - h / 2, x + w / 2, p.y + h / 2];
    };
    const at = new Map(order.map((r) => [r.id, project(r.label.x, r.label.y, z)]));
    const bot = this.view!.moving;
    if (bot) {
      // Labels step aside for the moving robot.
      const c = project(bot.x, bot.y, 2);
      for (const p of at.values())
        if (Math.abs(p.x - c.x) < 64 && Math.abs(p.y - c.y) < 36) p.y = c.y + (p.y > c.y ? 36 : -36);
    }
    for (const mode of ["icon", "full"])
      for (const r of order) {
        const el = els.get(r.id), p = at.get(r.id)!;
        if (!el) continue;
        if (mode === "full" && !boxes.has(r.id)) continue;
        el.dataset.mode = mode;
        const b = spot(p, el);
        const q = project(r.label.x + r.label.radius, r.label.y, z), room = Math.hypot(q.x - p.x, q.y - p.y) * 2;
        if (free(r.id, b) && (mode === "icon" || room > (b[2] - b[0]) * 0.42)) boxes.set(r.id, b);
        else if (mode === "full") el.dataset.mode = "icon";
      }
    for (const r of order) {
      const el = els.get(r.id), p = at.get(r.id)!;
      if (!el) continue;
      const b = boxes.get(r.id);
      if (b) p.x = (b[0] + b[2]) / 2;
      const inside = p.x > -20 && p.y > -20 && p.x < W + 20 && p.y < H + 20;
      el.style.visibility = boxes.has(r.id) && inside ? "visible" : "hidden";
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
    }
    box.querySelectorAll<HTMLElement>("[data-zone]").forEach((el) => {
      const a = this.zones[Number(el.dataset.zone)];
      if (!a) return;
      const p = project(a.x + a.w, a.y, 0.5);
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
    });
  }

  // --- Actions ----------------------------------------------------------------------
  private show(name?: string) {
    if (!name || name === this.floor) return;
    this.floor = name;
    this.map = undefined;
    this.loaded = undefined;
    this.reset();
  }

  private reset() { this.picked = []; this.zones = []; this.goal = undefined; this.ask = undefined; this.repeat = 1; this.syncZones(); }

  private toggle(id: number) {
    this.ask = undefined;
    this.picked = this.picked.includes(id) ? this.picked.filter((p) => p !== id) : [...this.picked, id];
  }

  private setTool(t: MapTool) { this.tool = t; this.reset(); this.view?.setTool(t); }

  private syncZones() { this.view?.setZones(this.zones, this.goal); }

  private set3d(on: boolean, share = true) {
    this.view3d = on;
    this.view?.set3d(on);
    if (!share) return;
    const view = on ? "3d" : "2d";
    try { localStorage.setItem(VIEW_KEY + this.config!.entity, view); } catch { /* Private browsing: kept until the page reloads. */ }
    window.dispatchEvent(new CustomEvent(VIEW_EVENT, { detail: { entity: this.config!.entity, view } }));
  }

  /** Full screen through the browser's top layer: no dashboard container can clip the map. */
  private expand(on: boolean) {
    const s = this.stage as any;
    if (!s) return;
    if (on) { s.setAttribute("popover", "manual"); s.showPopover?.(); } else { s.hidePopover?.(); s.removeAttribute("popover"); }
    this.big = on;
    this.view?.setExpanded(on);
  }

  private say(text: string, error = false) {
    this.note = { text, error };
    window.clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => (this.note = undefined), error ? 9000 : 4000);
  }

  private async run(done: string, fn: () => Promise<unknown>) {
    this.busy = true;
    this.ask = undefined;
    try {
      await fn();
      if (done) this.say(done);
    } catch (err: any) {
      this.say(this.t("failed", { error: err?.message ?? String(err) }), true);
    } finally {
      this.busy = false;
    }
  }

  private call(domain: string, service: string, data: object = {}, entity = this.config!.entity) {
    return this.hass!.callService(domain, service, data, { entity_id: entity });
  }
  private command(command: string, params: unknown) { return this.call("vacuum", "send_command", { command, params }); }
  private press(entity: string, name: string) {
    const [domain] = entity.split(".");
    return this.run(this.t("say_program", { name }), () => this.call(domain, domain === "script" ? "turn_on" : "press", {}, entity));
  }

  // --- The card's programs (scripts) ---------------------------------------------------------------
  private get admin() { return !!this.hass?.user?.is_admin && !!this.hass.callApi; }

  private async readScript(entity: string) {
    return readProgram(await this.hass!.callApi!("GET", `config/script/config/${entity.slice("script.".length)}`));
  }

  /** The robot must already stand on the program's floor: ask first, as for rooms picked on another floor. */
  private async runProgram(entity: string, name: string) {
    let floor = "";
    if (this.admin) try { floor = (await this.readScript(entity))?.floor ?? ""; } catch { /* Run it as it is. */ }
    const robot = this.ent("floor")?.state;
    if (!floor || !robot || floor === robot) return this.press(entity, name);
    this.ask = { text: this.t("move_robot", { robot, floor }), go: this.t("move_done"), run: () => this.press(entity, name) };
  }

  private async editProgram(entity?: string) {
    this.setTool("rooms");
    if (!entity) { this.edit = emptyProgram(); return; }
    try {
      const p = await this.readScript(entity);
      if (!p) throw new Error(this.t("program_unreadable"));
      if (p.floor) this.show(p.floor);
      this.picked = p.rooms.map(Number);
      this.repeat = p.repeat || 1;
      this.edit = { ...p, id: entity.slice("script.".length) };
    } catch (err: any) {
      this.say(this.t("failed", { error: err?.message ?? String(err) }), true);
    }
  }

  private saveProgram() {
    const e = this.edit!, hass = this.hass!, roles = this.found.roles, floors = this.floors.length > 1 && !!roles.floor;
    const { id: old, ...rest } = e;
    const p: Program = { ...rest, name: e.name.trim(), floor: floors ? this.floor ?? "" : "", rooms: [...this.picked], repeat: this.repeat };
    const id = old ?? programId(this.config!.entity, p.name, Object.keys(hass.states));
    const body = programScript(p, { vacuum: this.config!.entity, floor: floors ? roles.floor : undefined, mode: roles.mode, water: roles.water, route: roles.route }, this.t("program_description"));
    return this.run(this.t("say_saved", { name: p.name }), async () => {
      await hass.callApi!("POST", `config/script/config/${id}`, body);
      this.edit = undefined;
      this.reset();
    });
  }

  // --- Robot maps (admin) ----------------------------------------------------------------------
  /** The map the robot has loaded; none after a mapping run, until the new map is saved. */
  private get loadedMap() {
    const sel = this.ent("floor");
    return known(sel) ? this.names?.find((m) => m.name === sel.state) : undefined;
  }

  /** A mapping run ended with a map the robot has not saved yet. */
  private get unsavedMap() {
    const sel = this.ent("floor"), v = this.vacuum?.state;
    // "unavailable" is a reload or a lost link, not a new map.
    return sel?.state === "unknown" && !!this.names && (v === "docked" || v === "idle");
  }

  /** Send a map command, then reload what Home Assistant knows of the maps. */
  private async mapCommand(c: MapCommand, reload = true) {
    await this.call("vacuum", "send_command", c.params === undefined ? { command: c.command } : { command: c.command, params: c.params });
    if (reload) await this.reloadMaps();
  }

  /**
   * The integration reads the map list once, and the map images (Roborock Custom Map) are made
   * when that integration starts: reload both, then read the names again.
   */
  private async reloadMaps() {
    await this.call("homeassistant", "reload_config_entry", {}, this.config!.entity);
    const image = this.found.maps[0];
    if (image) await this.call("homeassistant", "reload_config_entry", {}, image);
    await this.dropOldImages();
    this.names = undefined;
  }

  /**
   * Both integrations key a map's image on the map's name ("<robot>_map_<name>",
   * "<robot>_custom_map_<name>"): a renamed or deleted map leaves its old image behind for good.
   * Remove those of this robot from the entity registry.
   */
  private async dropOldImages() {
    const hass = this.hass!;
    if (!hass.callWS) return;
    const r = await hass.callService("roborock", "get_maps", {}, { entity_id: this.config!.entity }, false, true);
    const names = new Set<string>(((r as any)?.response?.[this.config!.entity]?.maps ?? []).map((m: any) => m.name || `Map ${m.flag}`));
    const devices = new Set([this.config!.entity, ...this.found.maps].map((id) => hass.entities?.[id]?.device_id).filter(Boolean));
    const entries = await hass.callWS<{ entity_id: string; platform: string; device_id?: string; unique_id: string }[]>({ type: "config/entity_registry/list" });
    for (const e of entries) {
      const name = /_(?:custom_)?map_(.*)$/.exec(e.unique_id)?.[1];
      if (e.entity_id.startsWith("image.") && (e.platform === "roborock" || e.platform === "roborock_custom_map")
        && e.device_id && devices.has(e.device_id) && name !== undefined && names.size && !names.has(name)) {
        await hass.callWS({ type: "config/entity_registry/remove", entity_id: e.entity_id });
      }
    }
  }

  private mapAsk(text: string, go: string, done: string, c: MapCommand, reload = true) {
    this.ask = { where: "maps", text, go, run: async () => { await this.mapCommand(c, reload); this.say(done); } };
  }

  private renameLoaded() {
    const r = this.renaming!, name = r.name.trim();
    if (!name) return;
    this.renaming = undefined;
    void this.run(this.t("say_map_renamed", { name }), () => this.mapCommand(renameMap(r.flag, name)));
  }

  private renderMaps() {
    if (!this.admin || !this.names?.length && !this.unsavedMap) return nothing;
    const loaded = this.loadedMap, busy = this.busy, still = this.running || this.paused;
    const act = (icon: string, title: string, fn: () => void, off = false) =>
      html`<button class="btn icon" aria-label=${title} title=${title} ?disabled=${busy || still || off} @click=${fn}><ha-icon icon=${icon}></ha-icon></button>`;
    return html`<section class="maps">
      <details .open=${this.mapsOpen || this.unsavedMap} @toggle=${(ev: Event) => (this.mapsOpen = (ev.target as HTMLDetailsElement).open)}>
        <summary><h3>${this.t("maps")}</h3></summary>
        <div class="fields">
          ${(this.names ?? []).map((m) => {
            const on = m.flag === loaded?.flag;
            if (this.renaming?.flag === m.flag) {
              return html`<form class="field" @submit=${(ev: Event) => { ev.preventDefault(); this.renameLoaded(); }}>
                <input class="name" .value=${this.renaming.name} aria-label=${this.t("map_name")} maxlength="24"
                  @input=${(ev: Event) => (this.renaming = { flag: m.flag, name: (ev.target as HTMLInputElement).value })} />
                <span class="acts">${act("mdi:check", this.t("save"), () => this.renameLoaded())}
                  ${act("mdi:close", this.t("cancel"), () => (this.renaming = undefined))}</span></form>`;
            }
            return html`<div class="field"><span>${m.name}${on ? html` <small class="muted">${this.t("map_loaded")}</small>` : nothing}</span>
              <span class="acts">
                ${on
                  ? html`${act("mdi:pencil", this.t("map_rename"), () => (this.renaming = { flag: m.flag, name: m.name }))}
                      ${act("mdi:content-save-outline", this.t("map_backup"), () => this.mapAsk(this.t("map_backup_ask", { name: m.name }), this.t("map_backup"), this.t("say_map_backup", { name: m.name }), backupMap(m.flag)))}
                      ${act("mdi:backup-restore", this.t("map_restore"), () => this.mapAsk(this.t("map_restore_ask", { name: m.name }), this.t("map_restore"), this.t("say_map_restored", { name: m.name }), restoreMap(m.flag)))}`
                  : nothing}
                ${act("mdi:delete-outline", this.t("delete"), () => this.mapAsk(this.t("map_delete_ask", { name: m.name }), this.t("delete"), this.t("say_deleted", { name: m.name }), deleteMap(m.flag)))}
              </span></div>`;
          })}
        </div>
        ${this.ask?.where
          ? html`<div class="ask"><span>${this.ask.text}</span>
              <button class="btn primary" ?disabled=${busy} @click=${() => this.run("", this.ask!.run)}>${this.ask.go}</button>
              <button class="btn" @click=${() => (this.ask = undefined)}>${this.t("cancel")}</button></div>`
          : this.unsavedMap
            ? html`<div class="row"><button class="btn primary grow" ?disabled=${busy}
                @click=${() => this.run(this.t("say_map_saved"), () => this.mapCommand(saveNewMap()))}><ha-icon icon="mdi:map-check-outline"></ha-icon>${this.t("map_save_new")}</button></div>`
            : html`<div class="row"><button class="btn grow" ?disabled=${busy || still || this.vacuum!.state !== "docked"}
                @click=${() => this.mapAsk(this.t("map_new_ask"), this.t("map_new_go"), this.t("say_mapping"), startMapping(), false)}><ha-icon icon="mdi:map-plus"></ha-icon>${this.t("map_new")}</button></div>`}
      </details>
    </section>`;
  }

  private deleteProgram() {
    const { id, name } = this.edit!;
    this.ask = {
      text: this.t("delete_ask", { name }),
      go: this.t("delete"),
      run: async () => {
        await this.hass!.callApi!("DELETE", `config/script/config/${id}`);
        this.edit = undefined;
        this.reset();
        this.say(this.t("say_deleted", { name }));
      },
    };
  }

  private async switchFloor(name: string) {
    const id = this.found.roles.floor;
    await this.call("select", "select_option", { option: name }, id);
    for (let i = 0; i < 60; i++) {
      if (this.hass!.states[id]?.state === name) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(this.t("floor_failed"));
  }

  private start() {
    const floor = this.floor!, ids = [...this.picked], repeat = this.repeat;
    if (this.tool === "rooms" && ids.length) {
      const names = ids.map((id) => this.roomName(id)).join(", ");
      const clean = () => this.command("app_segment_clean", [{ segments: ids, repeat }]);
      const done = this.t("say_rooms", { rooms: names });
      if (this.here) return this.run(done, async () => { await clean(); this.reset(); });
      this.ask = {
        text: this.t("move_robot", { robot: this.ent("floor")?.state ?? "", floor }),
        go: this.t("move_done"),
        run: async () => {
          const vars = this.config!.clean_script_variables;
          if (this.config!.clean_script && repeat === 1)
            await this.hass!.callService("script", "turn_on", { entity_id: this.config!.clean_script, variables: { [vars?.floor ?? "floor"]: floor, [vars?.rooms ?? "rooms"]: ids } });
          else {
            await this.switchFloor(floor);
            await new Promise((r) => setTimeout(r, 5000));
            await clean();
          }
          this.reset();
          this.say(done);
        },
      };
      return;
    }
    if (this.tool === "zone" && this.zones.length) {
      const params = this.zones.map((z) => {
        const a = this.map!.toVacuum(z.x, z.y), b = this.map!.toVacuum(z.x + z.w, z.y + z.h);
        return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y), repeat];
      });
      return this.run(this.t("say_zone"), async () => { await this.command("app_zoned_clean", params); this.reset(); });
    }
    if (this.tool === "goto" && this.goal) {
      const p = this.map!.toVacuum(this.goal.x, this.goal.y);
      return this.run(this.t("say_goto"), async () => { await this.call("roborock", "set_vacuum_goto_position", p); this.reset(); });
    }
    return this.run(this.t("say_all"), () => this.call("vacuum", "start"));
  }

  private roomName(id: number) { return this.current?.rooms[id] ?? this.t("room_n", { id }); }

  // --- Rendering ---------------------------------------------------------------------------
  protected render() {
    const { hass, config } = this;
    if (!hass || !config) return nothing;
    if (!this.vacuum) return html`<ha-card><p>${this.t("robot_missing", { id: config.entity })}</p></ha-card>`;
    return html`<ha-card>
      ${this.renderHeader()}
      <div class="body">
        <div class="main">${this.renderStage()}</div>
        <div class="side">${this.renderSettings()}${this.renderStation()}${this.renderWear()}${this.renderMaps()}</div>
      </div>
    </ha-card>`;
  }

  private headline() {
    const s = this.ent("status"), v = this.vacuum!;
    const room = this.ent("room");
    if (this.on("drying")) {
      const h = num(this.ent("drying_left"));
      return h ? this.t("drying_left", { time: hours(h) }) : this.t("drying");
    }
    if (v.state === "cleaning" && known(room)) return this.t("cleaning_room", { room: room.state });
    return s && known(s) ? label(this.hass!, s) : label(this.hass!, v);
  }

  private renderHeader() {
    const bat = num(this.ent("battery")), prog = num(this.ent("progress")), time = num(this.ent("time")), area = num(this.ent("area"));
    const end = this.ent("last_end"), running = this.running;
    const status = this.ent("status")?.state ?? "";
    const glow = WASHING.test(status) ? "wash" : this.on("drying") ? "dry" : status.startsWith("charging") ? "charge" : "";
    const facts = [area !== undefined && `${Math.round(area)} m²`, time !== undefined && `${Math.round(time)} min`].filter(Boolean).join(", ");
    const when = known(end) ? new Date(end.state).toLocaleDateString(language(this.hass), { weekday: "long", day: "numeric", month: "long" }) : "";
    return html`<header>
      ${this.config!.image
        ? html`<button class="photo ${glow}" @click=${() => moreInfo(this, this.config!.entity)} aria-label=${this.t("robot_details")}>
            <img src=${this.config!.image} alt="" /></button>`
        : nothing}
      <div class="who">
        <div class="name muted">${this.config!.name ?? this.vacuum!.attributes.friendly_name}</div>
        <div class="state">${this.headline()}</div>
        ${running && prog !== undefined
          ? html`<div class="bar"><i style="width:${prog}%"></i></div><div class="muted">${prog} %${facts ? `, ${facts}` : ""}</div>`
          : when ? html`<div class="muted">${this.t("last_clean", { date: when })}${facts ? ` (${facts})` : ""}</div>` : nothing}
        <div class="chips">
          ${bat !== undefined
            ? html`<button class="chip ${bat < 20 ? "warn" : ""}" @click=${() => moreInfo(this, this.found.roles.battery)}>
                <ha-icon icon=${batteryIcon(bat, status.startsWith("charging"))}></ha-icon>${bat} %</button>`
            : nothing}
          ${this.alerts().map((a) => html`<button class="chip ${a.level}" @click=${() => moreInfo(this, this.found.roles[a.role])}>
            <ha-icon icon=${a.icon}></ha-icon>${a.text}</button>`)}
        </div>
      </div>
    </header>`;
  }

  private alerts() {
    const out: { role: string; text: string; icon: string; level: string }[] = [];
    const add = (role: string, text: string, icon: string, level = "warn") => out.push({ role, text, icon, level });
    const err = this.ent("error"), dock = this.ent("dock_error");
    if (known(err) && err.state !== "none") add("error", label(this.hass!, err), "mdi:alert", "err");
    if (known(dock) && dock.state !== "ok") add("dock_error", label(this.hass!, dock), "mdi:home-alert", "err");
    if (this.on("water_shortage")) add("water_shortage", this.t("water_shortage"), "mdi:water-off", "err");
    if (this.on("clean_empty")) add("clean_empty", this.t("clean_empty"), "mdi:water-plus");
    if (this.on("dirty_full")) add("dirty_full", this.t("dirty_full"), "mdi:water-remove");
    for (const [role, icon] of WEAR) {
      const h = num(this.ent(role));
      if (h !== undefined && h < WEAR_LOW[role]) add(role, this.t("wear_due", { part: this.t(role) }), icon);
    }
    return out;
  }

  private renderStage() {
    const tools: [MapTool, string, string][] = [["rooms", this.t("tool_rooms"), "mdi:floor-plan"], ["zone", this.t("tool_zone"), "mdi:select-drag"], ["goto", this.t("tool_goto"), "mdi:map-marker"]];
    return html`<div class="stage ${this.big ? "big" : ""}">
      <div class="top">
        ${this.floors.length > 1
          ? html`<div class="seg" role="group" aria-label=${this.t("floor")}>${this.floors.map((f) => html`
              <button aria-pressed=${f.name === this.floor} @click=${() => this.show(f.name)}>${f.name}</button>`)}</div>`
          : nothing}
        <div class="seg" role="group" aria-label=${this.t("map_action")}>${tools.map(([t, n, i]) => html`
          <button aria-pressed=${this.tool === t} @click=${() => this.setTool(t)}><ha-icon icon=${i}></ha-icon>${n}</button>`)}</div>
      </div>
      <div class="plan" style=${this.big ? "" : `height:${this.config!.map_height ? `${this.config!.map_height}px` : "clamp(340px, 62vh, 720px)"}`}>
        <div class="gl" role="img" aria-label=${this.t("map_of", { floor: this.floor ?? "" })}></div>
        <div class="labels">
          ${this.map?.rooms.map((r) => {
            const n = this.picked.indexOf(r.id) + 1, name = this.roomName(r.id);
            return html`<button data-room=${r.id} class="label ${n ? "sel" : ""} ${this.activeRoom() === r.id ? "active" : ""}"
              ?disabled=${this.tool !== "rooms"} aria-pressed=${!!n} title=${name} @click=${() => this.toggle(r.id)}>
              ${n ? html`<b>${n}</b>` : html`<ha-icon icon=${this.config!.room_icons?.[name] ?? roomIcon(name)}></ha-icon>`}<span>${name}</span></button>`;
          })}
          ${this.zones.map((_, i) => html`<button class="del" data-zone=${i} aria-label=${this.t("delete_zone", { n: i + 1 })}
            @click=${() => { this.zones = this.zones.filter((_, k) => k !== i); this.syncZones(); }}><ha-icon icon="mdi:close"></ha-icon></button>`)}
        </div>
        ${this.noGl && this.current
          ? html`<img class="flat" alt=${this.t("map_of", { floor: this.floor ?? "" })} src=${this.hass!.states[this.current.image]?.attributes.entity_picture} />`
          : !this.map
            ? html`<div class="empty muted">${this.floors.length ? this.t("loading") : this.t("no_map")}</div>`
            : nothing}
        <div class="tools">
          <button class="tool text" aria-label=${this.view3d ? this.t("to_2d") : this.t("to_3d")} @click=${() => this.set3d(!this.view3d)}>${this.view3d ? "2D" : "3D"}</button>
          <button class="tool" aria-label=${this.big ? this.t("reduce") : this.t("expand")} @click=${() => this.expand(!this.big)}>
            <ha-icon icon=${this.big ? "mdi:fullscreen-exit" : "mdi:fullscreen"}></ha-icon></button>
          <button class="tool" aria-label=${this.t("zoom_in")} @click=${() => this.view?.zoom(0.72)}><ha-icon icon="mdi:plus"></ha-icon></button>
          <button class="tool" aria-label=${this.t("zoom_out")} @click=${() => this.view?.zoom(1.38)}><ha-icon icon="mdi:minus"></ha-icon></button>
          <button class="tool" aria-label=${this.t("recenter")} @click=${() => this.view?.recenter()}><ha-icon icon="mdi:image-filter-center-focus"></ha-icon></button>
          <button class="tool ${this.pathShown ? "on" : ""}" aria-pressed=${this.pathShown} aria-label=${this.t("show_path")}
            @click=${() => (this.pathOn = !this.pathShown)}><ha-icon icon="mdi:map-marker-path"></ha-icon></button>
        </div>
      </div>
      ${this.renderActions()}
    </div>`;
  }

  private renderActions() {
    const n = this.picked.length, { tool, busy } = this;
    const hint = tool === "zone" ? (this.zones.length ? "" : this.t("hint_zone")) : tool === "goto" ? (this.goal ? "" : this.t("hint_goto")) : "";
    const ready = tool === "rooms" || (tool === "zone" ? this.zones.length > 0 : !!this.goal);
    const text = tool === "zone" ? this.zones.length > 1 ? this.t("clean_zones", { n: this.zones.length }) : this.t("clean_zone") : tool === "goto" ? this.t("go")
      : n ? this.t(n > 1 ? "clean_rooms" : "clean_room", { n }) : this.t("clean_all");
    const wrongFloor = !this.here && (tool !== "rooms" || !n);
    const area = this.map?.rooms.filter((r) => this.picked.includes(r.id)).reduce((s, r) => s + r.area, 0) ?? 0;
    return html`<div class="actions">
      ${this.ask && !this.ask.where
        ? html`<div class="ask"><span>${this.ask.text}</span>
            <button class="btn primary" ?disabled=${busy} @click=${() => this.run("", this.ask!.run)}>${this.ask.go}</button>
            <button class="btn" @click=${() => (this.ask = undefined)}>${this.t("cancel")}</button></div>`
        : this.edit ? this.renderEditor() : html`<div class="row">
            ${this.running
              ? html`<button class="btn primary grow" ?disabled=${busy} @click=${() => this.run(this.t("say_paused"), () => this.call("vacuum", "pause"))}><ha-icon icon="mdi:pause"></ha-icon>${this.t("pause")}</button>`
              : this.paused
                ? html`<button class="btn primary grow" ?disabled=${busy} @click=${() => this.run(this.t("say_resumed"), () => this.call("vacuum", "start"))}><ha-icon icon="mdi:play"></ha-icon>${this.t("resume")}</button>`
                : html`<button class="btn primary grow" ?disabled=${busy || !ready || wrongFloor} @click=${() => this.start()}>
                    <ha-icon icon=${tool === "goto" ? "mdi:map-marker" : "mdi:play"}></ha-icon>${text}${n && area && tool === "rooms" ? html`<small>${Math.round(area)} m²</small>` : nothing}</button>`}
            ${!this.running && !this.paused && tool !== "goto" && (n || this.zones.length)
              ? html`<button class="btn" aria-label=${this.t("passes", { n: this.repeat })} @click=${() => (this.repeat = (this.repeat % 3) + 1)}>× ${this.repeat}</button>
                  <button class="btn icon" aria-label=${this.t("clear")} @click=${() => this.reset()}><ha-icon icon="mdi:close"></ha-icon></button>`
              : nothing}
            ${this.running || this.paused
              ? html`<button class="btn icon" aria-label=${this.t("stop")} @click=${() => this.run(this.t("say_stopped"), () => this.call("vacuum", "stop"))}><ha-icon icon="mdi:stop"></ha-icon></button>`
              : nothing}
            ${this.vacuum!.state !== "docked"
              ? html`<button class="btn icon" aria-label=${this.t("dock")} @click=${() => this.run(this.t("say_dock"), () => this.call("vacuum", "return_to_base"))}><ha-icon icon="mdi:home-import-outline"></ha-icon></button>`
              : nothing}
            <button class="btn icon" aria-label=${this.t("locate")} @click=${() => this.run(this.t("say_locate"), () => this.call("vacuum", "locate"))}><ha-icon icon="mdi:map-marker-question-outline"></ha-icon></button>
          </div>`}
      ${this.note
        ? html`<div class="note ${this.note.error ? "err" : ""}" role="status">${this.note.text}</div>`
        : this.edit ? nothing : wrongFloor
          ? html`<div class="note muted">${this.t("wrong_floor", { robot: this.ent("floor")?.state ?? "", floor: this.floor ?? "" })}</div>`
          : hint ? html`<div class="note muted">${hint}</div>` : nothing}
      ${(this.found.programs.length || this.found.scripts.length || this.admin) && !this.big && !this.edit
        ? html`<div class="row programs">${this.found.programs.map((id) => {
            const e = this.hass!.states[id];
            if (!e) return nothing;
            const name = String(e.attributes.friendly_name ?? id).replace(String(this.vacuum!.attributes.friendly_name), "").trim();
            return html`<button class="btn" ?disabled=${busy || this.running} @click=${() => this.press(id, name)}><ha-icon icon="mdi:playlist-play"></ha-icon>${name}</button>`;
          })}${this.found.scripts.map((id) => {
            const e = this.hass!.states[id];
            if (!e) return nothing;
            const name = String(e.attributes.friendly_name ?? id);
            return html`<span class="prog">
              <button class="btn" ?disabled=${busy || this.running} @click=${() => this.runProgram(id, name)}><ha-icon icon=${e.attributes.icon ?? "mdi:playlist-play"}></ha-icon>${name}</button>
              ${this.admin ? html`<button class="btn icon" aria-label=${this.t("program_edit", { name })} @click=${() => this.editProgram(id)}><ha-icon icon="mdi:pencil"></ha-icon></button>` : nothing}
            </span>`;
          })}${this.admin
            ? html`<button class="btn add" ?disabled=${busy} @click=${() => this.editProgram()}><ha-icon icon="mdi:plus"></ha-icon>${this.t("program_new")}</button>`
            : nothing}</div>`
        : nothing}
    </div>`;
  }

  private renderEditor() {
    const e = this.edit!, v = this.vacuum!, mode = this.ent("mode"), busy = this.busy;
    const set = (k: keyof Program) => (value: string) => (this.edit = { ...this.edit!, [k]: value });
    const keep = this.t("keep");
    const pick = (role: string, title: string, k: keyof Program) => {
      const x = this.ent(role);
      if (!known(x)) return nothing;
      return this.select(title, String(e[k]), ["", ...(x.attributes.options ?? [])], (o) => (o ? label(this.hass!, x, o) : keep), set(k));
    };
    const speeds = (v.attributes.fan_speed_list ?? []) as string[];
    const short: Record<string, string> = { "": keep, vacuum: this.t("mode_vacuum"), vac_and_mop: this.t("mode_vac_and_mop"), mop: this.t("mode_mop") };
    const rooms = this.picked.map((id) => this.roomName(id)).join(" → ");
    const ok = !!e.name.trim() && this.picked.length > 0;
    return html`<div class="editor">
      <h3>${e.id ? this.t("program_edit", { name: e.name }) : this.t("program_new")}</h3>
      <label class="field"><span>${this.t("program_name")}</span>
        <input class="name" .value=${e.name} placeholder=${this.t("program_placeholder")} @input=${(ev: Event) => set("name")((ev.target as HTMLInputElement).value)} /></label>
      <div class="field rooms"><span>${this.floors.length > 1 ? this.t("program_rooms_on", { floor: this.floor ?? "" }) : this.t("program_rooms")}</span>
        <span class=${rooms ? "" : "muted"}>${rooms || this.t("program_hint")}</span></div>
      ${known(mode)
        ? html`<div class="seg" role="group" aria-label=${this.t("mode")}>${["", ...(mode.attributes.options as string[])].map((o) => html`
            <button aria-pressed=${e.mode === o} @click=${() => set("mode")(o)}>${short[o] ?? label(this.hass!, mode, o)}</button>`)}</div>`
        : nothing}
      <div class="fields">
        ${speeds.length
          ? this.select(this.t("suction"), e.fan_speed, ["", ...speeds], (o) => (o ? this.hass!.formatEntityAttributeValue?.(v, "fan_speed", o) ?? o : keep), set("fan_speed"))
          : nothing}
        ${e.mode === "vacuum" ? nothing : html`${pick("water", this.t("water"), "water")}${pick("route", this.t("route"), "route")}`}
      </div>
      <div class="row">
        <button class="btn primary grow" ?disabled=${busy || !ok} @click=${() => this.saveProgram()}><ha-icon icon="mdi:content-save"></ha-icon>${this.t("save")}</button>
        <button class="btn" aria-label=${this.t("passes", { n: this.repeat })} @click=${() => (this.repeat = (this.repeat % 3) + 1)}>× ${this.repeat}</button>
        ${e.id ? html`<button class="btn icon" aria-label=${this.t("delete")} ?disabled=${busy} @click=${() => this.deleteProgram()}><ha-icon icon="mdi:delete"></ha-icon></button>` : nothing}
        <button class="btn icon" aria-label=${this.t("cancel")} @click=${() => { this.edit = undefined; this.reset(); }}><ha-icon icon="mdi:close"></ha-icon></button>
      </div>
    </div>`;
  }

  private renderSettings() {
    const mode = this.ent("mode"), v = this.vacuum!, speeds = (v.attributes.fan_speed_list ?? []) as string[];
    const icons: Record<string, string> = { vacuum: "mdi:fan", vac_and_mop: "mdi:robot-vacuum", mop: "mdi:water" };
    const short: Record<string, string> = { vacuum: this.t("mode_vacuum"), vac_and_mop: this.t("mode_vac_and_mop"), mop: this.t("mode_mop") };
    const pick = (role: string, title: string) => {
      const e = this.ent(role);
      if (!known(e)) return nothing;
      return this.select(title, e.state, e.attributes.options ?? [], (o) => label(this.hass!, e, o),
        (o) => this.run("", () => this.call("select", "select_option", { option: o }, e.entity_id)));
    };
    return html`<section>
      <h3>${this.t("settings")}</h3>
      ${known(mode)
        ? html`<div class="seg" role="group" aria-label=${this.t("mode")}>${(mode.attributes.options as string[]).map((o) => html`
            <button aria-pressed=${mode.state === o} @click=${() => this.run("", () => this.call("select", "select_option", { option: o }, mode.entity_id))}>
              <ha-icon icon=${icons[o] ?? "mdi:robot-vacuum"}></ha-icon>${short[o] ?? label(this.hass!, mode, o)}</button>`)}</div>`
        : nothing}
      <div class="fields">
        ${speeds.length
          ? this.select(this.t("suction"), v.attributes.fan_speed, speeds, (o) => this.hass!.formatEntityAttributeValue?.(v, "fan_speed", o) ?? o,
              (o) => this.run("", () => this.call("vacuum", "set_fan_speed", { fan_speed: o })))
          : nothing}
        ${pick("water", this.t("water"))}${pick("route", this.t("route"))}
        ${this.toggleRow("dnd", this.t("dnd"))}${this.dndHours()}
      </div>
    </section>`;
  }

  private select(title: string, value: string, options: string[], text: (o: string) => string, set: (o: string) => void): TemplateResult {
    return html`<label class="field"><span>${title}</span>
      <select @change=${(ev: Event) => set((ev.target as HTMLSelectElement).value)}>
        ${options.map((o) => html`<option value=${o} ?selected=${o === value}>${text(o)}</option>`)}</select></label>`;
  }

  private toggleRow(role: string, title: string) {
    const e = this.ent(role);
    if (!known(e)) return nothing;
    return html`<label class="field"><span>${title}</span>
      <input type="checkbox" role="switch" .checked=${e.state === "on"} @change=${() => this.run("", () => this.call("switch", "toggle", {}, e.entity_id))} /></label>`;
  }

  /** Do-not-disturb hours, set in place. */
  private dndHours() {
    const a = this.ent("dnd_start"), b = this.ent("dnd_end");
    if (!known(a) || !known(b)) return nothing;
    const input = (e: HassEntity, title: string) => html`<input type="time" aria-label=${title} .value=${e.state.slice(0, 5)}
      @change=${(ev: Event) => {
        const v = (ev.target as HTMLInputElement).value;
        if (v) void this.run("", () => this.call("time", "set_value", { time: `${v}:00` }, e.entity_id));
      }} />`;
    return html`<div class="field hours ${this.on("dnd") ? "" : "off"}"><span>${this.t("dnd_hours")}</span>
      <span class="range">${input(a, this.t("dnd_start"))}<span aria-hidden="true">–</span>${input(b, this.t("dnd_end"))}</span></div>`;
  }

  private renderStation() {
    const job = (role: string, title: string, icon: string) => {
      const e = this.ent(role);
      if (!known(e)) return nothing;
      const on = e.state === "on" || (role === "do_dry" && this.on("drying"));
      return html`<button class="btn ${on ? "on" : ""}" aria-pressed=${on} ?disabled=${this.busy || this.running}
        @click=${() => this.run("", () => this.call("switch", on ? "turn_off" : "turn_on", {}, e.entity_id))}><ha-icon icon=${icon}></ha-icon>${title}</button>`;
    };
    const tank = (role: string, title: string, bad: string, icon: string) => {
      const e = this.ent(role);
      if (!known(e)) return nothing;
      const ko = e.state === "on";
      return html`<button class="tank ${ko ? "ko" : ""}" @click=${() => moreInfo(this, e.entity_id)}>
        <ha-icon icon=${icon}></ha-icon><span>${title}</span><b>${ko ? bad : this.t("ok")}</b></button>`;
    };
    if (!["clean_empty", "dirty_full", "do_wash", "do_dry", "do_empty"].some((r) => known(this.ent(r)))) return nothing;
    return html`<section>
      <h3>${this.t("station")}</h3>
      <div class="tanks">${tank("clean_empty", this.t("tank_clean"), this.t("to_fill"), "mdi:water")}${tank("dirty_full", this.t("tank_dirty"), this.t("to_empty"), "mdi:water-opacity")}</div>
      <div class="jobs">${job("do_wash", this.t("do_wash"), "mdi:washing-machine")}${job("do_dry", this.t("do_dry"), "mdi:hair-dryer")}${job("do_empty", this.t("do_empty"), "mdi:delete-empty")}</div>
    </section>`;
  }

  private renderWear() {
    const rows = WEAR.map(([role, icon, max]) => ({ role, title: this.t(role), icon, max, h: num(this.ent(role)) })).filter((r) => r.h !== undefined);
    const area = num(this.ent("total_area")), time = num(this.ent("total_time")), count = num(this.ent("total_count"));
    if (!rows.length) return nothing;
    return html`<section>
      <h3>${this.t("maintenance")}</h3>
      <div class="wear">${rows.map((r) => {
        const pct = Math.max(0, Math.min(100, (r.h! / r.max) * 100)), low = r.h! < WEAR_LOW[r.role];
        return html`<button class="part ${low ? "low" : ""}" @click=${() => moreInfo(this, this.found.roles[r.role])}>
          <ha-icon icon=${r.icon}></ha-icon><span>${r.title}</span><b>${Math.max(0, Math.round(r.h!))} h</b>
          <span class="bar"><i style="width:${pct}%"></i></span></button>`;
      })}</div>
      ${count !== undefined
        ? html`<div class="muted totals">${this.t("totals", { count })}${area !== undefined ? `, ${Math.round(area).toLocaleString(language(this.hass))} m²` : ""}${time !== undefined ? `, ${Math.round(time)} h` : ""}</div>`
        : nothing}
    </section>`;
  }

  static styles = [baseStyles, css`
    header { display: flex; gap: 20px; align-items: center; margin-bottom: 16px; }
    .photo { position: relative; flex: none; width: clamp(130px, 30cqw, 240px); padding: 0; border: 0; background: none; cursor: pointer; }
    .photo img { display: block; width: 100%; filter: drop-shadow(0 6px 8px rgba(0, 0, 0, 0.25)); }
    .photo::after {
      content: ""; position: absolute; left: 55%; top: 68%; width: 32%; height: 24%; border-radius: 50%;
      opacity: 0; filter: blur(7px); pointer-events: none;
    }
    .photo.charge::after { background: #58d68d; animation: pulse 3.2s ease-in-out infinite; }
    .photo.wash::after { background: #4ab3ff; animation: pulse 1.3s ease-in-out infinite; }
    .photo.dry::after { background: #ff9a3c; animation: pulse 2s ease-in-out infinite; }
    @keyframes pulse { 0%, 100% { opacity: 0.12; } 50% { opacity: 0.6; } }
    .who { min-width: 0; flex: 1; }
    .name { font-size: 14px; }
    .state { font-size: clamp(22px, 4.2cqw, 30px); font-weight: 600; line-height: 1.2; margin: 2px 0 4px; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .bar { display: block; height: 6px; border-radius: 3px; background: var(--mc-soft); overflow: hidden; }
    .bar i { display: block; height: 100%; border-radius: 3px; background: var(--mc-accent); transition: width 0.6s; }
    .who .bar { margin: 8px 0 4px; max-width: 420px; }

    .body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 20px; }
    .side section { min-width: 0; }
    .side .seg button { padding: 0 6px; }
    @container (min-width: 900px) { .body { grid-template-columns: minmax(0, 1fr) 320px; } }
    .stage { display: flex; flex-direction: column; gap: 12px; box-sizing: border-box; color: inherit; }
    .stage.big {
      position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; border: 0; z-index: 10;
      padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom));
      background: var(--card-background-color, #fff); color: var(--primary-text-color); overflow: hidden;
    }
    .stage.big .plan { flex: 1; min-height: 0; }
    .top { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; }
    .top .seg { flex: 1 1 auto; }
    @container (min-width: 620px) { .top .seg { flex: 0 1 auto; } }
    .seg ha-icon { --mdc-icon-size: 18px; }
    .plan { position: relative; border-radius: var(--mc-radius); overflow: hidden; background: color-mix(in srgb, var(--primary-text-color, #212121) 4%, transparent); }
    .gl, .gl canvas { display: block; width: 100%; height: 100%; }
    .flat { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
    .labels { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
    .label {
      position: absolute; left: 0; top: 0; visibility: hidden; display: inline-flex; align-items: center; gap: 5px; pointer-events: auto;
      padding: 4px 10px 4px 7px; border: 0; border-radius: 999px; cursor: pointer; white-space: nowrap;
      background: color-mix(in srgb, var(--card-background-color, #fff) 88%, transparent); color: var(--primary-text-color);
      font-size: 14px; font-weight: 600; line-height: 20px; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
    }
    .label[disabled] { pointer-events: none; }
    .label ha-icon { --mdc-icon-size: 18px; display: inline-flex; }
    .label[data-mode="icon"] { padding: 4px; }
    .label[data-mode="icon"] span { display: none; }
    .label b { min-width: 18px; text-align: center; }
    .label.sel { background: var(--mc-accent); color: var(--text-primary-color, #fff); }
    .label.active { box-shadow: 0 0 0 2px var(--mc-accent); }
    .del {
      position: absolute; left: 0; top: 0; width: 32px; height: 32px; display: grid; place-items: center; pointer-events: auto;
      border: 0; border-radius: 50%; background: var(--mc-err); color: #fff; cursor: pointer; --mdc-icon-size: 18px;
    }
    .tools { position: absolute; right: 10px; top: 10px; display: grid; gap: 8px; }
    @container (max-width: 592px) {
      .stage:not(.big) .plan { max-height: calc(100cqw + 50px); }
      .tools { top: auto; bottom: 10px; left: 10px; display: flex; justify-content: space-between; }
    }
    .tool {
      width: 42px; height: 42px; display: grid; place-items: center; border: 0; border-radius: 12px; cursor: pointer;
      background: var(--card-background-color, #fff); color: var(--primary-text-color); box-shadow: 0 1px 5px rgba(0, 0, 0, 0.22);
    }
    .tool.text { font-weight: 700; color: var(--mc-accent); }
    .tool.on { color: var(--mc-accent); }
    .empty { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; padding: 24px; pointer-events: none; }
    .actions { display: grid; gap: 10px; }
    .row { display: flex; gap: 8px; }
    .grow { flex: 1; }
    .btn small { font-weight: 400; opacity: 0.85; }
    .programs { flex-wrap: wrap; }
    .programs > .btn { flex: 1 1 150px; }
    .prog { flex: 1 1 190px; display: flex; gap: 4px; }
    .prog .btn:first-child { flex: 1; min-width: 0; }
    .programs .add { flex: 1 1 auto; color: var(--mc-accent); white-space: nowrap; }
    .editor { display: grid; gap: 8px; padding: 12px 14px; border-radius: 12px; background: color-mix(in srgb, var(--mc-accent) 7%, transparent); }
    .editor h3 { margin: 0; }
    .editor .fields { margin: 0; }
    .editor .rooms > span:last-child { text-align: right; }
    .editor .seg button { padding: 0 6px; }
    .editor input.name { flex: 1; max-width: 60%; min-height: 36px; padding: 0 10px; border: 0; border-radius: 8px; background: var(--mc-soft); color: inherit; font: inherit; }
    .ask { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px; border-radius: 12px; background: color-mix(in srgb, var(--mc-warn) 18%, transparent); }
    .ask span { flex: 1 1 240px; }
    .maps summary { list-style: none; cursor: pointer; display: flex; align-items: center; justify-content: space-between; }
    .maps summary::-webkit-details-marker { display: none; }
    .maps summary::after { content: "▾"; opacity: 0.6; transition: transform 0.2s; }
    .maps details:not([open]) summary::after { transform: rotate(-90deg); }
    .maps summary h3 { margin: 0; }
    .maps .acts { display: flex; gap: 4px; flex: none; }
    .maps .field > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .maps .field input.name { flex: 1; min-width: 0; }
    .maps .row, .maps .ask { margin-top: 8px; }
    .note { font-size: 14px; }
    .note.err { color: var(--mc-err); }

    .side { display: grid; grid-template-columns: minmax(0, 1fr); gap: 22px; align-content: start; }
    @container (min-width: 620px) and (max-width: 899px) { .side { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    .fields { margin-top: 8px; }
    .field { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 46px; border-bottom: 1px solid var(--mc-line); }
    .field:last-child { border-bottom: 0; }
    .field select { max-width: 56%; min-height: 36px; padding: 0 8px; border: 0; border-radius: 8px; background: var(--mc-soft); cursor: pointer; }
    .field option { background: var(--card-background-color, #fff); color: var(--primary-text-color); }
    .field input[type="checkbox"] { width: 22px; height: 22px; accent-color: var(--mc-accent); cursor: pointer; }
    .hours.off { opacity: 0.6; }
    .range { display: inline-flex; align-items: center; gap: 6px; }
    .range input { min-height: 36px; padding: 0 6px; border: 0; border-radius: 8px; background: var(--mc-soft); color: inherit; font: inherit; color-scheme: light dark; }
    .tanks { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .tank { display: grid; grid-template-columns: auto 1fr; column-gap: 8px; align-items: center; text-align: left; padding: 10px 12px; border: 0; border-radius: 12px; background: var(--mc-soft); cursor: pointer; }
    .tank ha-icon { grid-row: span 2; color: var(--mc-ok); }
    .tank.ko { background: color-mix(in srgb, var(--mc-warn) 20%, transparent); }
    .tank.ko ha-icon { color: var(--mc-warn); }
    .tank span { font-size: 14px; }
    .jobs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 8px; }
    .jobs .btn { padding: 0 6px; --mdc-icon-size: 20px; }
    .wear { display: grid; gap: 12px; }
    .part { display: grid; grid-template-columns: auto 1fr auto; gap: 4px 10px; align-items: center; padding: 0; border: 0; background: none; text-align: left; cursor: pointer; }
    .part ha-icon { --mdc-icon-size: 20px; color: var(--secondary-text-color); }
    .part .bar { grid-column: 1 / -1; }
    .part .bar i { background: var(--mc-ok); }
    .part.low .bar i, .part.low ha-icon { background: none; color: var(--mc-warn); }
    .part.low .bar { background: var(--mc-warn); }
    .totals { margin-top: 12px; font-size: 14px; }
    @media (prefers-reduced-motion: reduce) { .photo::after { animation: none !important; opacity: 0.3; } }
  `];
}

const hours = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, "0")}`);
function batteryIcon(v: number, charging: boolean) {
  const step = Math.round(v / 10) * 10;
  if (charging) return step >= 100 ? "mdi:battery-charging-100" : `mdi:battery-charging-${Math.max(10, step)}`;
  return step >= 100 ? "mdi:battery" : step < 10 ? "mdi:battery-outline" : `mdi:battery-${step}`;
}

registerCard("roborock-card", "Roborock", "Roborock robot: 2D/3D map, rooms, zones, dock and maintenance.");
