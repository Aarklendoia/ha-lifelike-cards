import type { HomeAssistant } from "../core/ha";

/** Translation key of the Roborock integration → role in the card. It depends on neither language nor renames. */
const KEYS: Record<string, string> = {
  "select:selected_map": "floor",
  "select:cleaning_mode": "mode",
  "select:mop_intensity": "water",
  "select:mop_mode": "route",
  "select:dust_collection_mode": "dust_mode",
  "sensor:status": "status",
  "sensor:current_room": "room",
  "sensor:clean_percent": "progress",
  "sensor:cleaning_time": "time",
  "sensor:cleaning_area": "area",
  "sensor:last_clean_end": "last_end",
  "sensor:vacuum_error": "error",
  "sensor:dock_error": "dock_error",
  "sensor:main_brush_time_left": "main_brush",
  "sensor:side_brush_time_left": "side_brush",
  "sensor:filter_time_left": "filter",
  "sensor:sensor_time_left": "sensors",
  "sensor:strainer_time_left": "strainer",
  "sensor:mop_drying_remaining_time": "drying_left",
  "sensor:total_cleaning_area": "total_area",
  "sensor:total_cleaning_time": "total_time",
  "sensor:total_cleaning_count": "total_count",
  "binary_sensor:in_cleaning": "cleaning",
  "binary_sensor:water_shortage": "water_shortage",
  "binary_sensor:clean_box_empty": "clean_empty",
  "binary_sensor:dirty_box_full": "dirty_full",
  "binary_sensor:mop_drying_status": "drying",
  "switch:dnd_switch": "dnd",
  "time:dnd_start_time": "dnd_start",
  "time:dnd_end_time": "dnd_end",
  "switch:child_lock": "child_lock",
  "switch:dust_emptying": "do_empty",
  "switch:mop_washing": "do_wash",
  "switch:mop_drying": "do_dry",
};

export interface Found {
  roles: Record<string, string>;
  /** Routines created in the Roborock app. */
  programs: string[];
  /** The card's own programs: scripts named script.lifelike_<robot>_…, see programs.ts. */
  scripts: string[];
  /** Map images, one per floor, with their calibration (Roborock Custom Map integration). */
  maps: string[];
}

export function findEntities(hass: HomeAssistant, vacuum: string, overrides: Record<string, string> = {}): Found {
  const roles: Record<string, string> = {}, programs: string[] = [], maps: string[] = [], scripts: string[] = [];
  const own = `script.lifelike_${vacuum.split(".")[1]}_`;
  const device = hass.devices?.[hass.entities?.[vacuum]?.device_id ?? ""];
  const name = device?.name ?? "\0";
  // The dock is a separate device named "<robot> Dock"; the map comes from another integration, under the robot's name.
  const near = new Set(Object.values(hass.devices ?? {}).filter((d) => d.id === device?.id || d.name === name || d.name === `${name} Dock`).map((d) => d.id));
  for (const e of Object.values(hass.entities ?? {})) {
    if (e.platform === "script" && e.entity_id.startsWith(own) && hass.states[e.entity_id]) scripts.push(e.entity_id);
    if (!e.device_id || !near.has(e.device_id) || !hass.states[e.entity_id]) continue;
    const domain = e.entity_id.split(".")[0];
    if (domain === "image" && hass.states[e.entity_id].attributes.calibration_points) maps.push(e.entity_id);
    if (e.platform !== "roborock") continue;
    const role = KEYS[`${domain}:${e.translation_key}`];
    if (role) roles[role] = e.entity_id;
    else if (domain === "button" && !e.translation_key) programs.push(e.entity_id);
    else if (domain === "sensor" && hass.states[e.entity_id].attributes.device_class === "battery") roles.battery = e.entity_id;
  }
  return { roles: { ...roles, ...overrides }, programs, maps, scripts: scripts.sort() };
}

const ICONS: [RegExp, string][] = [
  [/toilette|wc/i, "mdi:toilet"],
  [/salle de bain|salle d.eau|douche|bath/i, "mdi:shower"],
  [/salle à manger|dining/i, "mdi:silverware-fork-knife"],
  [/cuisine|kitchen/i, "mdi:stove"],
  [/salon|séjour|living/i, "mdi:sofa"],
  [/chambre|bedroom/i, "mdi:bed"],
  [/dressing|closet/i, "mdi:hanger"],
  [/cellier|buanderie|laundry/i, "mdi:washing-machine"],
  [/entrée|hall/i, "mdi:door-open"],
  [/palier|escalier|stairs/i, "mdi:stairs"],
  [/couloir|dégagement|corridor/i, "mdi:arrow-left-right"],
  [/bureau|office/i, "mdi:desk"],
];
export const roomIcon = (name: string) => ICONS.find(([re]) => re.test(name))?.[1] ?? "mdi:floor-plan";
