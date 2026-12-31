/**
 * Owns the two minimap commands on the shared game-thread mailbox: select one
 * agent as the target, and hide or show the Compass window. The renderer gives
 * only an agent number or a yes/no; the window number is fixed here.
 */
import { concat, sleb, uleb } from "../core/wasm-binary.js";
import { COMPASS_WINDOW } from "./enhancement-minimap-proof.js";

const SELECT_COMMAND = -30;
const HIDE_COMMAND = -31;
const SHOW_COMMAND = -32;
const op = (...bytes: number[]) => Uint8Array.of(...bytes);
const constant = (value: number) => concat(op(0x41), sleb(value));
const get = (index: number) => concat(op(0x23), uleb(index));
const set = (index: number) => concat(op(0x24), uleb(index));
const call = (index: number) => concat(op(0x10), uleb(index));
const refuse = concat(op(0x04, 0x40), constant(0), op(0x0f, 0x0b));

export type MinimapActionGlobals = Readonly<{ pending: number; enabled: number; target: number }>;

/** Turning the commands off also drops a waiting select or hide, never a waiting show. */
export function minimapConfigure({ pending, enabled }: MinimapActionGlobals): Uint8Array {
  return concat(uleb(0), op(0x20, 0, 0x45, 0x45), set(enabled),
    get(enabled), op(0x45, 0x04, 0x40),
    get(pending), constant(SELECT_COMMAND), op(0x46),
    get(pending), constant(HIDE_COMMAND), op(0x46, 0x72, 0x04, 0x40),
    constant(0), set(pending), op(0x0b, 0x0b), constant(1), op(0x0b));
}

export function minimapSelectEnqueue({ pending, enabled, target }: MinimapActionGlobals): Uint8Array {
  return concat(uleb(0), get(enabled), op(0x45), refuse, get(pending), refuse,
    op(0x20, 0), constant(1), op(0x48), refuse,
    op(0x20, 0), set(target), constant(SELECT_COMMAND), set(pending), constant(1), op(0x0b));
}

/** Show is accepted while the commands are off, so the Compass always comes back. */
export function minimapCompassEnqueue({ pending, enabled }: MinimapActionGlobals): Uint8Array {
  return concat(uleb(0), get(pending), refuse,
    op(0x20, 0, 0x04, 0x40), constant(SHOW_COMMAND), set(pending), constant(1), op(0x0f, 0x0b),
    get(enabled), op(0x45), refuse,
    constant(HIDE_COMMAND), set(pending), constant(1), op(0x0b));
}

export function minimapDrain({ pending, enabled, target }: MinimapActionGlobals, native: Readonly<{
  findAgent: number; selectTarget: number; setWindowVisible: number;
}>): Uint8Array {
  const branch = (command: number, body: Uint8Array) => concat(
    get(pending), constant(command), op(0x46, 0x04, 0x40), constant(0), set(pending), body, op(0x0f, 0x0b));
  const setCompass = (visible: 0 | 1) => concat(constant(COMPASS_WINDOW), constant(visible), call(native.setWindowVisible));
  return concat(
    branch(SELECT_COMMAND, concat(get(enabled), op(0x04, 0x40), get(target), call(native.findAgent),
      op(0x04, 0x40), get(target), call(native.selectTarget), op(0x0b, 0x0b))),
    branch(HIDE_COMMAND, concat(get(enabled), op(0x04, 0x40), setCompass(0), op(0x0b))),
    branch(SHOW_COMMAND, setCompass(1)),
  );
}
