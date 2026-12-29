/**
 * Keeps the accepted nearby agents and the player's skills private to the minimap.
 * Every non-ready state is null, so a load or PvP map cannot leave old dots.
 */
import type { ToolboxObservation } from "../shared/builds/live-party.js";
import type { NearbyAgentState } from "./companion-agent-snapshot.js";
import type { CompanionPlayerEffectState } from "./companion-effect-snapshot.js";

type ReadyAgents = Extract<NearbyAgentState, { status: "ready" }>;

let current: ReadyAgents | null = null;
let effects: readonly number[] | null = null;
let skills: readonly number[] | null = null;

/** Skill numbers of the player's effects and skill bar; null while they are unknown. */
export function readMinimapPlayerSkills() {
  return { effects, skills };
}

export function updateMinimapEffects(state: CompanionPlayerEffectState): void {
  effects = state.status === "ready" ? state.effects.map(({ skillId }) => skillId) : null;
}

export function updateMinimapSkills(observation: ToolboxObservation): void {
  const player = observation.party?.rosterObserved === true ? observation.party.slots?.[0] : undefined;
  skills = player?.occupied === true && player.hero === null ? player.skills : null;
}

export function readMinimapAgents(): ReadyAgents | null {
  return current;
}

export function updateMinimapAgents(state: NearbyAgentState): void {
  current = state.status === "ready" ? state : null;
}

export function clearMinimapAgents(): void {
  current = null;
  effects = null;
  skills = null;
}
