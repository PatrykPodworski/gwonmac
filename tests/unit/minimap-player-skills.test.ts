/** Checks shadow step places, escape skills and marked targets. */
import assert from "node:assert/strict";
import test from "node:test";
import { createMarkedTargets, createReturnPlace, hasEscapeSkill } from "../../src/renderer/cartography-spike/minimap-player-skills.js";
import type { NearbyAgent } from "../../src/renderer/companion-agent-snapshot.js";

const agent = (value: Partial<NearbyAgent>): NearbyAgent =>
  ({ id: 7, x: 0, y: 0, facing: { x: 1, y: 0 }, kind: "enemy", dead: false, player: false,
    boss: false, quest: false, hurt: false, spirit: null, profession: null, model: 0, ...value });

test("Heart of Shadow and Viper's Defense are escape skills", () => {
  assert.deepEqual([[1_032, 0], [0, 769], [1_031, 770], []].map(hasEscapeSkill), [true, true, false, false]);
  assert.equal(hasEscapeSkill(null), false);
});

test("the return place is where the player stood before the shadow step", () => {
  const place = createReturnPlace();
  assert.equal(place.update(5, { x: 100, y: 0 }, []), null);
  assert.deepEqual(place.update(5, { x: 900, y: 0 }, [1_650]), { x: 100, y: 0 });
  assert.deepEqual(place.update(5, { x: 1_500, y: 0 }, [42, 1_650]), { x: 100, y: 0 });
  assert.equal(place.update(5, { x: 100, y: 0 }, [42]), null);
  assert.deepEqual(place.update(5, { x: 700, y: 0 }, [929]), { x: 100, y: 0 });
});

test("a map change or unknown effects drop the return place", () => {
  const place = createReturnPlace();
  place.update(5, { x: 100, y: 0 }, []);
  assert.deepEqual(place.update(5, { x: 900, y: 0 }, [929]), { x: 100, y: 0 });
  assert.equal(place.update(6, { x: 900, y: 0 }, [929]), null);
  place.update(6, { x: 50, y: 0 }, []);
  assert.deepEqual(place.update(6, { x: 900, y: 0 }, [929]), { x: 50, y: 0 });
  assert.equal(place.update(6, { x: 900, y: 0 }, null), null);
});

test("a mark toggles, stays while the agent is away, and ends with the map or the agent", () => {
  const marks = createMarkedTargets();
  marks.toggle(5, agent({}));
  marks.toggle(5, agent({ id: 8 }));
  assert.deepEqual([...marks.current(5, [agent({})])], [7, 8]);
  marks.toggle(5, agent({ id: 8 }));
  assert.deepEqual([...marks.current(5, [])], [7]);
  assert.deepEqual([...marks.current(5, [agent({ kind: "item" })])], []);
  marks.toggle(5, agent({}));
  assert.deepEqual([...marks.current(5, [])], [7]);
  assert.deepEqual([...marks.current(6, [])], []);
});
