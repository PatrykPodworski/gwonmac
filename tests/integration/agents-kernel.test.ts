/** Exercises the real Rust nearby-agent reader with disposable native memory. */
import assert from "node:assert/strict";
import test from "node:test";
import { COMPANION_ABI, COMPANION_FEATURE_BITS } from "../../src/shared/companion-abi.ts";
import { readCompanionAgents } from "../../src/renderer/companion-agent-snapshot.ts";
import { ADDRESSES, createKernel, installGameGraph } from "../fixtures/enhancements.ts";

const FEATURES = COMPANION_FEATURE_BITS.playRegionObservation | COMPANION_FEATURE_BITS.agentObservation;
const RECORDS = 0x22_0000;
const RECORD_BYTES = 0x200;
const AGENT_TABLE = 0x28_0000;

type Agent = Readonly<{
  id: number; x: number; y: number; allegiance: number;
  status?: number; profession?: number; login?: number; type?: number; self?: boolean;
  model?: number; facing?: readonly [number, number]; health?: number; traits?: number;
}>;

function installAgents(view: DataView, agents: readonly Agent[], slots: number, buffer = AGENT_TABLE) {
  view.setUint32(ADDRESSES.agentArray, buffer, true);
  view.setUint32(ADDRESSES.agentArray + 4, slots, true);
  view.setUint32(ADDRESSES.agentArray + 8, slots, true);
  for (let id = 0; id < slots; id += 1) view.setUint32(buffer + id * 4, 0, true);
  for (const agent of agents) {
    const at = RECORDS + agent.id * RECORD_BYTES;
    view.setUint32(buffer + agent.id * 4, at, true);
    view.setUint32(at + 0x2c, agent.id, true);
    view.setFloat32(at + 0x74, agent.x, true);
    view.setFloat32(at + 0x78, agent.y, true);
    view.setUint32(at + 0x9c, agent.type ?? 0xdb, true);
    view.setFloat32(at + 0x50, agent.facing?.[0] ?? 1, true);
    view.setFloat32(at + 0x54, agent.facing?.[1] ?? 0, true);
    view.setFloat32(at + 0x134, agent.health ?? 1, true);
    view.setUint32(at + 0x15c, agent.traits ?? 0, true);
    view.setUint16(at + 0xf4, agent.self ? 42 : agent.model ?? 0, true);
    view.setUint16(at + 0xf6, agent.self ? 0x3000 : 0x2000, true);
    view.setUint32(at + 0x13c, agent.status ?? 0, true);
    view.setUint32(at + 0x184, agent.login ?? 0, true);
    view.setUint8(at + 0x1b5, agent.allegiance);
    view.setUint8(at + 0x10e, agent.profession ?? 0);
  }
}

const SELF: Agent = { id: 3, x: 100, y: 200, allegiance: 1, login: 42, self: true };

async function fixture(agents: readonly Agent[], slots = 16) {
  const kernel = await createKernel({ partyDetail: true });
  installGameGraph(kernel.view);
  installAgents(kernel.view, agents, slots);
  // The game's allocator returns memory that still holds old values.
  new Uint8Array(kernel.memory.buffer, ADDRESSES.agents, COMPANION_ABI.agents.bytes).fill(0xa5);
  assert.equal(kernel.init({ features: FEATURES }), 1);
  return { kernel, state: () => readCompanionAgents(kernel.memory.buffer, ADDRESSES.agents) };
}

test("nearby agents carry their side, life, player flag and position", async () => {
  const { kernel, state } = await fixture([
    SELF,
    { id: 4, x: 150, y: 260, allegiance: 3 },
    { id: 5, x: -20.5, y: 0, allegiance: 3, status: 0x10 },
    { id: 6, x: 1, y: 2, allegiance: 6 },
    { id: 7, x: 3, y: 4, allegiance: 1, login: 9 },
    { id: 8, x: 5, y: 6, allegiance: 5 },
  ]);
  kernel.tick();
  const ready = state();
  assert.equal(ready.status, "ready");
  if (ready.status !== "ready") return;
  assert.deepEqual({ mapId: ready.mapId, player: [ready.player.x, ready.player.y], truncated: ready.truncated },
    { mapId: 133, player: [100, 200], truncated: false });
  assert.deepEqual(ready.agents.map(({ id, x, y, kind, dead, player }) => [id, x, y, kind, dead, player]), [
    [4, 150, 260, "enemy", false, false],
    [5, -20.5, 0, "enemy", true, false],
    [6, 1, 2, "npc", false, false],
    [7, 3, 4, "ally", false, true],
    [8, 5, 6, "minion", false, false],
  ]);
});

test("facing, boss glow, quest marker, lost health and area spirits are copied", async () => {
  const { kernel, state } = await fixture([
    { ...SELF, facing: [0, -1], status: 0x10 },
    { id: 4, x: 1, y: 1, allegiance: 3, facing: [-0.6, 0.8], traits: 0xc00, health: 0.9 },
    { id: 5, x: 1, y: 1, allegiance: 6, traits: 0x2, health: 0.91 },
    { id: 6, x: 1, y: 1, allegiance: 3, model: 2927 },
    { id: 7, x: 1, y: 1, allegiance: 4, model: 2937 },
    { id: 8, x: 1, y: 1, allegiance: 4, model: 2926 },
    { id: 9, x: 1, y: 1, allegiance: 1, model: 2927, login: 5 },
    { id: 10, x: 1, y: 1, allegiance: 3, facing: [Number.NaN, 0] },
  ]);
  kernel.tick();
  const ready = state();
  if (ready.status !== "ready") return assert.fail(ready.reason);
  assert.deepEqual(ready.player, { x: 100, y: 200, facing: { x: 0, y: -1 }, dead: true });
  assert.deepEqual(ready.agents.map(({ id, boss, quest, hurt, spirit }) => [id, boss, quest, hurt, spirit]), [
    [4, true, false, true, null], [5, false, true, false, null], [6, false, false, false, "edge-of-extinction"],
    [7, false, false, false, "quickening-zephyr"], [8, false, false, false, "winnowing"], [9, false, false, false, null],
  ]);
  const facing = ready.agents[0]!.facing;
  assert.deepEqual([facing.x.toFixed(2), facing.y.toFixed(2)], ["-0.60", "0.80"]);
});

test("a hidden character is skipped, and a profession comes from the agent or its class", async () => {
  const { kernel, state } = await fixture([
    SELF,
    { id: 4, x: 1, y: 1, allegiance: 3, model: 1 },
    { id: 5, x: 1, y: 1, allegiance: 3, model: 2 },
    { id: 6, x: 1, y: 1, allegiance: 3, model: 2, profession: 5 },
    { id: 7, x: 1, y: 1, allegiance: 3, model: 3 },
    { id: 8, x: 1, y: 1, allegiance: 1, model: 9, login: 6, profession: 10 },
    { id: 9, x: 1, y: 1, allegiance: 0, type: 0x400, model: 1 },
  ]);
  const classes = 0x29_0000;
  const world = kernel.view.getUint32(ADDRESSES.game + 0x2c, true);
  const define = (index: number, flags: number, profession: number) => {
    kernel.view.setUint32(classes + index * 0x30 + 0x10, flags, true);
    kernel.view.setUint32(classes + index * 0x30 + 0x14, profession, true);
  };
  define(1, 0x1_0000, 1);
  define(2, 0x30, 3);
  define(3, 0, 11);
  kernel.view.setUint32(world + 0x7fc, classes, true);
  kernel.view.setUint32(world + 0x804, 3, true);
  const seen = () => {
    kernel.tick();
    const ready = state();
    return ready.status === "ready" ? ready.agents.map(({ id, profession, model }) => [id, profession, model]) : ready;
  };
  // Class 3 is outside the table, so nothing is known about it.
  assert.deepEqual(seen(), [[5, 3, 2], [6, 5, 2], [7, null, 3], [8, 10, 0], [9, null, 0]]);
  kernel.view.setUint32(world + 0x804, 4, true);
  assert.deepEqual(seen(), [[5, 3, 2], [6, 5, 2], [7, null, 3], [8, 10, 0], [9, null, 0]]);
  // Without a class table every character stays visible.
  kernel.view.setUint32(world + 0x7fc, 0, true);
  assert.deepEqual(seen(), [[4, null, 1], [5, null, 2], [6, 5, 2], [7, null, 3], [8, 10, 0], [9, null, 0]]);
});

test("items and gadgets follow the characters and never push one out", async () => {
  const items = Array.from({ length: 254 }, (_, index): Agent => ({ id: index + 10, x: index, y: 0, allegiance: 0, type: 0x400 }));
  const { kernel, state } = await fixture([
    SELF, { id: 4, x: 1, y: 2, allegiance: 0, type: 0x200 }, ...items,
    { id: 300, x: 7, y: 8, allegiance: 3 }, { id: 301, x: 9, y: 8, allegiance: 6 },
  ], 320);
  kernel.tick();
  const ready = state();
  if (ready.status !== "ready") return assert.fail(ready.reason);
  assert.deepEqual(ready.agents.slice(0, 4).map(({ id, kind }) => [id, kind]), [
    [300, "enemy"], [301, "npc"], [4, "gadget"], [10, "item"],
  ]);
  assert.deepEqual([ready.agents.length, ready.truncated], [256, true]);
});

test("an unknown side or type, a moved record and a bad position are skipped", async () => {
  const { kernel, state } = await fixture([
    SELF,
    { id: 4, x: 1, y: 1, allegiance: 3, type: 0x100 },
    { id: 5, x: 1, y: 1, allegiance: 9 },
    { id: 6, x: 1, y: 1, allegiance: 3 },
    { id: 7, x: Number.NaN, y: 1, allegiance: 3 },
    { id: 8, x: 8, y: 9, allegiance: 3 },
  ]);
  kernel.view.setUint32(RECORDS + 6 * RECORD_BYTES + 0x2c, 77, true);
  kernel.tick();
  const ready = state();
  assert.deepEqual(ready.status === "ready" && ready.agents.map((agent) => agent.id), [8]);
});

test("the active quest's marker is the objective, wherever it is in the log", async () => {
  const { kernel, state } = await fixture([SELF]);
  const log = 0x29_0000;
  const world = kernel.view.getUint32(ADDRESSES.game + 0x2c, true);
  const quest = (index: number, id: number, x: number, y: number) => {
    kernel.view.setUint32(log + index * 0x34, id, true);
    kernel.view.setFloat32(log + index * 0x34 + 0x18, x, true);
    kernel.view.setFloat32(log + index * 0x34 + 0x1c, y, true);
  };
  quest(0, 534, 1, 2);
  quest(1, 550, -23_172, 17_315);
  quest(2, 564, Infinity, Infinity);
  kernel.view.setUint32(world + 0x52c, log, true);
  kernel.view.setUint32(world + 0x534, 3, true);
  const objective = (active: number) => {
    kernel.view.setUint32(world + 0x528, active, true);
    kernel.tick();
    const ready = state();
    return ready.status === "ready" ? ready.objective : ready;
  };
  assert.deepEqual(objective(550), { x: -23_172, y: 17_315 });
  const others = () => { const ready = state(); return ready.status === "ready" ? ready.quests : ready; };
  assert.deepEqual(others(), [{ x: 1, y: 2 }]);
  assert.equal(objective(564), null);
  assert.equal(objective(999), null);
  assert.equal(objective(0), null);
  // Without an active quest every other marker stays.
  assert.deepEqual(others(), [{ x: 1, y: 2 }, { x: -23_172, y: 17_315 }]);
  for (let index = 0; index < 40; index += 1) quest(index, 700 + index, index, 5);
  kernel.view.setUint32(world + 0x534, 40, true);
  assert.deepEqual(objective(739), { x: 39, y: 5 });
  const many = others();
  assert.deepEqual("length" in many && [many.length, many.at(-1)], [32, { x: 31, y: 5 }]);
  kernel.view.setUint32(world + 0x534, 5_000, true);
  assert.equal(objective(550), null);
  assert.deepEqual(others(), []);
});

test("a map load, a PvP map and a missing player withdraw every agent", async () => {
  const { kernel, state } = await fixture([SELF, { id: 4, x: 1, y: 1, allegiance: 3 }]);
  kernel.tick();
  assert.equal(state().status, "ready");
  kernel.view.setUint32(ADDRESSES.character + 0x23c, 2, true);
  kernel.tick();
  assert.deepEqual(state(), { status: "waiting", reason: "loading" });
  kernel.view.setUint32(ADDRESSES.character + 0x23c, 0, true);
  kernel.tick();
  assert.equal(state().status, "ready");
  const flags = ADDRESSES.areaInfo + 133 * 0x7c + 0x10;
  kernel.view.setUint32(flags, 1, true);
  kernel.tick();
  assert.deepEqual(state(), { status: "waiting", reason: "unavailable" });
  kernel.view.setUint32(flags, 0, true);
  kernel.view.setUint32(AGENT_TABLE + SELF.id * 4, 0, true);
  kernel.tick();
  assert.deepEqual(state(), { status: "waiting", reason: "unavailable" });
});

test("an agent table that contradicts itself publishes nothing", async () => {
  const { kernel, state } = await fixture([SELF, { id: 4, x: 1, y: 1, allegiance: 3 }]);
  kernel.tick();
  assert.equal(state().status, "ready");
  kernel.view.setUint32(ADDRESSES.agentArray + 4, 8, true);
  kernel.tick();
  assert.deepEqual(state(), { status: "waiting", reason: "unavailable" });
});

test("a crowd beyond the limit is cut and marked", async () => {
  const crowd = Array.from({ length: 300 }, (_, index): Agent => ({ id: index + 10, x: index, y: 0, allegiance: 6 }));
  const { kernel, state } = await fixture([SELF, ...crowd], 320);
  kernel.tick();
  const ready = state();
  assert.equal(ready.status, "ready");
  if (ready.status !== "ready") return;
  assert.deepEqual([ready.agents.length, ready.truncated, ready.agents.at(-1)?.id], [256, true, 265]);
});

test("pings and drawings are copied when the game announces them", async () => {
  const { kernel, state } = await fixture([SELF]);
  const payload = 0x2a_0000;
  const points = payload + 0x100;
  const announce = (message: number, words: readonly number[]) => {
    words.forEach((word, index) => kernel.view.setInt32(payload + index * 4, word, true));
    kernel.uiEvent(message, payload, 0);
  };
  const marks = () => {
    kernel.tick();
    const ready = state();
    return ready.status === "ready" ? ready.marks : assert.fail(ready.reason);
  };
  [10, -20, 11, -21].forEach((word, index) => kernel.view.setInt32(points + index * 4, word, true));
  announce(0x1000_009e, [7, 3, 2, points]);
  announce(0x1000_009f, [1, 2, 0x00ff_8800, 0]);
  const drawing = { id: 1, player: 7, session: 3, points: [{ x: 960, y: -1_920 }, { x: 1_056, y: -2_016 }] };
  const ping = { id: 2, player: null, session: 0x00ff_8800, points: [{ x: 96, y: 192 }] };
  assert.deepEqual(marks(), [drawing, ping]);
  // Another message, no player, no points, too many points, and a list outside memory.
  announce(0x1000_009d, [7, 3, 2, points]);
  announce(0x1000_009e, [0, 3, 2, points]);
  announce(0x1000_009e, [7, 3, 0, points]);
  announce(0x1000_009e, [7, 3, 17, points]);
  announce(0x1000_009e, [7, 3, 2, 0x7fff_fff0]);
  assert.deepEqual(marks(), [drawing, ping]);
  kernel.view.setUint32(ADDRESSES.areaInfo + 133 * 0x7c + 0x10, 1, true);
  announce(0x1000_009e, [7, 3, 2, points]);
  kernel.view.setUint32(ADDRESSES.areaInfo + 133 * 0x7c + 0x10, 0, true);
  assert.deepEqual(marks(), [drawing, ping], "nothing is copied in PvP");
});
