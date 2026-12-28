/**
 * Runs the developer-only item reader on its own profile and writes each
 * changed inventory to a local file. It sends no input and no game command.
 *
 * Each dump gets a picture of the game window beside it, for the comparison
 * with what the game shows. Both hold account data, so the output
 * directory must be ignored by Git.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";
import type { CompanionInventoryState } from "../src/renderer/companion-inventory-snapshot.js";
import { activeProfileOwner } from "./enhancements-live/profile-lock.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const profile = path.join(root, "temp/gw-profile");
const output = path.join(root, "temp/inventory");
/** Creating this file asks a running probe for one picture of the game. */
const captureRequest = path.join(output, "capture");
const GAME_URL = "gw://app/";

function requireSuccess(command: string, args: readonly string[], failure: string) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.error || result.status !== 0) throw new Error(failure);
}

const read = (page: Page) => page.evaluate(() => {
  const runtime = window.gwCompanionRuntime;
  return runtime ? runtime.inventory : null;
}).catch(() => null);

/** Skills and attributes come from the party observation Tools already owns. */
const readCharacter = (page: Page) => page.evaluate(() => {
  const party = window.gwCompanionRuntime?.toolbox?.party;
  const player = party?.slots?.find((slot) => slot.occupied && slot.hero === null);
  if (!party || !player) return null;
  return {
    professions: player.professions, skills: player.skills, attributes: player.attributes,
    learned: party.characterSkills?.unlocked ?? null,
  };
}).catch(() => null);

const capture = (page: Page, name: string) => page.screenshot({
  path: path.join(output, `${name}.png`), timeout: 10_000,
}).catch((error: unknown) => { console.log(JSON.stringify({ capture: "failed", reason: String(error).slice(0, 200) })); });
const stamp = () => new Date().toISOString().replaceAll(":", "-");

/** Everything except the publication counter, which moves without a change. */
const contentOf = (state: CompanionInventoryState & { status: "ready" }, character: unknown) =>
  JSON.stringify({ ...state, sequence: 0, character });

for (const directory of [profile, output]) {
  requireSuccess("git", ["check-ignore", "-q", directory], "temp/ must be ignored by Git before a dump.");
}
if (!process.argv.includes("--no-build")) {
  requireSuccess(process.execPath, ["scripts/build.mjs"], "Build failed; the probe was not started.");
}
await mkdir(profile, { recursive: true });
await mkdir(output, { recursive: true });
const owner = await activeProfileOwner(profile);
if (owner !== null) throw new Error(`The probe profile is already running (PID ${owner}).`);
const portFile = path.join(profile, "DevToolsActivePort");
await rm(portFile, { force: true });
const env: NodeJS.ProcessEnv = {
  ...process.env, GW_LIVE_SMOKE: "1", GW_ENHANCEMENT_PROGRAM: "inventory-observer",
  GW_EXPECT_USER_DATA: profile, GW_BACKGROUND_LAUNCH: "0",
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.GW_ENHANCEMENT_AUTOMATION;
spawn(path.join(root, "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"),
  [root, "--remote-debugging-port=0", `--user-data-dir=${profile}`], { cwd: root, env, stdio: "ignore" });

/** The app can restart itself, for example when Tools is enabled; follow it. */
let browser: Browser | null = null;
async function connect(): Promise<Browser | null> {
  if (browser?.isConnected()) return browser;
  const [port] = (await readFile(portFile, "utf8").catch(() => "")).split("\n");
  if (!port) return null;
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 5_000 }).catch(() => null);
  if (browser) console.log(JSON.stringify({ status: "connected" }));
  return browser;
}

/** Gone means no owner for long enough that a restart is ruled out. */
const GONE_AFTER_MS = 20_000;
let seenAt = Date.now();

let last = "";
let lastStatus = "";
let count = 0;
while (Date.now() - seenAt < GONE_AFTER_MS) {
  if (await activeProfileOwner(profile) !== null) seenAt = Date.now();
  const page = (await connect())?.contexts()[0]?.pages().find((candidate) => candidate.url() === GAME_URL);
  const state = page ? await read(page) : null;
  const status = state === null ? "no-reader" : state.status === "ready" ? "ready" : state.reason;
  if (status !== lastStatus) {
    lastStatus = status;
    console.log(JSON.stringify({ at: new Date().toISOString(), status }));
  }
  // The skills can load after the items, so they count as a change too.
  const character = page && state?.status === "ready" ? await readCharacter(page) : null;
  if (page && state?.status === "ready" && contentOf(state, character) !== last) {
    last = contentOf(state, character);
    count += 1;
    const at = new Date().toISOString();
    const name = at.replaceAll(":", "-");
    await writeFile(path.join(output, `${name}.json`), `${JSON.stringify({ at, ...state, character }, null, 1)}\n`, { mode: 0o600 });
    await capture(page, name);
    // Counts only: names and ids stay in the ignored file.
    console.log(JSON.stringify({
      at, dump: count, map: state.mapId, items: state.items.length, rejected: state.rejected, overflow: state.overflow,
      quests: state.questLog?.quests.length ?? null, skills: character?.learned?.length ?? null,
      bags: state.bags.map((bag) => `${bag.bag}:${state.items.filter((item) => item.bag === bag.bag).length}/${bag.capacity}`).join(" "),
    }));
  }
  if (page && existsSync(captureRequest)) {
    await rm(captureRequest);
    await capture(page, `${stamp()}-requested`);
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
console.log(JSON.stringify({ status: "app-closed" }));
process.exit(0);
