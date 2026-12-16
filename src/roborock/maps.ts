/*
 * Map management through vacuum.send_command. The Roborock integration only loads a saved map:
 * renaming, deleting, backing up and mapping again are raw commands, as the official app sends
 * them. Captured by LocalRock (github.com/DonSidro/LocalRock, shared/vacuum/MapEditCommands.kt)
 * on an S8 Pro Ultra, with the backups checked on a Qrevo Curv 2 Flow.
 */

export interface MapCommand { command: string; params?: unknown }

/** Rename a saved map: `[{"length": 4, "multi_map": 0, "name": "Test"}]`. */
export function renameMap(flag: number, name: string): MapCommand {
  // The capture ("Test") cannot tell characters from bytes. The official app is written in
  // JavaScript, whose string length counts characters for the names people give (é, ü…).
  return { command: "name_multi_map", params: [{ length: name.length, multi_map: flag, name }] };
}

/** Delete a saved map with its rooms, names, zones and walls. */
export function deleteMap(flag: number): MapCommand { return { command: "del_map", params: [flag] }; }

/** Replace the map's backup, kept on the robot, with the map as it is now. */
export function backupMap(flag: number): MapCommand { return { command: "manual_bak_map", params: { map_flag: flag } }; }

/** Put the loaded map back as it was at its last backup. */
export function restoreMap(flag: number): MapCommand { return { command: "recover_multi_map", params: { map_flag: flag } }; }

/** Send the robot out from its dock to map the floor it is on. */
export function startMapping(): MapCommand { return { command: "app_start_build_map" }; }

/** Keep the map just built as a new saved map: the robot files it under the next free number. */
export function saveNewMap(): MapCommand { return { command: "manual_segment_map", params: [{ map_flag: -1 }] }; }
