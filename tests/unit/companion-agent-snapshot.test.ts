/** The renderer's strict decoder for the companion nearby-agent publication. */
import assert from "node:assert/strict";
import test from "node:test";
import { COMPANION_ABI } from "../../src/shared/companion-abi.ts";
import { readCompanionAgents } from "../../src/renderer/companion-agent-snapshot.ts";
import { clearMinimapAgents, readMinimapAgents, updateMinimapAgents } from "../../src/renderer/minimap-agent-state.ts";

const POINTER = 64;
type Fields = Partial<{ sequence: number; magic: number; flags: number; mapId: number; count: number; state: number; x: number; objectiveX: number }>;

function publication(fields: Fields = {}): ArrayBuffer {
  const { sequence = 4, magic = 0x4147_5747, flags = 1, mapId = 81, count = 1, state = 3, x = 12.5, objectiveX = 30 } = fields;
  const buffer = new ArrayBuffer(POINTER + COMPANION_ABI.agents.bytes);
  const view = new DataView(buffer, POINTER);
  view.setUint32(0, magic, true);
  view.setUint16(4, COMPANION_ABI.agents.abi, true);
  view.setUint16(6, COMPANION_ABI.agents.bytes, true);
  view.setUint32(8, sequence, true);
  view.setUint32(12, flags, true);
  view.setUint32(16, mapId, true);
  view.setUint32(20, count, true);
  view.setFloat32(24, 100, true);
  view.setFloat32(28, -200, true);
  view.setFloat32(32, objectiveX, true);
  view.setFloat32(36, 40, true);
  view.setUint32(40, 7, true);
  view.setUint32(44, state, true);
  view.setFloat32(48, x, true);
  view.setFloat32(52, -3, true);
  return buffer;
}

test("a complete publication decodes the player and each agent", () => {
  assert.deepEqual(readCompanionAgents(publication({ flags: 5, state: 1 | 1 << 8 | 1 << 9 }), POINTER), {
    status: "ready", sequence: 4, mapId: 81, player: { x: 100, y: -200 }, objective: null, truncated: true,
    agents: [{ id: 7, x: 12.5, y: -3, side: "ally", dead: true, player: true }],
  });
});

test("the objective is read only when the kernel marks it", () => {
  const marked = readCompanionAgents(publication({ flags: 9 }), POINTER);
  assert.deepEqual(marked.status === "ready" && marked.objective, { x: 30, y: 40 });
  assert.deepEqual(readCompanionAgents(publication({ flags: 9, objectiveX: Infinity }), POINTER), { status: "waiting", reason: "snapshot" });
});

test("a torn, foreign or invalid publication shows no agent", () => {
  const cases: readonly [string, Fields, string][] = [
    ["odd sequence", { sequence: 5 }, "snapshot"],
    ["wrong magic", { magic: 0 }, "snapshot"],
    ["unknown flag", { flags: 17 }, "snapshot"],
    ["too many agents", { count: 257 }, "snapshot"],
    ["ready without a map", { mapId: 0 }, "snapshot"],
    ["unknown side", { state: 7 }, "snapshot"],
    ["position is not a number", { x: Number.NaN }, "snapshot"],
    ["map loading", { flags: 2 }, "loading"],
    ["PvP or no player", { flags: 0 }, "unavailable"],
  ];
  for (const [name, fields, reason] of cases) {
    assert.deepEqual(readCompanionAgents(publication(fields), POINTER), { status: "waiting", reason }, name);
  }
  assert.deepEqual(readCompanionAgents(publication(), POINTER + 2), { status: "waiting", reason: "unavailable" });
});

test("the minimap forgets its agents when a publication is withdrawn", () => {
  updateMinimapAgents(readCompanionAgents(publication(), POINTER));
  assert.equal(readMinimapAgents()?.agents[0]?.id, 7);
  updateMinimapAgents(readCompanionAgents(publication({ flags: 2 }), POINTER));
  assert.equal(readMinimapAgents(), null);
  updateMinimapAgents(readCompanionAgents(publication(), POINTER));
  clearMinimapAgents();
  assert.equal(readMinimapAgents(), null);
});
