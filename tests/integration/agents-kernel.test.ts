/** Exercises the real Rust nearby-agent reader with disposable native memory. */
import assert from "node:assert/strict";
import test from "node:test";
import { COMPANION_FEATURE_BITS } from "../../src/shared/companion-abi.ts";
import { readCompanionAgents } from "../../src/renderer/companion-agent-snapshot.ts";
import { ADDRESSES, createKernel, installGameGraph } from "../fixtures/enhancements.ts";

const FEATURES = COMPANION_FEATURE_BITS.playRegionObservation | COMPANION_FEATURE_BITS.agentObservation;
const RECORDS = 0x22_0000;
const RECORD_BYTES = 0x200;
const AGENT_TABLE = 0x28_0000;

type Agent = Readonly<{
  id: number; x: number; y: number; allegiance: number;
  status?: number; login?: number; type?: number; self?: boolean;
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
    view.setUint16(at + 0xf4, agent.self ? 42 : 0, true);
    view.setUint16(at + 0xf6, agent.self ? 0x3000 : 0x2000, true);
    view.setUint32(at + 0x13c, agent.status ?? 0, true);
    view.setUint32(at + 0x184, agent.login ?? 0, true);
    view.setUint8(at + 0x1b5, agent.allegiance);
  }
}

const SELF: Agent = { id: 3, x: 100, y: 200, allegiance: 1, login: 42, self: true };

async function fixture(agents: readonly Agent[], slots = 16) {
  const kernel = await createKernel({ partyDetail: true });
  installGameGraph(kernel.view);
  installAgents(kernel.view, agents, slots);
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
  assert.deepEqual({ mapId: ready.mapId, player: ready.player, truncated: ready.truncated },
    { mapId: 133, player: { x: 100, y: 200 }, truncated: false });
  assert.deepEqual(ready.agents, [
    { id: 4, x: 150, y: 260, side: "enemy", dead: false, player: false },
    { id: 5, x: -20.5, y: 0, side: "enemy", dead: true, player: false },
    { id: 6, x: 1, y: 2, side: "npc", dead: false, player: false },
    { id: 7, x: 3, y: 4, side: "ally", dead: false, player: true },
    { id: 8, x: 5, y: 6, side: "minion", dead: false, player: false },
  ]);
});

test("an item, an unknown side, a moved record and a bad position are skipped", async () => {
  const { kernel, state } = await fixture([
    SELF,
    { id: 4, x: 1, y: 1, allegiance: 3, type: 0x400 },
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
  assert.equal(objective(564), null);
  assert.equal(objective(999), null);
  assert.equal(objective(0), null);
  kernel.view.setUint32(world + 0x534, 5_000, true);
  assert.equal(objective(550), null);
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
