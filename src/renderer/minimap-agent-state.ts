/**
 * Keeps the accepted nearby agents private to the minimap.
 * Every non-ready state is null, so a load or PvP map cannot leave old dots.
 */
import type { NearbyAgentState } from "./companion-agent-snapshot.js";

type ReadyAgents = Extract<NearbyAgentState, { status: "ready" }>;

let current: ReadyAgents | null = null;

export function readMinimapAgents(): ReadyAgents | null {
  return current;
}

export function updateMinimapAgents(state: NearbyAgentState): void {
  current = state.status === "ready" ? state : null;
}

export function clearMinimapAgents(): void {
  current = null;
}
