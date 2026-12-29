/**
 * Proves the fields the minimap reader copies: side, login number, state bits,
 * facing, health and class of a living agent, the quest log, and the messages
 * that carry pings and drawings.
 *
 * Thirteen official functions use these fields with known meaning. Each role below
 * names its own. The field offsets stay inside each reviewed fingerprint, so
 * only calls and static addresses can move. A changed function withdraws the minimap agents only.
 */
import { EvidenceError } from "./wasm-evidence-error.js";
import type { ModuleShape } from "./enhancement-evidence-types.js";
import type { KnownEnhancementBuild } from "./enhancement-build-model.js";
import type { AddressClass } from "./semantic-proof.js";
import { functionBody, functionBodySha256, semanticRole, soleValue, staticCStringHash,
  uniqueRoleFunction, unsignedOperand, valuesForRole } from "./wasm-evidence.js";

type Proof = NonNullable<KnownEnhancementBuild["agentObservation"]>;
type Accessors = Proof["accessors"];

const OPERAND_BYTES = 5;
const spans = (addressClass: AddressClass, starts: readonly number[], role: string) =>
  starts.map((start) => ({ start, end: start + OPERAND_BYTES, role, addressClass }));
const inOrder = (...groups: readonly ReturnType<typeof spans>[]) =>
  Object.freeze(groups.flat().sort((left, right) => left.start - right.start));

const SIDE_ROLE = semanticRole(26,
  "f693b1670a14a5b63cc8efc4579ed8b668b0cb565b035c1aa661946fcba891ae",
  inOrder(spans("function-index", [6], "agent.resolve")), ["i32"], ["i32"]);

const NAME_COLOR_ROLE = semanticRole(395,
  "faa24926b7eb548a2c776b99ae8f09f39af87c76a8210b3579018789ad922347",
  inOrder(spans("function-index", [96, 139, 179, 190, 236, 252, 347], "name-color.call")),
  ["i32", "i32", "i32"], []);

const DEAD_STATUS_ROLE = semanticRole(936,
  "0561e40348eab183390b7dd82bed37950e3e2bb9c2ef01cb3032179645f7c784",
  inOrder(
    spans("immutable-data", [46], "dead-status.assertion"),
    spans("immutable-data", [52, 393, 399, 533, 661], "dead-status.text"),
    spans("mutable-static", [239, 250, 356, 367, 420], "dead-status.list"),
    spans("function-index", [
      62, 152, 165, 195, 215, 225, 295, 310, 408, 464, 482, 527, 541, 565, 580, 601, 619,
      626, 674, 702, 710, 722, 738, 754, 780, 822, 848, 879, 899, 910, 919,
    ], "dead-status.call"),
  ), ["i32", "i32"], []);

/** `(status & CHAR_STATUS_DEAD) != m_dataVisible.TestStatus(CHAR_STATUS_DEAD)` */
const DEAD_ASSERTION_SHA256 = "69f0a4c880b59704f7b6c0314530f58f40320fe7adebd2f8c3adbc975203257a";

/**
 * Stores the active quest, finds it in the quest log by a 0x34-byte stride and
 * announces its marker unless both coordinates are infinite.
 */
const SET_ACTIVE_QUEST_ROLE = semanticRole(307,
  "0bbfbbf18647a4febb8d833d94a310f3988aa1418b12a464c273208e87edd203",
  inOrder(
    spans("function-index", [23, 255, 266], "active-quest.call"),
    spans("immutable-data", [285, 291], "active-quest.text"),
    spans("function-index", [300], "active-quest.assert"),
  ), ["i32"], []);

/** Selects a run animation from the angle between the velocity and the facing. */
const RUN_DIRECTION_ROLE = semanticRole(511,
  "537a1f84c949355b140f6a971169346b84f13bac578c6ea5a32895b4d507c6d1",
  inOrder(
    spans("immutable-data", [254, 287, 308, 367, 373], "run-direction.animations"),
    spans("function-index", [458, 474, 493], "run-direction.call"),
  ), ["i32"], ["i32"]);

/** Copies health for display: zero for a dead agent, else clamped from 0 to 1. */
const DISPLAYED_HEALTH_ROLE = semanticRole(218,
  "778f4cd79c19d0a4da9e59e8f71dcaeca4669e90599668a626a27f8cd32506b7",
  inOrder(
    spans("immutable-data", [12, 18], "displayed-health.text"),
    spans("function-index", [27, 38, 212], "displayed-health.call"),
  ), ["i32", "i32"], []);

/** Sets the boss bits, then gives the model a colored glow. */
const BOSS_GLOW_ROLE = semanticRole(149,
  "dc8fe5fbc0d15c48d3a2016ffb3138b19989a0eb9bb35ccb15386bb61a6b345e",
  inOrder(spans("function-index", [41, 120, 132], "boss-glow.call")), ["i32", "i32"], []);

/** Puts the quest icon above an agent, then sets its quest bit. */
const QUEST_MARKER_ROLE = semanticRole(254,
  "9809de2f0bb6349ce55809189bb5818d1ced715e84f7f95b51f95f7e3902d307",
  inOrder(spans("function-index", [27, 37, 77, 183, 214, 237], "quest-marker.call")), ["i32", "i32"], []);

/** The game's own target filter. It refuses a character whose class has bit 0x10000. */
const TARGET_FILTER_ROLE = semanticRole(710,
  "60ed47d6d5cdb7dc70b9a98437a5b1a39d8881be77bb0c63134eb7504bce3127",
  inOrder(spans("function-index", [16], "target-filter.class")), ["i32", "i32", "i32"], ["i32"]);

/** Finds the 0x30-byte class record of a character number with tag 0x20000000. */
const CLASS_RECORD_ROLE = semanticRole(191,
  "d03610309b9ad841b0c0a9523ec0eb11372dfb1d99329b1c2cf014b046780c1f",
  inOrder(
    spans("function-index", [6, 86, 144, 184], "class-record.call"),
    spans("immutable-data", [71, 77, 129, 135, 169, 175], "class-record.text"),
  ), ["i32"], ["i32"]);

/** Reads a profession from the agent, else from its class record at 0x14. */
const PROFESSION_ROLE = semanticRole(57,
  "edd387c1cc595ece24b1d17f4d903896074849d914d824ce08ebfd81f4f84384",
  inOrder(spans("function-index", [28], "profession.class")), ["i32", "i32"], ["i32"]);

/** Sends UI message 0x1000009e with a player, a session, a count and a point list. */
const COMPASS_DRAW_ROLE = semanticRole(76,
  "7ff2846c27fa916d1a8c615a79b09766d541be4770bc6ea7dcc7e57bd3bd5a24",
  inOrder(spans("function-index", [59], "compass-mark.send")), ["i32", "i32", "i32", "i32"], []);

/** Sends UI message 0x1000009f with one point, a color and a sound switch. */
const COMPASS_PING_ROLE = semanticRole(79,
  "7c875b8c3cdfdaf50b65bcd62cde0a7abd68c79c61497936463f29d8534103ac",
  inOrder(spans("function-index", [62], "compass-mark.send")), ["i32", "i32", "i32"], []);

const ROLES = Object.freeze({ side: SIDE_ROLE, nameColor: NAME_COLOR_ROLE, deadStatus: DEAD_STATUS_ROLE,
  setActiveQuest: SET_ACTIVE_QUEST_ROLE, runDirection: RUN_DIRECTION_ROLE,
  displayedHealth: DISPLAYED_HEALTH_ROLE, bossGlow: BOSS_GLOW_ROLE, questMarker: QUEST_MARKER_ROLE,
  targetFilter: TARGET_FILTER_ROLE, classRecord: CLASS_RECORD_ROLE, profession: PROFESSION_ROLE,
  compassDraw: COMPASS_DRAW_ROLE, compassPing: COMPASS_PING_ROLE });
/** The offsets inside the fingerprints. The kernel owns the state bits and the quest record. */
const LAYOUT: Proof["layout"] = Object.freeze({
  agentStatus: 0x13c, agentLoginNumber: 0x184, agentAllegiance: 0x1b5,
  worldActiveQuest: 0x528, worldQuestLog: 0x52c,
  agentFacing: 0x50, agentHealth: 0x134, agentTraits: 0x15c,
  agentProfession: 0x10e, worldNpcs: 0x7fc,
});

function agree(offsets: readonly number[], expected: number): number {
  if (offsets.some((offset) => offset !== expected)) throw new EvidenceError("module-shape-unsupported");
  return expected;
}

export function deriveAgentObservation(module: ModuleShape): Proof | null {
  const accessors: Partial<Record<keyof Accessors, Accessors[keyof Accessors]>> = {};
  for (const [name, role] of Object.entries(ROLES) as [keyof Accessors, typeof SIDE_ROLE][]) {
    const functionIndex = uniqueRoleFunction(module, role);
    if (functionIndex === null) return null;
    accessors[name] = Object.freeze({
      functionIndex, params: role.params, results: role.results,
      bodySha256: functionBodySha256(module, functionIndex),
    });
  }
  const located = Object.freeze(accessors as Accessors);
  const side = functionBody(module, located.side.functionIndex);
  const color = functionBody(module, located.nameColor.functionIndex);
  const dead = functionBody(module, located.deadStatus.functionIndex);
  const quest = functionBody(module, located.setActiveQuest.functionIndex);
  const run = functionBody(module, located.runDirection.functionIndex);
  const health = functionBody(module, located.displayedHealth.functionIndex);
  const boss = functionBody(module, located.bossGlow.functionIndex);
  const marker = functionBody(module, located.questMarker.functionIndex);
  const filter = functionBody(module, located.targetFilter.functionIndex);
  const classes = functionBody(module, located.classRecord.functionIndex);
  const profession = functionBody(module, located.profession.functionIndex);
  if (soleValue(valuesForRole(filter, TARGET_FILTER_ROLE), "target-filter.class") !== located.classRecord.functionIndex
    || soleValue(valuesForRole(profession, PROFESSION_ROLE), "profession.class") !== located.classRecord.functionIndex) return null;
  const sender = (name: "compassDraw" | "compassPing") => soleValue(
    valuesForRole(functionBody(module, located[name].functionIndex), ROLES[name]), "compass-mark.send");
  if (sender("compassDraw") !== sender("compassPing")) return null;
  const assertion = soleValue(valuesForRole(dead, DEAD_STATUS_ROLE), "dead-status.assertion");
  if (staticCStringHash(module, assertion) !== DEAD_ASSERTION_SHA256) return null;
  return Object.freeze({
    layout: Object.freeze({
      agentStatus: agree([
        ...[35, 71, 88].map((at) => unsignedOperand(dead, at)), unsignedOperand(health, 65),
      ], LAYOUT.agentStatus),
      agentLoginNumber: agree([90, 136].map((at) => unsignedOperand(color, at)), LAYOUT.agentLoginNumber),
      agentAllegiance: agree([
        unsignedOperand(side, 23), unsignedOperand(color, 58), unsignedOperand(color, 361),
        unsignedOperand(dead, 137),
      ], LAYOUT.agentAllegiance),
      worldActiveQuest: agree([unsignedOperand(quest, 34)], LAYOUT.worldActiveQuest),
      worldQuestLog: agree([
        unsignedOperand(quest, 40), unsignedOperand(quest, 48) - 8,
      ], LAYOUT.worldQuestLog),
      agentFacing: agree([unsignedOperand(run, 78), unsignedOperand(run, 103) - 4], LAYOUT.agentFacing),
      agentHealth: agree([unsignedOperand(health, 122)], LAYOUT.agentHealth),
      agentTraits: agree([
        unsignedOperand(boss, 26), unsignedOperand(boss, 34), unsignedOperand(marker, 225), unsignedOperand(marker, 232),
      ], LAYOUT.agentTraits),
      agentProfession: agree([unsignedOperand(profession, 14)], LAYOUT.agentProfession),
      worldNpcs: agree([unsignedOperand(classes, 96), unsignedOperand(classes, 65) - 8], LAYOUT.worldNpcs),
    }),
    accessors: located,
  });
}

const sameList = (left: unknown, right: readonly string[]) =>
  Array.isArray(left) && left.length === right.length && left.every((value, index) => value === right[index]);
const hasExactKeys = (value: object, keys: readonly string[]) =>
  Object.keys(value).sort().join() === [...keys].sort().join();

/** Function indices and call operands can move; the layout and signatures cannot. */
export function isAgentObservationProof(value: unknown): value is Proof {
  if (!value || typeof value !== "object" || !hasExactKeys(value, ["layout", "accessors"])) return false;
  const { layout, accessors } = value as Proof;
  if (!layout || !accessors || !hasExactKeys(layout, Object.keys(LAYOUT))
    || !hasExactKeys(accessors, Object.keys(ROLES))
    || (Object.keys(LAYOUT) as (keyof typeof LAYOUT)[]).some((field) => layout[field] !== LAYOUT[field])) return false;
  return (Object.keys(ROLES) as (keyof Accessors)[]).every((name) => {
    const accessor = accessors[name];
    return accessor !== null && typeof accessor === "object"
      && hasExactKeys(accessor, ["functionIndex", "params", "results", "bodySha256"])
      && Number.isSafeInteger(accessor.functionIndex) && accessor.functionIndex >= 0
      && sameList(accessor.params, ROLES[name].params) && sameList(accessor.results, ROLES[name].results)
      && typeof accessor.bodySha256 === "string" && /^[0-9a-f]{64}$/u.test(accessor.bodySha256);
  });
}
