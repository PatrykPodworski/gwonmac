/**
 * Proves the fields the minimap reader copies: side, login number and dead bit
 * of a living agent, and the active quest.
 *
 * Four official functions use these fields with known meaning. One returns
 * the side. One selects a name color from the side and the login number. One
 * applies a new status and asserts on the name of its dead bit. One selects the
 * active quest. The field
 * offsets stay inside each reviewed fingerprint, so only calls and static
 * addresses can move. A changed function withdraws the minimap agents only.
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

const ROLES = Object.freeze({ side: SIDE_ROLE, nameColor: NAME_COLOR_ROLE, deadStatus: DEAD_STATUS_ROLE,
  setActiveQuest: SET_ACTIVE_QUEST_ROLE });
/** The offsets inside the fingerprints. The kernel owns bit `0x10` and the quest record. */
const LAYOUT: Proof["layout"] = Object.freeze({
  agentStatus: 0x13c, agentLoginNumber: 0x184, agentAllegiance: 0x1b5,
  worldActiveQuest: 0x528, worldQuestLog: 0x52c,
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
  const assertion = soleValue(valuesForRole(dead, DEAD_STATUS_ROLE), "dead-status.assertion");
  if (staticCStringHash(module, assertion) !== DEAD_ASSERTION_SHA256) return null;
  return Object.freeze({
    layout: Object.freeze({
      agentStatus: agree([35, 71, 88].map((at) => unsignedOperand(dead, at)), LAYOUT.agentStatus),
      agentLoginNumber: agree([90, 136].map((at) => unsignedOperand(color, at)), LAYOUT.agentLoginNumber),
      agentAllegiance: agree([
        unsignedOperand(side, 23), unsignedOperand(color, 58), unsignedOperand(color, 361),
        unsignedOperand(dead, 137),
      ], LAYOUT.agentAllegiance),
      worldActiveQuest: agree([unsignedOperand(quest, 34)], LAYOUT.worldActiveQuest),
      worldQuestLog: agree([
        unsignedOperand(quest, 40), unsignedOperand(quest, 48) - 8,
      ], LAYOUT.worldQuestLog),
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
    || layout.agentStatus !== LAYOUT.agentStatus
    || layout.agentLoginNumber !== LAYOUT.agentLoginNumber
    || layout.agentAllegiance !== LAYOUT.agentAllegiance
    || layout.worldActiveQuest !== LAYOUT.worldActiveQuest
    || layout.worldQuestLog !== LAYOUT.worldQuestLog) return false;
  return (Object.keys(ROLES) as (keyof Accessors)[]).every((name) => {
    const accessor = accessors[name];
    return accessor !== null && typeof accessor === "object"
      && hasExactKeys(accessor, ["functionIndex", "params", "results", "bodySha256"])
      && Number.isSafeInteger(accessor.functionIndex) && accessor.functionIndex >= 0
      && sameList(accessor.params, ROLES[name].params) && sameList(accessor.results, ROLES[name].results)
      && typeof accessor.bodySha256 === "string" && /^[0-9a-f]{64}$/u.test(accessor.bodySha256);
  });
}
