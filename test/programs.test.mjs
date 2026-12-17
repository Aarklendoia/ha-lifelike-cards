import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const out = await build({ entryPoints: ["src/roborock/programs.ts"], bundle: true, format: "esm", write: false });
const { emptyProgram, programId, programScript, readProgram } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString("base64")}`);

const targets = { vacuum: "vacuum.qrevo", floor: "select.map", mode: "select.mode", water: "select.water", route: "select.route" };
const program = { ...emptyProgram(), name: "Après les repas", floor: "Rez-de-chaussée", rooms: [3, 8], repeat: 2, mode: "vac_and_mop", fan_speed: "turbo", water: "low", route: "" };

test("script ids are slugs, unique, under the robot's prefix", () => {
  assert.equal(programId("vacuum.qrevo", "Après les repas", []), "roborock_qrevo_apres_les_repas");
  assert.equal(programId("vacuum.qrevo", "Après les repas", ["script.roborock_qrevo_apres_les_repas"]), "roborock_qrevo_apres_les_repas_2");
  assert.equal(programId("vacuum.qrevo", "!!!", []), "roborock_qrevo_program");
});

test("the script switches floors, applies the settings, then cleans the rooms in order", () => {
  const s = programScript(program, targets, "desc");
  assert.equal(s.alias, "Après les repas");
  const [floor, mode, fan, water, clean] = s.sequence;
  assert.deepEqual(floor.if, [{ condition: "not", conditions: [{ condition: "state", entity_id: "select.map", state: "Rez-de-chaussée" }] }]);
  assert.equal(floor.then[1].wait_template, `{{ is_state('select.map', "Rez-de-chaussée") }}`);
  assert.deepEqual(mode, { action: "select.select_option", target: { entity_id: "select.mode" }, data: { option: "vac_and_mop" } });
  assert.deepEqual(fan.data, { fan_speed: "turbo" });
  assert.deepEqual(water.data, { option: "low" });
  assert.deepEqual(clean.data, { command: "app_segment_clean", params: [{ segments: [3, 8], repeat: 2 }] });
  assert.equal(s.sequence.length, 5);
});

test("unchanged settings, a single map and vacuum only add no step", () => {
  const s = programScript({ ...program, floor: "", mode: "vacuum", fan_speed: "" }, targets, "");
  assert.deepEqual(s.sequence.map((x) => x.action), ["select.select_option", "vacuum.send_command"]);
  const bare = programScript({ ...program, mode: "", fan_speed: "", water: "" }, { vacuum: "vacuum.qrevo" }, "");
  assert.deepEqual(bare.sequence.map((x) => x.action), ["vacuum.send_command"]);
});

test("the program reads back from its script", () => {
  const back = readProgram(programScript(program, targets, ""));
  assert.deepEqual(back, program);
  assert.equal(readProgram({ alias: "Hand-made", sequence: [] }), undefined);
});
