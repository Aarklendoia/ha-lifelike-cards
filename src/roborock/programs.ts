/**
 * The card's own cleaning programs. Each one is a Home Assistant script, so that it also runs from automations,
 * voice assistants or other dashboards. The program itself is kept in the script's `lifelike` variable: the card
 * reads it back to edit the program, the steps are rebuilt from it on every save.
 */

export interface Program {
  name: string;
  /** Floor (map) name; empty when the robot has a single map. */
  floor: string;
  /** Room numbers, in cleaning order. */
  rooms: number[];
  repeat: number;
  /** Empty: the robot's current setting is kept. */
  mode: string;
  fan_speed: string;
  water: string;
  route: string;
}

/** Entities the script acts on. */
export interface ProgramTargets {
  vacuum: string;
  floor?: string;
  mode?: string;
  water?: string;
  route?: string;
}

export const emptyProgram = (): Program => ({ name: "", floor: "", rooms: [], repeat: 1, mode: "", fan_speed: "", water: "", route: "" });

/** Script id for a new program: script.lifelike_<robot>_<name>, unique among the given entity ids. */
export function programId(vacuum: string, name: string, taken: Iterable<string>) {
  const slug = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "program";
  const base = `lifelike_${vacuum.split(".")[1]}_${slug}`, used = new Set(taken);
  let id = base;
  for (let n = 2; used.has(`script.${id}`); n++) id = `${base}_${n}`;
  return id;
}

export function readProgram(config: any): Program | undefined {
  const p = config?.variables?.lifelike;
  if (!p || !Array.isArray(p.rooms)) return undefined;
  return { ...emptyProgram(), ...p, name: String(config.alias ?? p.name ?? "") };
}

export function programScript(p: Program, t: ProgramTargets, description: string) {
  const sequence: object[] = [];
  const select = (entity_id: string, option: string) => ({ action: "select.select_option", target: { entity_id }, data: { option } });
  if (t.floor && p.floor) {
    // As in the Roborock app: the robot switches maps, then waits a moment before cleaning.
    sequence.push({
      if: [{ condition: "not", conditions: [{ condition: "state", entity_id: t.floor, state: p.floor }] }],
      then: [
        select(t.floor, p.floor),
        { wait_template: `{{ is_state('${t.floor}', ${JSON.stringify(p.floor)}) }}`, timeout: "00:00:30", continue_on_timeout: false },
        { delay: "00:00:05" },
      ],
    });
  }
  if (p.mode && t.mode) sequence.push(select(t.mode, p.mode));
  if (p.fan_speed) sequence.push({ action: "vacuum.set_fan_speed", target: { entity_id: t.vacuum }, data: { fan_speed: p.fan_speed } });
  if (p.mode !== "vacuum") {
    if (p.water && t.water) sequence.push(select(t.water, p.water));
    if (p.route && t.route) sequence.push(select(t.route, p.route));
  }
  sequence.push({
    action: "vacuum.send_command",
    target: { entity_id: t.vacuum },
    data: { command: "app_segment_clean", params: [{ segments: p.rooms, repeat: p.repeat }] },
  });
  return {
    alias: p.name,
    description,
    icon: "mdi:playlist-play",
    mode: "single",
    variables: { lifelike: { floor: p.floor, rooms: p.rooms, repeat: p.repeat, mode: p.mode, fan_speed: p.fan_speed, water: p.water, route: p.route } },
    sequence,
  };
}
