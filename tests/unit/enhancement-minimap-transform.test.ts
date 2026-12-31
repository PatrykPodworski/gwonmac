/** Runs the minimap commands in a small module with recorded native functions. */
import assert from "node:assert/strict";
import test from "node:test";
import { concat, encodeCode, encodeSection, sleb, uleb, WASM_HEADER } from "../../src/main/core/wasm-binary.js";
import {
  minimapCompassEnqueue, minimapConfigure, minimapDrain, minimapSelectEnqueue,
} from "../../src/main/certification/enhancement-minimap-transform.js";

const bytes = (...values: number[]) => Uint8Array.of(...values);
const name = (value: string) => concat(uleb(value.length), new TextEncoder().encode(value));
const section = (id: number, body: Uint8Array) => encodeSection({ id, body });
const globals = { pending: 0, enabled: 1, target: 2 };

async function start() {
  const calls: string[] = [];
  const present = new Set([41]);
  const module = concat(WASM_HEADER,
    section(1, concat(uleb(4), bytes(0x60, 1, 0x7f, 1, 0x7f), bytes(0x60, 1, 0x7f, 0),
      bytes(0x60, 2, 0x7f, 0x7f, 0), bytes(0x60, 0, 0))),
    section(2, concat(uleb(3), name("game"), name("find"), bytes(0, 0),
      name("game"), name("select"), bytes(0, 1), name("game"), name("window"), bytes(0, 2))),
    section(3, bytes(4, 0, 0, 0, 3)),
    section(6, concat(uleb(3), ...[0, 0, 0].map((value) => concat(bytes(0x7f, 1, 0x41), sleb(value), bytes(0x0b))))),
    section(7, concat(uleb(5), name("configure"), bytes(0, 3), name("select"), bytes(0, 4),
      name("compass"), bytes(0, 5), name("drain"), bytes(0, 6), name("pending"), bytes(3, 0))),
    section(10, encodeCode([minimapConfigure(globals), minimapSelectEnqueue(globals), minimapCompassEnqueue(globals),
      concat(uleb(0), minimapDrain(globals, { findAgent: 0, selectTarget: 1, setWindowVisible: 2 }), bytes(0x0b))])));
  const { instance } = await WebAssembly.instantiate(Uint8Array.from(module), { game: {
    find: (id: number) => present.has(id) ? 4096 : 0,
    select: (id: number) => { calls.push(`select ${id}`); },
    window: (id: number, visible: number) => { calls.push(`window ${id} ${visible}`); },
  } });
  const exports = instance.exports as Record<string, (value?: number) => number>;
  return { calls, present, pending: instance.exports.pending as unknown as WebAssembly.Global,
    configure: exports.configure!, select: exports.select!, compass: exports.compass!, drain: exports.drain! };
}

test("a target is selected once, on the game thread, while its agent still exists", async () => {
  const game = await start();
  assert.equal(game.select(41), 0, "refused while off");
  game.configure(1);
  assert.equal(game.select(0), 0);
  assert.equal(game.select(-3), 0);
  assert.equal(game.select(41), 1);
  assert.equal(game.select(41), 0, "one request at a time");
  assert.deepEqual(game.calls, []);
  game.drain(); game.drain();
  assert.deepEqual(game.calls, ["select 41"]);
  game.select(41); game.present.clear(); game.drain();
  assert.deepEqual(game.calls, ["select 41"], "an agent that left is not selected");
});

test("turning the commands off drops a waiting select or hide", async () => {
  const game = await start();
  game.present.add(41);
  for (const request of [() => game.select(41), () => game.compass(0)]) {
    game.configure(1);
    assert.equal(request(), 1);
    game.configure(0); game.configure(1); game.drain();
  }
  assert.deepEqual(game.calls, []);
});

test("the Compass hides only while on, and can always come back", async () => {
  const game = await start();
  assert.equal(game.compass(0), 0);
  game.configure(1);
  assert.equal(game.compass(0), 1);
  game.drain();
  game.configure(0);
  assert.equal(game.compass(1), 1);
  game.configure(0); game.drain();
  assert.deepEqual(game.calls, ["window 7 0", "window 7 1"]);
});

test("another command keeps the shared mailbox", async () => {
  const game = await start();
  game.configure(1);
  game.pending.value = -2;
  assert.equal(game.select(41), 0);
  assert.equal(game.compass(1), 0);
  game.configure(0); game.drain();
  assert.equal(game.pending.value, -2);
  assert.deepEqual(game.calls, []);
});
