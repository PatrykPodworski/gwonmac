import assert from "node:assert/strict";
import { test } from "node:test";
import { projectAgents, type AgentProbeLayout } from "../../scripts/enhancements-live/agent-probe.js";

const LAYOUT: AgentProbeLayout = {
  agentArray: 64, agentId: 0x2c, agentX: 0x74, agentY: 0x78, agentType: 0x9c,
};
const BUFFER = 128;
const AGENTS = 4_096;

type FixtureAgent = Readonly<{
  id: number; x: number; y: number; allegiance: number;
  type?: number; status?: number; login?: number;
}>;

function heapWith(agents: readonly FixtureAgent[], header = { capacity: 32, size: 16 }): Uint8Array {
  const heap = new Uint8Array(65_536);
  const view = new DataView(heap.buffer);
  view.setUint32(LAYOUT.agentArray, BUFFER, true);
  view.setUint32(LAYOUT.agentArray + 4, header.capacity, true);
  view.setUint32(LAYOUT.agentArray + 8, header.size, true);
  for (const agent of agents) {
    const at = AGENTS + agent.id * 512;
    view.setUint32(BUFFER + agent.id * 4, at, true);
    view.setUint32(at + 0x2c, agent.id, true);
    view.setFloat32(at + 0x74, agent.x, true);
    view.setFloat32(at + 0x78, agent.y, true);
    view.setUint32(at + 0x9c, agent.type ?? 0xdb, true);
    view.setUint32(at + 0x13c, agent.status ?? 0, true);
    view.setUint32(at + 0x184, agent.login ?? 0, true);
    view.setUint8(at + 0x1b5, agent.allegiance);
  }
  return heap;
}

test("the agent probe names each agent and orders them by distance", () => {
  const result = projectAgents(heapWith([
    { id: 2, x: 103, y: 204, allegiance: 3, status: 0x10 },
    { id: 5, x: 100, y: 200, allegiance: 1, login: 7 },
    { id: 9, x: 100, y: 1_200, allegiance: 6 },
    { id: 11, x: 101, y: 200, allegiance: 0, type: 0x400 },
  ]), LAYOUT, { x: 100, y: 200 });
  assert.deepEqual(result, {
    status: "ready",
    slots: 16,
    living: 3,
    counts: {
      "ally player": 1,
      "enemy dead": 1,
      "npc": 1,
    },
    agents: [
      { label: "ally player", allegiance: 1, dead: false, player: true, dx: 0, dy: 0, distance: 0 },
      { label: "enemy dead", allegiance: 3, dead: true, player: false, dx: 3, dy: 4, distance: 5 },
      { label: "npc", allegiance: 6, dead: false, player: false, dx: 0, dy: 1_000, distance: 1_000 },
    ],
  });
});

test("the agent probe reports an allegiance outside the known range", () => {
  const result = projectAgents(
    heapWith([{ id: 1, x: 0, y: 0, allegiance: 9 }]), LAYOUT, { x: 0, y: 0 },
  );
  assert.deepEqual(result.counts, { "unknown-9": 1 });
});

test("the agent probe refuses a table whose size exceeds its capacity", () => {
  const agent = { id: 1, x: 0, y: 0, allegiance: 3 };
  const valid = projectAgents(heapWith([agent]), LAYOUT, { x: 0, y: 0 });
  const invalid = projectAgents(
    heapWith([agent], { capacity: 8, size: 16 }), LAYOUT, { x: 0, y: 0 },
  );
  assert.equal(valid.living, 1);
  assert.deepEqual(invalid, { status: "refused", slots: 0, living: 0, counts: {}, agents: [] });
});
