/** A Remi's programmes as a week: when each face starts, and which face shows at any time. */

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];
export const FACES = ["Sleepy", "Semi-Awake", "Awake", "Smiley", "Off"] as const;
export type Face = (typeof FACES)[number];

/** The face names the integration's alarm services take. */
export const FACE_DEFINE: Record<Face, string> = {
  Off: "FACE_OFF", Awake: "FACE_DAY", Sleepy: "FACE_NIGHT", "Semi-Awake": "FACE_SEMI_AWAKE", Smiley: "FACE_SMILY",
};

export interface Programme {
  name: string;
  /** Minutes after midnight. */
  minute: number;
  days: Day[];
  face: Face;
  volume: number;
  enabled: boolean;
}

const WEEK = 7 * 1440;

export const toMinute = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
export const toHHMM = (minute: number) => `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** The days as the integration's repeat list: 0 is Sunday. */
export const toRepeat = (days: Day[]) => DAYS.map((d, i) => (days.includes(d) ? (i + 1) % 7 : -1)).filter((n) => n >= 0).sort();

/** Minutes since Monday 00:00 of the given time's week. */
export const weekMinute = (t: Date) => ((t.getDay() + 6) % 7) * 1440 + t.getHours() * 60 + t.getMinutes();

/** Every start of a face in the week, the enabled programmes only, in order. */
export function starts(list: Programme[]) {
  return list
    .filter((p) => p.enabled)
    .flatMap((p) => p.days.map((d) => ({ at: DAYS.indexOf(d) * 1440 + p.minute, p })))
    .sort((a, b) => a.at - b.at);
}

export interface Band { from: number; to: number; face: Face }

/**
 * The faces over a window of the week, [from, from + length) in week minutes: each programme's face lasts until
 * the next one starts, round the week.
 */
export function bands(list: Programme[], from: number, length: number): Band[] {
  const s = starts(list);
  if (!s.length) return [];
  const out: Band[] = [];
  // The week before and after too, so that a window across Sunday night has its faces.
  for (const shift of [-WEEK, 0, WEEK]) {
    s.forEach((x, i) => {
      const a = x.at + shift, b = (i + 1 < s.length ? s[i + 1].at : s[0].at + WEEK) + shift;
      const lo = Math.max(a, from), hi = Math.min(b, from + length);
      if (hi > lo) out.push({ from: lo - from, to: hi - from, face: x.p.face });
    });
  }
  return out.sort((a, b) => a.from - b.from);
}

/** The next start after the given time: the programme, and how many minutes from now. */
export function next(list: Programme[], now: Date) {
  const s = starts(list);
  if (!s.length) return undefined;
  const m = weekMinute(now);
  const x = s.find((y) => y.at > m) ?? s[0];
  return { p: x.p, in: (x.at - m + WEEK) % WEEK || WEEK };
}
