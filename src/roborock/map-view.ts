import {
  AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, DoubleSide,
  Group, HemisphereLight, InstancedMesh, LinearFilter, Material, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  MOUSE, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry, Raycaster, Scene, TOUCH, Vector2, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { type ParsedMap, type Rect } from "./map-parse";

export type MapTool = "rooms" | "zone" | "goto";
export interface Zone { x: number; y: number; w: number; h: number }
export interface Theme { dark: boolean; accent: string }
export interface ViewEvents {
  room(id: number): void;
  zone(z: Zone): void;
  point(p: { x: number; y: number }): void;
  /** Called after each frame: the card repositions its HTML labels. */
  frame(project: (x: number, y: number, z?: number) => { x: number; y: number }): void;
}

const LIGHT = ["#8fb8ea", "#f2b98a", "#93d3b4", "#eda3ac", "#b9aee8", "#f0d282", "#85cdd6", "#e2aed6", "#bcd48c", "#d9b9a0"];
const DARK = ["#4d7fbd", "#c07f49", "#4a9a77", "#b9636f", "#7a6cc0", "#b3923c", "#3f949f", "#a5669a", "#7c9a45", "#9a7357"];
const WALL_H = 9;
const FURN_H = 4;
const FLAT = 0.02;
/** The robot and its dock are slightly enlarged: at true scale they would be lost. */
const SCALE = 1.45;
/** Longest live step drawn, in 5 cm cells (3 m): the robot covers about 1.5 m between two 5 s polls. */
const MAX_STEP = 60;
/** Room kept for the buttons over the map: on the right, or at the bottom on a narrow screen. */
const PAD = 60;
export const NARROW = 560;

/** Color of each room: neighboring rooms avoid sharing one. */
export function roomPalette(map: ParsedMap, dark: boolean): Map<number, string> {
  const pal = dark ? DARK : LIGHT;
  const out = new Map<number, string>();
  const touch = (a: Rect, b: Rect) => a.x <= b.x + b.w + 4 && b.x <= a.x + a.w + 4 && a.y <= b.y + b.h + 4 && b.y <= a.y + a.h + 4;
  [...map.rooms].sort((a, b) => b.area - a.area).forEach((r, k) => {
    const used = new Set(map.rooms.filter((o) => o !== r && out.has(o.id) && touch(o.box, r.box)).map((o) => out.get(o.id)));
    out.set(r.id, pal.find((c, i) => i >= k % pal.length && !used.has(c)) ?? pal.find((c) => !used.has(c)) ?? pal[k % pal.length]);
  });
  return out;
}

/** Map view: one scene serves both 2D (top view, flattened walls) and 3D. It is only redrawn when needed. */
export class MapView {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(26, 1, 10, 4000);
  private controls: OrbitControls;
  private house = new Group();
  private volumes = new Group();
  private floors = new Map<number, MeshLambertMaterial>();
  private colors = new Map<number, string>();
  private pathMesh?: Mesh;
  /** The path texture, to draw the live positions on between two map images. */
  private pathPaint?: { ctx: CanvasRenderingContext2D; tex: CanvasTexture; x0: number; y0: number; k: number };
  /** Last live position drawn, in cells. */
  private trail?: { x: number; y: number };
  private robot = new Group();
  private dock = new Group();
  private zoneGroup = new Group();
  private target?: Mesh;
  private sun = new DirectionalLight(0xffffff, 1.9);
  private map?: ParsedMap;
  private raf = 0;
  private anim?: { t0: number; ms: number; step(k: number): void; end?(): void };
  private is3d = false;
  private tool: MapTool = "rooms";
  private selected = new Set<number>();
  private active?: number;
  private theme: Theme = { dark: false, accent: "#03a9f4" };
  private expanded = false;
  private down?: { x: number; y: number; id: number; cell: Vector3 | null; t: number };
  private touched = false;
  private heading = 0;

  constructor(private canvas: HTMLCanvasElement, private on: ViewEvents) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.add(new AmbientLight(0xffffff, 1.1), new HemisphereLight(0xffffff, 0xb8c0cc, 0.9), this.sun, this.sun.target, this.house);
    this.house.add(this.volumes, this.zoneGroup, this.dock, this.robot);
    this.buildRobot();
    this.buildDock();
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = false;
    this.controls.maxPolarAngle = 1.25;
    this.controls.zoomSpeed = 0.8;
    this.controls.addEventListener("change", () => { this.touched = true; this.draw(); });
    this.applyTool();
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointercancel", this.onCancel);
    // Without Ctrl the wheel scrolls the page: the map only captures it when enlarged.
    canvas.addEventListener("wheel", this.onWheel, { capture: true });
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.anim = undefined;
    this.controls.dispose();
    for (const [type, fn] of [["pointerdown", this.onDown], ["pointermove", this.onMove], ["pointerup", this.onUp], ["pointercancel", this.onCancel]] as const)
      this.canvas.removeEventListener(type, fn);
    this.canvas.removeEventListener("wheel", this.onWheel, { capture: true });
    this.clear(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  // --- Building the scene -------------------------------------------
  private clear(root: { traverse(cb: (o: any) => void): void }) {
    root.traverse((o: any) => {
      o.geometry?.dispose?.();
      for (const m of ([] as Material[]).concat(o.material ?? [])) { (m as any).map?.dispose?.(); m.dispose(); }
    });
  }

  private floorGeometry(rects: Rect[], y: number) {
    const pos = new Float32Array(rects.length * 18);
    rects.forEach((r, k) => pos.set([
      r.x, y, r.y, r.x, y, r.y + r.h, r.x + r.w, y, r.y + r.h,
      r.x, y, r.y, r.x + r.w, y, r.y + r.h, r.x + r.w, y, r.y,
    ], k * 18));
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }

  private boxes(rects: Rect[], h: number, color: string) {
    const geo = new BoxGeometry(1, 1, 1);
    geo.translate(0.5, 0.5, 0.5);
    const mesh = new InstancedMesh(geo, new MeshLambertMaterial({ color }), rects.length);
    const m = new Matrix4();
    rects.forEach((r, i) => mesh.setMatrixAt(i, m.makeScale(r.w, h, r.h).setPosition(r.x, 0, r.y)));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  setMap(map: ParsedMap, keepView: boolean) {
    this.map = map;
    for (const g of [this.volumes]) { this.clear(g); g.clear(); }
    for (const o of this.house.children.filter((c) => c.userData.floor)) { this.clear(o as any); this.house.remove(o); }
    this.floors.clear();
    this.pathMesh = undefined;
    this.pathPaint = undefined;
    const dark = this.theme.dark;
    this.colors = roomPalette(map, dark);
    for (const r of map.rooms) {
      const mat = new MeshLambertMaterial({ color: this.colors.get(r.id) });
      const mesh = new Mesh(this.floorGeometry(r.rects, 0), mat);
      mesh.receiveShadow = true;
      mesh.userData.floor = true;
      this.floors.set(r.id, mat);
      this.house.add(mesh);
      if (r.rugs.length) {
        const rug = new Mesh(this.floorGeometry(r.rugs, 0.12), new MeshLambertMaterial({ color: dark ? "#d8cdbb" : "#fff6e6", transparent: true, opacity: 0.45, depthWrite: false }));
        rug.userData.floor = true;
        this.house.add(rug);
      }
    }
    this.volumes.add(this.boxes(map.walls, WALL_H, dark ? "#aab4c2" : "#5f6c7d"));
    this.volumes.add(this.boxes(map.furniture, FURN_H, dark ? "#6d7889" : "#cfd6df"));
    this.buildPath(map);
    this.volumes.scale.y = this.is3d ? 1 : FLAT;

    const c = this.center(), r = Math.hypot(map.bounds.w, map.bounds.h) / 2 + 20;
    this.sun.position.set(c.x - r * 0.5, r * 1.5, c.z - r * 0.75);
    this.sun.target.position.copy(c);
    const s = this.sun.shadow;
    this.sun.castShadow = true;
    s.mapSize.set(2048, 2048);
    Object.assign(s.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: r * 4 });
    s.camera.updateProjectionMatrix();
    s.bias = -0.0006;
    s.radius = 3;
    this.renderer.shadowMap.needsUpdate = true;

    if (map.charger || map.robot) this.placeDock(map);
    this.paint();
    if (!keepView) this.recenter(false);
    this.draw();
  }

  /** Always built, even without a path yet: the live positions are drawn on it. */
  private buildPath(map: ParsedMap) {
    const { width, height, mask } = map.path;
    const b = map.bounds, k = map.cellPx;
    const x0 = Math.max(0, b.x * k), y0 = Math.max(0, b.y * k), w = Math.min(width - x0, b.w * k), h = Math.min(height - y0, b.h * k);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (mask[(y + y0) * width + x + x0]) img.data.fill(255, (y * w + x) * 4, (y * w + x) * 4 + 4);
    if (!map.path.empty) ctx.putImageData(img, 0, 0);
    const tex = new CanvasTexture(c);
    this.pathPaint = { ctx, tex, x0, y0, k };
    tex.minFilter = LinearFilter;
    tex.generateMipmaps = false;
    const g = new PlaneGeometry(b.w, b.h);
    g.rotateX(-Math.PI / 2);
    g.translate(b.x + b.w / 2, 0.25, b.y + b.h / 2);
    this.pathMesh = new Mesh(g, new MeshBasicMaterial({ map: tex, transparent: true, opacity: this.theme.dark ? 0.42 : 0.7, depthWrite: false }));
    this.pathMesh.userData.floor = true;
    this.house.add(this.pathMesh);
  }

  private buildRobot() {
    const white = new MeshLambertMaterial({ color: "#fafbfd" });
    const body = new Mesh(new CylinderGeometry(3.5, 3.5, 1.7, 48), white);
    body.position.y = 1.1;
    const rim = new Mesh(new CylinderGeometry(3.62, 3.62, 0.9, 48), new MeshLambertMaterial({ color: "#9aa3af" }));
    rim.position.y = 0.8;
    const lidar = new Mesh(new CylinderGeometry(0.95, 0.95, 0.75, 32), new MeshLambertMaterial({ color: "#d5dae1" }));
    lidar.position.set(-0.9, 2.3, 0);
    const eye = new Mesh(new BoxGeometry(0.2, 0.5, 1.6), new MeshLambertMaterial({ color: "#23272e" }));
    eye.position.set(3.55, 1, 0);
    const halo = new Mesh(new CylinderGeometry(5.6, 5.6, 0.05, 48), new MeshBasicMaterial({ color: "#03a9f4", transparent: true, opacity: 0.3, depthWrite: false }));
    halo.position.y = 0.35;
    halo.name = "halo";
    for (const m of [body, rim, lidar]) m.castShadow = true;
    this.robot.add(halo, rim, body, lidar, eye);
    this.robot.scale.setScalar(SCALE);
    this.robot.visible = false;
  }

  private buildDock() {
    const white = new MeshLambertMaterial({ color: "#f4f6f9" });
    const grey = new MeshLambertMaterial({ color: "#8e96a1" });
    const base = new Mesh(new BoxGeometry(5, 2.6, 8.4), grey);
    base.position.y = 1.3;
    const top = new Mesh(new BoxGeometry(4.7, 6, 8), white);
    top.position.y = 5.6;
    for (const m of [base, top]) m.castShadow = true;
    this.dock.add(base, top);
    this.dock.scale.setScalar(SCALE);
    this.dock.visible = false;
  }

  /** The dock stands against the wall, with the docked robot in front of it. */
  private placeDock(map: ParsedMap) {
    if (!map.charger) { this.dock.visible = false; return; }
    const c = map.charger, r = map.robot;
    const gap = r ? Math.hypot(c.x - r.x, c.y - r.y) : 99;
    let x = c.x, y = c.y, a = 0;
    if (r && gap < 9) {
      a = Math.atan2(c.y - r.y, c.x - r.x);
      const quarter = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
      a = quarter;
      x = r.x + Math.cos(a) * 6.5;
      y = r.y + Math.sin(a) * 6.5;
      this.heading = a + Math.PI;
    }
    this.dock.position.set(x, 0, y);
    this.dock.rotation.y = -a;
    this.dock.visible = true;
  }

  // --- Displayed state ---------------------------------------------------------
  setTheme(t: Theme) {
    const changed = t.dark !== this.theme.dark || t.accent !== this.theme.accent;
    this.theme = t;
    if (changed && this.map) this.setMap(this.map, true);
  }

  color(id: number) { return this.colors.get(id); }

  setSelection(ids: Iterable<number>, active?: number) {
    this.selected = new Set(ids);
    this.active = active;
    this.paint();
    this.draw();
  }

  private paint() {
    const accent = new Color(this.theme.accent);
    const base = new Color(this.theme.dark ? "#39414c" : "#e3e7ec");
    for (const [id, mat] of this.floors) {
      const c = new Color(this.colors.get(id));
      if (this.selected.has(id)) c.lerp(accent, 0.72);
      else if (this.selected.size) c.lerp(base, 0.62);
      mat.color.copy(c);
      mat.emissive.copy(accent).multiplyScalar(id === this.active ? 0.22 : 0);
    }
    const halo = this.robot.getObjectByName("halo") as Mesh | undefined;
    (halo?.material as MeshBasicMaterial | undefined)?.color.copy(accent);
  }

  /**
   * Extend the path to the robot's live position (in cells), until the next map image draws it.
   * A jump (relocation, carried robot) starts a new stroke; undefined ends the stroke.
   */
  extendPath(p: { x: number; y: number } | undefined) {
    const a = this.trail, paint = this.pathPaint;
    this.trail = p;
    if (!p || !a || !paint) return;
    const d = Math.hypot(p.x - a.x, p.y - a.y);
    if (!d || d > MAX_STEP) return;
    const { ctx, tex, x0, y0, k } = paint;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = k;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(a.x * k - x0, a.y * k - y0);
    ctx.lineTo(p.x * k - x0, p.y * k - y0);
    ctx.stroke();
    tex.needsUpdate = true;
    this.draw();
  }

  setPath(visible: boolean) {
    if (this.pathMesh) this.pathMesh.visible = visible;
    this.draw();
  }

  /** Position in cells; the robot glides to its new spot, facing the way it moves. */
  setRobot(p: { x: number; y: number } | undefined, moving: boolean) {
    const halo = this.robot.getObjectByName("halo")!;
    halo.visible = moving;
    if (!p) { this.robot.visible = false; this.draw(); return; }
    const from = this.robot.position.clone(), to = new Vector3(p.x, 0, p.y);
    const first = !this.robot.visible;
    this.robot.visible = true;
    const d = from.distanceTo(to);
    if (!first && d > 1) this.heading = Math.atan2(to.z - from.z, to.x - from.x);
    this.robot.rotation.y = -this.heading;
    if (first || d < 0.2 || d > 90 || this.anim) {
      this.robot.position.copy(to);
      this.renderer.shadowMap.needsUpdate = true;
      this.draw();
      return;
    }
    this.animate(900, (k) => { this.robot.position.lerpVectors(from, to, k); this.renderer.shadowMap.needsUpdate = true; });
  }

  setZones(zones: Zone[], target?: { x: number; y: number }) {
    this.clear(this.zoneGroup);
    this.zoneGroup.clear();
    this.target = undefined;
    for (const z of zones) this.zoneGroup.add(this.zoneMesh(z));
    if (target) {
      this.target = new Mesh(new CylinderGeometry(2.6, 2.6, 0.5, 40), new MeshBasicMaterial({ color: this.theme.accent, transparent: true, opacity: 0.85 }));
      this.target.position.set(target.x, 0.6, target.y);
      this.zoneGroup.add(this.target);
    }
    this.draw();
  }

  private zoneMesh(z: Zone) {
    const g = new Group();
    const fill = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: this.theme.accent, transparent: true, opacity: 0.35, side: DoubleSide, depthWrite: false }));
    fill.rotation.x = -Math.PI / 2;
    fill.scale.set(z.w, z.h, 1);
    fill.position.set(z.x + z.w / 2, 0.5, z.y + z.h / 2);
    g.add(fill);
    const t = 0.5;
    for (const r of [{ x: z.x, y: z.y, w: z.w, h: t }, { x: z.x, y: z.y + z.h - t, w: z.w, h: t }, { x: z.x, y: z.y, w: t, h: z.h }, { x: z.x + z.w - t, y: z.y, w: t, h: z.h }])
      g.add(new Mesh(this.floorGeometry([r], 0.6), new MeshBasicMaterial({ color: this.theme.accent })));
    return g;
  }

  // --- Camera -----------------------------------------------------------------
  private center() {
    const b = this.map?.bounds ?? { x: 0, y: 0, w: 100, h: 100 };
    return new Vector3(b.x + b.w / 2, 0, b.y + b.h / 2);
  }

  /** Distance at which the whole map fits the frame, for a given tilt. */
  private fit(polar: number, azimuth: number) {
    const c = this.center();
    const dir = new Vector3(Math.sin(polar) * Math.sin(azimuth), Math.cos(polar), Math.sin(polar) * Math.cos(azimuth));
    const cam = this.camera.clone();
    cam.clearViewOffset();
    const right = new Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), ahead = new Vector3(-Math.sin(azimuth), 0, -Math.cos(azimuth));
    const h = this.is3d ? WALL_H : 0;
    const pts = this.map!.walls.flatMap((r) => [new Vector3(r.x, h, r.y), new Vector3(r.x + r.w, h, r.y + r.h), new Vector3(r.x, 0, r.y + r.h)]);
    const q = new Vector3();
    let hi = 3000, mid = [0, 0];
    // Find the distance, then recenter the map as it is seen; three rounds are enough.
    for (let turn = 0; turn < 3; turn++) {
    let lo = 50;
    hi = 3000;
    for (let k = 0; k < 18; k++) {
      const d = (lo + hi) / 2;
      cam.position.copy(c).addScaledVector(dir, d);
      cam.up.set(0, 1, 0);
      cam.lookAt(c);
      cam.updateMatrixWorld();
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const p of pts) {
        q.copy(p).project(cam);
        x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
      }
      mid = [(x0 + x1) / 2, (y0 + y1) / 2];
      if (x1 - x0 < 1.9 && y1 - y0 < 1.86) hi = d; else lo = d;
    }
    const t = hi * Math.tan((cam.fov * Math.PI) / 360);
    c.addScaledVector(right, mid[0] * t * cam.aspect).addScaledVector(ahead, (mid[1] * t) / Math.max(0.3, Math.cos(polar)));
    }
    return { pos: c.clone().addScaledVector(dir, hi), target: c };
  }

  recenter(smooth = true) {
    if (!this.map) return;
    const { pos, target } = this.fit(this.is3d ? 0.72 : 0.0001, this.is3d ? 0.3 : 0);
    if (!smooth) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
      this.touched = false;
      this.draw();
      return;
    }
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone(), y0 = this.volumes.scale.y, y1 = this.is3d ? 1 : FLAT;
    this.controls.enabled = false;
    this.animate(650, (k) => {
      this.controls.target.lerpVectors(t0, target, k);
      // Move along an arc, interpolating the distance, so as not to fly through the map.
      const a = p0.clone().sub(t0), b = pos.clone().sub(target), v = a.clone().lerp(b, k).setLength(a.length() + (b.length() - a.length()) * k);
      this.camera.position.copy(this.controls.target).add(v);
      this.camera.lookAt(this.controls.target);
      this.volumes.scale.y = y0 + (y1 - y0) * k;
      this.renderer.shadowMap.needsUpdate = true;
    }, () => { this.applyTool(); this.controls.update(); this.touched = false; });
  }

  set3d(on: boolean, smooth = true) {
    if (on === this.is3d) return;
    this.is3d = on;
    if (!smooth || !this.map) this.volumes.scale.y = on ? 1 : FLAT;
    this.applyTool();
    this.recenter(smooth);
  }

  setTool(t: MapTool) { this.tool = t; this.applyTool(); }

  /** Enlarged, the map gets every gesture. Within the page, a vertical one-finger swipe scrolls it. */
  setExpanded(on: boolean) { this.expanded = on; this.applyTool(); }

  private applyTool() {
    const c = this.controls, draw = this.tool === "zone";
    c.enabled = true;
    c.enableRotate = this.is3d;
    c.minPolarAngle = this.is3d ? 0.2 : 0;
    c.maxPolarAngle = this.is3d ? 1.25 : 0;
    c.screenSpacePanning = !this.is3d;
    const off = -1 as any;
    c.mouseButtons = { LEFT: draw ? off : this.is3d ? MOUSE.ROTATE : MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
    c.touches = { ONE: draw ? off : this.is3d ? TOUCH.ROTATE : this.expanded ? TOUCH.PAN : off, TWO: TOUCH.DOLLY_PAN };
    this.canvas.style.touchAction = this.expanded || draw ? "none" : "pan-y";
    this.canvas.style.cursor = draw || this.tool === "goto" ? "crosshair" : "grab";
  }

  zoom(f: number) {
    const v = this.camera.position.clone().sub(this.controls.target);
    const from = v.length(), to = Math.min(2500, Math.max(60, from * f));
    this.animate(220, (k) => this.camera.position.copy(this.controls.target).add(v.clone().setLength(from + (to - from) * k)), () => { this.controls.update(); this.touched = true; });
  }

  resize(w: number, h: number) {
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    const r = w > NARROW ? PAD : 0, b = r ? 0 : PAD;
    this.camera.aspect = (w - r) / (h - b);
    this.camera.setViewOffset(w - r, h - b, 0, 0, w, h);
    if (!this.touched && !this.anim) this.recenter(false);
    this.renderer.shadowMap.needsUpdate = true;
    this.draw();
  }

  // --- On-demand drawing ------------------------------------------------------
  private animate(ms: number, step: (k: number) => void, end?: () => void) {
    this.anim?.step(1);
    this.anim?.end?.();
    this.anim = { t0: performance.now(), ms: matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : ms, step, end };
    this.draw();
  }

  draw() { if (!this.raf) this.raf = requestAnimationFrame(this.render); }

  private render = (now: number) => {
    this.raf = 0;
    if (this.anim) {
      const a = this.anim, t = Math.min(1, Math.max(0, (now - a.t0) / a.ms));
      a.step(t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
      if (t >= 1) { this.anim = undefined; a.end?.(); }
    }
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, v = new Vector3();
    this.on.frame((x, y, z = 0) => {
      v.set(x, z, y).project(this.camera);
      return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
    });
    if (this.anim) this.draw();
  };

  /** Where the moving robot is, so that no label covers it. */
  get moving() { return this.robot.visible && this.robot.getObjectByName("halo")!.visible ? { x: this.robot.position.x, y: this.robot.position.z } : undefined; }

  get labelHeight() { return this.volumes.scale.y * WALL_H * 0.6; }

  // --- Gestures ---------------------------------------------------------------------
  private cell(ev: PointerEvent): Vector3 | null {
    const r = this.canvas.getBoundingClientRect();
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, 1 - ((ev.clientY - r.top) / r.height) * 2), this.camera);
    return ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3());
  }

  private onWheel = (ev: WheelEvent) => {
    if (!this.expanded && !ev.ctrlKey && !ev.metaKey) ev.stopImmediatePropagation();
  };

  private onDown = (ev: PointerEvent) => {
    if (!ev.isPrimary) { this.down = undefined; this.preview(); return; }
    this.down = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, cell: this.cell(ev), t: performance.now() };
    if (this.tool === "zone" && ev.button === 0) this.canvas.setPointerCapture(ev.pointerId);
  };

  private rect(ev: PointerEvent): Zone | undefined {
    const a = this.down?.cell, b = this.cell(ev), m = this.map;
    if (!a || !b || !m) return;
    const lim = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const x0 = lim(Math.min(a.x, b.x), m.bounds.x, m.bounds.x + m.bounds.w), x1 = lim(Math.max(a.x, b.x), m.bounds.x, m.bounds.x + m.bounds.w);
    const y0 = lim(Math.min(a.z, b.z), m.bounds.y, m.bounds.y + m.bounds.h), y1 = lim(Math.max(a.z, b.z), m.bounds.y, m.bounds.y + m.bounds.h);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  private ghost?: Group;
  private preview(z?: Zone) {
    if (this.ghost) { this.clear(this.ghost); this.house.remove(this.ghost); this.ghost = undefined; }
    if (z) { this.ghost = this.zoneMesh(z); this.house.add(this.ghost); }
    this.draw();
  }

  private onMove = (ev: PointerEvent) => {
    if (this.tool === "zone" && this.down?.id === ev.pointerId && ev.buttons) this.preview(this.rect(ev));
  };

  private onCancel = () => { this.down = undefined; this.preview(); };

  private onUp = (ev: PointerEvent) => {
    const d = this.down;
    if (!d || d.id !== ev.pointerId || !this.map) return;
    const z = this.tool === "zone" ? this.rect(ev) : undefined;
    this.down = undefined;
    if (z) {
      this.preview();
      // Ignore tiny zones, usually a slip: 50 cm a side at least.
      if (z.w >= 10 && z.h >= 10) this.on.zone(z);
      return;
    }
    if (ev.button !== 0 || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 8 || performance.now() - d.t > 700) return;
    const p = this.cell(ev);
    if (!p) return;
    const id = this.map.grid[Math.floor(p.z) * this.map.cols + Math.floor(p.x)];
    if (p.x < 0 || p.z < 0 || p.x >= this.map.cols || p.z >= this.map.rows || !id) return;
    if (this.tool === "goto") this.on.point({ x: p.x, y: p.z });
    else if (this.tool === "rooms") this.on.room(id);
  };
}
