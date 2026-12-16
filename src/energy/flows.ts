/** The energy card's arithmetic, kept apart from the page so that it can be tested. */

/** A power in watts, whatever the sensor's unit. */
/** A water or gas flow rate in litres per minute, whatever its sensor's unit. */
export function toLitresPerMinute(value: number, unit?: string): number {
  const u = (unit ?? "L/min").trim().replace("³", "3").replace(/^l\//, "L/");
  const gal = 3.785411784, ft3 = 28.316846592;
  const per: Record<string, number> = {
    "L/min": 1, "L/h": 1 / 60, "L/s": 60, "mL/s": 0.06, "m3/h": 1000 / 60, "m3/min": 1000, "m3/s": 60000,
    "gal/min": gal, "gal/h": gal / 60, "gal/d": gal / 1440, "ft3/min": ft3, "ft3/h": ft3 / 60,
  };
  return value * (per[u] ?? 1);
}

export function toWatts(value: number, unit?: string): number {
  const u = (unit ?? "W").trim();
  if (u === "kW") return value * 1000;
  if (u === "MW") return value * 1e6;
  if (u === "mW") return value / 1000;
  return value;
}

export interface Consumer { id: string; name: string; power: number }

/**
 * The `count` biggest consumers right now, and what the home uses beyond them.
 * `home` is the whole house; `apart` is power shown elsewhere (the car), left out of "others".
 */
export function topConsumers(devices: Consumer[], count: number, home: number | undefined, apart = 0) {
  const shown = [...devices].sort((a, b) => b.power - a.power).slice(0, Math.max(0, count));
  const used = shown.reduce((s, d) => s + Math.max(0, d.power), 0);
  const other = home === undefined ? undefined : Math.max(0, home - used - Math.max(0, apart));
  return { shown, other };
}

/** Where a time falls between `start` and `end`, from 0 to 1. */
export const along = (t: number, start: number, end: number) => (end > start ? Math.min(1, Math.max(0, (t - start) / (end - start))) : 0);

/**
 * The stretches of time when a sensor was active, from its history: each point holds from its time to the next one,
 * the last one until `end`. Stretches shorter than `min` ms are dropped.
 */
export function spans(points: { t: number; v?: number }[], end: number, active: (v: number) => boolean, min = 0): [number, number][] {
  const out: [number, number][] = [];
  let from: number | undefined;
  points.forEach((p, i) => {
    const on = p.v !== undefined && active(p.v);
    if (on && from === undefined) from = p.t;
    if (!on && from !== undefined) { out.push([from, p.t]); from = undefined; }
    if (i === points.length - 1 && from !== undefined) out.push([from, end]);
  });
  return out.filter(([a, b]) => b - a >= min);
}

/** The forecast's energy (Wh) between two times, from Home Assistant's hourly forecast. */
export function forecastBetween(whHours: Record<string, number>, start: number, end: number) {
  return Object.entries(whHours).reduce((s, [t, wh]) => {
    const at = Date.parse(t);
    return at >= start && at < end ? s + wh : s;
  }, 0);
}

/** A flow line's width, from its power: thin for a trickle, thick past a few kilowatts. */
/**
 * How the dots move along a flow of `w` watts over a path `length` long: more power, faster and bigger dots.
 * The time is rounded to a quarter second so that small changes in power do not restart the animation.
 */
export function dotMotion(w: number, length: number, scale: number) {
  // Speed follows the flow's share of the scene's biggest flow, so a heat pump's dots outrun a TV's.
  const p = Math.min(1, Math.abs(w) / Math.max(scale, 1));
  const speed = 25 + 115 * Math.sqrt(p);
  return {
    dur: Math.max(0.25, Math.round((length / speed) * 4) / 4),
    r: Math.round((2.5 + 2 * Math.sqrt(p)) * 2) / 2,
    count: Math.max(1, Math.round(length / 90)),
  };
}

/** A unit with its currency code shown as the currency's symbol, as the language writes it: "EUR/kWh" becomes "€/kWh". */
export function currencySymbols(text: string, lang?: string): string {
  return text.replace(/\b[A-Z]{3}\b/g, (code) => {
    try {
      const part = new Intl.NumberFormat(lang, { style: "currency", currency: code }).formatToParts(0).find((p) => p.type === "currency");
      return part?.value ?? code;
    } catch {
      return code;
    }
  });
}

export interface Split {
  solarToHome: number; solarToBattery: number; solarToGrid: number;
  gridToHome: number; gridToBattery: number;
  batteryToHome: number; batteryToGrid: number;
}

/**
 * Where each source's power goes, from the three meters: solar (produced), grid (positive when importing)
 * and battery (positive when discharging). Solar feeds the house first, then the battery, then the grid;
 * what the battery takes beyond the sun comes from the grid, and export beyond the sun comes from the battery.
 */
export function split(solar = 0, grid = 0, battery = 0): Split {
  const sun = Math.max(0, solar);
  const imp = Math.max(0, grid), exp = Math.max(0, -grid);
  const dis = Math.max(0, battery), ch = Math.max(0, -battery);
  const solarToGrid = Math.min(sun, exp);
  const solarToBattery = Math.min(sun - solarToGrid, ch);
  const gridToBattery = Math.min(imp, ch - solarToBattery);
  const batteryToGrid = Math.min(dis, exp - solarToGrid);
  return {
    solarToHome: Math.max(0, sun - solarToGrid - solarToBattery),
    solarToBattery, solarToGrid,
    gridToHome: Math.max(0, imp - gridToBattery), gridToBattery,
    batteryToHome: Math.max(0, dis - batteryToGrid), batteryToGrid,
  };
}
