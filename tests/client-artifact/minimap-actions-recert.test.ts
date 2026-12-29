/** Proves the native minimap commands on the real client and their refusal on a changed function. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { deriveMinimapActions } from "../../src/main/certification/enhancement-minimap-proof.js";
import { isLocalClientVerification, verifyLocalClientBytes } from "../../src/main/certification/local-client-verifier.js";
import { enhancementProofContext } from "../../src/main/certification/wasm-evidence.js";
import { NO_ENHANCEMENT_CAPABILITIES } from "../../src/shared/enhancement-contracts.js";

test("the real client proves the minimap commands and refuses changed functions", { timeout: 60_000 }, async () => {
  const filename = process.env.GW_CLIENT_WASM;
  assert.ok(filename, "GW_CLIENT_WASM must name the real official artifact");
  const bytes = new Uint8Array(await readFile(filename));
  const requested = { ...NO_ENHANCEMENT_CAPABILITIES, playRegionObservation: true, minimapActions: true };
  const result = verifyLocalClientBytes(bytes, requested);
  assert.equal(result.featureVerdicts?.minimapActions.status, "proved");
  assert.equal(isLocalClientVerification(result, result.officialSha256, requested), true);
  const actions = result.enhancementBuild?.minimapActions;
  assert.ok(actions);
  assert.equal(isLocalClientVerification({ ...result, enhancementBuild: { ...result.enhancementBuild,
    minimapActions: { ...actions, setWindowVisible: { ...actions.setWindowVisible, functionIndex: 1 } } } },
  result.officialSha256, requested), false, "the process boundary rejects a substituted native target");

  const original = enhancementProofContext(bytes)!.moduleView();
  for (const [name, { functionIndex }] of Object.entries(actions)) {
    const bodies = [...original.bodies];
    const at = functionIndex - original.functionImportCount;
    bodies[at] = Uint8Array.from([...bodies[at]!.slice(0, -1), 0x01, 0x0b]);
    assert.equal(deriveMinimapActions({ ...original, bodies }), null, name);
  }
});
