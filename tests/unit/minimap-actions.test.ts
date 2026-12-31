/** Checks when the minimap asks the game to hide, show, or select. */
import assert from "node:assert/strict";
import test from "node:test";
import { installMinimapActions, selectMinimapTarget } from "../../src/renderer/minimap-actions.js";

function start() {
  const requests: string[] = [];
  const game = { busy: false };
  const ask = (text: string) => { if (game.busy) return 0; requests.push(text); return 1; };
  const actions = installMinimapActions({
    enhancement_configure_minimap: () => 1,
    enhancement_select_target: (id: number) => ask(`select ${id}`),
    enhancement_show_compass: (visible: number) => ask(visible === 1 ? "show" : "hide"),
  });
  return { requests, game, actions };
}

test("the Compass hides once with the minimap and comes back when it turns off", () => {
  const { requests, actions } = start();
  actions.update(false, false);
  assert.deepEqual(requests, [], "a player without the minimap keeps their own Compass choice");
  actions.update(true, true); actions.update(true, true); actions.poll();
  assert.deepEqual(requests, ["hide"]);
  actions.update(false, false);
  assert.deepEqual(requests, ["hide", "show"]);
  actions.dispose();
  assert.deepEqual(requests, ["hide", "show"]);
});

test("a map load keeps the Compass hidden and repeats the request after it", () => {
  const { requests, actions } = start();
  actions.update(true, true);
  actions.update(false, null); actions.poll();
  assert.deepEqual(requests, ["hide"]);
  actions.update(true, true);
  assert.deepEqual(requests, ["hide", "hide"]);
  actions.update(false, null); actions.update(false, false);
  assert.deepEqual(requests, ["hide", "hide", "show"], "a PvP area shows it");
  actions.dispose();
});

test("a busy game gets the request later, and the end of Tools shows the Compass", () => {
  const { requests, game, actions } = start();
  game.busy = true;
  actions.update(true, true);
  assert.deepEqual(requests, []);
  game.busy = false;
  actions.poll();
  actions.dispose();
  assert.deepEqual(requests, ["hide", "show"]);
});

test("a target is selected only while the commands are on", () => {
  const { requests, actions } = start();
  assert.equal(selectMinimapTarget(7), false);
  actions.update(true, false);
  assert.equal(selectMinimapTarget(7), true);
  actions.dispose();
  assert.equal(selectMinimapTarget(8), false);
  assert.deepEqual(requests, ["select 7"]);
});
