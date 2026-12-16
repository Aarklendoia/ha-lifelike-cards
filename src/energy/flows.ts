/** The energy card's arithmetic, kept apart from the page so that it can be tested. */

/** A power in watts, whatever the sensor's unit. */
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
export const flowWidth = (w: number) => 1.5 + 4.5 * Math.sqrt(Math.min(Math.abs(w), 5000) / 5000);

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
