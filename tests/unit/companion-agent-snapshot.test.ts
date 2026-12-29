/** The renderer's strict decoder for the companion nearby-agent publication. */
import assert from "node:assert/strict";
import test from "node:test";
import { COMPANION_ABI } from "../../src/shared/companion-abi.ts";
import { readCompanionAgents } from "../../src/renderer/companion-agent-snapshot.ts";
import { clearMinimapAgents, readMinimapAgents, updateMinimapAgents } from "../../src/renderer/minimap-agent-state.ts";

const POINTER = 64;
type Fields = Partial<{ sequence: number; magic: number; flags: number; mapId: number; count: number; state: number; x: number; objectiveX: number; facingX: number; quests: number; questX: number; marks: number; markX: number; markLength: number }>;

function publication(fields: Fields = {}): ArrayBuffer {
  const { sequence = 4, magic = 0x4147_5747, flags = 1, mapId = 81, count = 1, state = 3, x = 12.5, objectiveX = 30, facingX = -0.5, quests = 0, questX = 5, marks = 0, markX = 2, markLength = 2 } = fields;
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
  view.setUint32(40, 1 << 8, true);
  view.setFloat32(44, 0, true);
  view.setFloat32(48, -1, true);
  view.setUint32(52, quests, true);
  view.setFloat32(56, questX, true);
  view.setFloat32(60, 6, true);
  view.setUint32(312, 7, true);
  view.setUint32(316, state, true);
  view.setFloat32(320, x, true);
  view.setFloat32(324, -3, true);
  view.setFloat32(328, facingX, true);
  view.setFloat32(332, 0.5, true);
  view.setUint32(336, 1_234, true);
  view.setUint32(7_480, marks, true);
  for (let id = Math.max(1, marks - 15); id <= marks; id += 1) {
    const at = 7_484 + (id - 1) % 16 * 144;
    [id, id % 2 * 9, 3, markLength, markX, -1, 4, 5].forEach((word, index) => view.setInt32(at + index * 4, word, true));
  }
  return buffer;
}

test("a complete publication decodes the player and each agent", () => {
  assert.deepEqual(readCompanionAgents(publication({ flags: 5, state: 1 | 1 << 8 | 1 << 9 | 1 << 10 | 2 << 16 | 6 << 24, quests: 1 }), POINTER), {
    status: "ready", sequence: 4, mapId: 81, player: { x: 100, y: -200, facing: { x: 0, y: -1 }, dead: true }, objective: null, quests: [{ x: 5, y: 6 }], truncated: true,
    agents: [{
      id: 7, x: 12.5, y: -3, facing: { x: -0.5, y: 0.5 }, kind: "ally",
      dead: true, player: true, boss: true, quest: false, hurt: false, spirit: "quickening-zephyr", profession: 6, model: 1_234,
    }],
    marks: [],
  });
  const kindOf = (state: number) => {
    const decoded = readCompanionAgents(publication({ state }), POINTER);
    return decoded.status === "ready" && decoded.agents[0]?.kind;
  };
  assert.deepEqual([kindOf(3), kindOf(7), kindOf(8)], ["enemy", "item", "gadget"]);
});

test("marks come in order, also after the ring starts again, and a bad drawing is skipped", () => {
  const marksOf = (fields: Fields) => {
    const decoded = readCompanionAgents(publication(fields), POINTER);
    return decoded.status === "ready" ? decoded.marks : decoded.reason;
  };
  assert.deepEqual(marksOf({ marks: 2 }), [
    { id: 1, player: 9, session: 3, points: [{ x: 192, y: -96 }, { x: 384, y: 480 }] },
    { id: 2, player: null, session: 3, points: [{ x: 192, y: -96 }, { x: 384, y: 480 }] },
  ]);
  const ring = marksOf({ marks: 20 });
  assert.deepEqual(typeof ring !== "string" && ring.map(({ id }) => id), [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  assert.deepEqual(marksOf({ marks: 1, markX: 2_000_000_000 }), []);
  assert.equal(marksOf({ marks: 1, markLength: 17 }), "snapshot");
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
    ["unknown kind", { state: 9 }, "snapshot"],
    ["unknown spirit", { state: 4 | 4 << 16 }, "snapshot"],
    ["unknown profession", { state: 3 | 11 << 24 }, "snapshot"],
    ["too many quests", { quests: 33 }, "snapshot"],
    ["quest is not a place", { quests: 1, questX: Infinity }, "snapshot"],
    ["unknown state bit", { state: 3 | 1 << 13 }, "snapshot"],
    ["facing is not a number", { facingX: Number.NaN }, "snapshot"],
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
