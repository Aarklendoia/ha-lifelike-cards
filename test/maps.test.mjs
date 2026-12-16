import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["src/roborock/maps.ts"], bundle: true, format: "esm", write: false, platform: "neutral" });
const m = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

test("map commands match the captured ones", () => {
  assert.deepEqual(m.renameMap(0, "Test"), { command: "name_multi_map", params: [{ length: 4, multi_map: 0, name: "Test" }] });
  assert.equal(m.renameMap(1, "1er étage").params[0].length, 10);
  assert.equal(m.renameMap(0, "Rez-de-chaussée").params[0].length, 16);
  assert.deepEqual(m.deleteMap(2), { command: "del_map", params: [2] });
  assert.deepEqual(m.backupMap(0), { command: "manual_bak_map", params: { map_flag: 0 } });
  assert.deepEqual(m.restoreMap(1), { command: "recover_multi_map", params: { map_flag: 1 } });
  assert.deepEqual(m.startMapping(), { command: "app_start_build_map" });
  assert.deepEqual(m.saveNewMap(), { command: "manual_segment_map", params: [{ map_flag: -1 }] });
});
