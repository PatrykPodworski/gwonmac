import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "playwright";
import { deriveObservationLayout } from "../../src/main/certification/enhancement-target-proof.js";
import { enhancementProofContext } from "../../src/main/certification/wasm-evidence.js";

export type AgentProbeLayout = Readonly<{
  agentArray: number;
  agentId: number;
  agentX: number;
  agentY: number;
  agentType: number;
}>;

type AgentProbeEntry = Readonly<{
  label: string;
  allegiance: number;
  dead: boolean;
  player: boolean;
  dx: number;
  dy: number;
  distance: number;
}>;

export type AgentProbeProjection = Readonly<{
  status: "ready" | "refused";
  slots: number;
  living: number;
  counts: Readonly<Record<string, number>>;
  agents: readonly AgentProbeEntry[];
}>;

/** Runs inside the game page as source text, so it cannot use module scope. */
export function projectAgents(
  heap: Uint8Array,
  layout: AgentProbeLayout,
  player: Readonly<{ x: number; y: number }>,
): AgentProbeProjection {
  // Uncertified candidates from internal/research/minimap-agents.md.
  const status = 0x13c;
  const login = 0x184;
  const allegianceField = 0x1b5;
  const agentBytes = 0x1c4;
  const names = ["", "ally", "neutral", "enemy", "spirit-pet", "minion", "npc"];
  const refused = { status: "refused" as const, slots: 0, living: 0, counts: {}, agents: [] };
  const view = new DataView(heap.buffer, heap.byteOffset, heap.byteLength);
  const inside = (address: number, bytes: number) =>
    address > 0 && address % 4 === 0 && address + bytes <= heap.byteLength;
  if (!inside(layout.agentArray, 12)) return refused;
  const buffer = view.getUint32(layout.agentArray, true);
  const capacity = view.getUint32(layout.agentArray + 4, true);
  const slots = view.getUint32(layout.agentArray + 8, true);
  if (slots === 0 || slots > capacity || capacity > 4_096 || !inside(buffer, slots * 4)) {
    return refused;
  }
  const agents: AgentProbeEntry[] = [];
  const counts: Record<string, number> = {};
  for (let id = 1; id < slots; id += 1) {
    const agent = view.getUint32(buffer + id * 4, true);
    if (!inside(agent, agentBytes) || view.getUint32(agent + layout.agentId, true) !== id) continue;
    if (view.getUint32(agent + layout.agentType, true) !== 0xdb) continue;
    const dx = view.getFloat32(agent + layout.agentX, true) - player.x;
    const dy = view.getFloat32(agent + layout.agentY, true) - player.y;
    const distance = Math.hypot(dx, dy);
    if (!Number.isFinite(distance)) continue;
    const allegiance = view.getUint8(agent + allegianceField);
    const dead = (view.getUint32(agent + status, true) & 0x10) !== 0;
    const isPlayer = view.getUint32(agent + login, true) !== 0;
    const label = [
      names[allegiance] || `unknown-${allegiance}`,
      ...(isPlayer ? ["player"] : []),
      ...(dead ? ["dead"] : []),
    ].join(" ");
    counts[label] = (counts[label] ?? 0) + 1;
    agents.push({
      label, allegiance, dead, player: isPlayer,
      dx: Math.round(dx), dy: Math.round(dy), distance: Math.round(distance),
    });
  }
  agents.sort((left, right) => left.distance - right.distance);
  return { status: "ready", slots, living: agents.length, counts, agents };
}

export async function readAgentProbeLayout(userData: string): Promise<AgentProbeLayout> {
  const client = await readFile(path.join(userData, "game", "artifacts", "Gw.jspi.wasm"));
  const context = enhancementProofContext(client);
  const layout = context ? deriveObservationLayout(context.moduleView()) : null;
  if (!layout) throw new Error("the cached client has no certified agent layout");
  const { agentArray, agentId, agentX, agentY, agentType } = layout;
  return { agentArray, agentId, agentX, agentY, agentType };
}

export function readAgents(
  page: Page,
  layout: AgentProbeLayout,
): Promise<AgentProbeProjection | null> {
  return page.evaluate(`(() => {
    const heap = window.Module?.HEAPU8;
    const state = window.gwCompanionState;
    if (!heap || state?.status !== "ready") return null;
    return (${projectAgents.toString()})(
      heap, ${JSON.stringify(layout)}, { x: state.playerX, y: state.playerY });
  })()`);
}
