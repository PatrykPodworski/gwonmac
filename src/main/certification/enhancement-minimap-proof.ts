/**
 * Proves the native functions behind the two minimap commands: select a manual
 * target and show or hide the Compass window. Each reviewed set binds exact
 * bodies to their function numbers, because the bodies name their callees. A
 * changed client withdraws only these commands until it is reviewed again.
 */
import { isDeepStrictEqual } from "node:util";
import type { KnownEnhancementBuild } from "./enhancement-build-model.js";
import type { ModuleShape } from "./enhancement-evidence-types.js";
import { uniqueExactFunction } from "./wasm-evidence.js";

type MinimapActions = NonNullable<KnownEnhancementBuild["minimapActions"]>;

/** `WindowID_Compass` in GWCA `UIMgr.h`: the Compass row of the window preferences. */
export const COMPASS_WINDOW = 7;

const VOID = Object.freeze([] as const);
const ONE = Object.freeze(["i32"] as const);
const TWO = Object.freeze(["i32", "i32"] as const);

const REVIEWED: readonly MinimapActions[] = Object.freeze([
  Object.freeze({
    // Returns the agent record, or zero after the agent leaves the map. The
    // selector stops the game when it gets an agent that is gone.
    findAgent: Object.freeze({ functionIndex: 8382, params: ONE, results: ONE,
      bodySha256: "4ddebc012d3beaffbb1ae725f8281c4a17e4dc06b4c8419ef7614fc13a857b54" }),
    // Calls the selector with this manual target and the current automatic target.
    selectTarget: Object.freeze({ functionIndex: 7357, params: ONE, results: VOID,
      bodySha256: "0159f72e3fe839e3e22915776852c26d4d7dbffe9ecbce5f26e292c32c103d98" }),
    selector: Object.freeze({ functionIndex: 7329, params: TWO, results: VOID,
      bodySha256: "937ab0bdc9b03981c4e405eade497696727b2a12579bea4d1b0e50c8615409df" }),
    // Writes the visible bit of one window preference; an equal value changes nothing.
    setWindowVisible: Object.freeze({ functionIndex: 10814, params: TWO, results: VOID,
      bodySha256: "b1dd7fba9aa4032ad06b16ae3a4f65bfb16df59700c3ccc1eff5282fc67dc313" }),
  }),
]);

export function isMinimapActionProof(value: unknown): boolean {
  return REVIEWED.some((actions) => isDeepStrictEqual(value, actions));
}

export function deriveMinimapActions(module: ModuleShape): MinimapActions | null {
  const matches = REVIEWED.filter((actions) => Object.values(actions).every((fact) =>
    uniqueExactFunction(module, fact.bodySha256, fact.params, fact.results) === fact.functionIndex));
  return matches.length === 1 ? matches[0]! : null;
}
