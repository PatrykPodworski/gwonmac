/** Exercises the production minimap window through offline Electron. */
import { expect, test, type Page } from "@playwright/test";
import type { MinimapPlacement } from "../../src/shared/minimap-settings.js";
import { closeOffline, launchOffline } from "./fixtures.mjs";

type OverlayModule = typeof import("../../src/renderer/cartography-spike/minimap-overlay.js");
type Content = Parameters<ReturnType<OverlayModule["createMinimapOverlay"]>["update"]>[0];
declare global { interface Window { minimapShown: boolean; minimapSquare: boolean; covered: number; gameWheels: number; gamePresses: number; selected: number[] } }

async function showMinimap(page: Page) {
  await expect(page.locator("#loading-label")).toHaveText("Game data could not be prepared.");
  await page.evaluate(async () => {
    document.getElementById("loading")?.classList.add("gone");
    const url: string = "gw://app/cartography-spike/minimap-overlay.js";
    const { createMinimapOverlay } = await import(url) as OverlayModule;
    const canvas = document.getElementById("canvas") as HTMLCanvasElement;
    let settings = await window.gwNative.settings.get();
    const overlay = createMinimapOverlay(document.body, canvas, async ({ placement, range }) => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      settings = await window.gwNative.settings.set({ minimapPlacement: placement, minimapRange: range });
    }, (agentId) => { window.selected.push(agentId); return true; });
    const content: Content = {
      direction: { x: 0, y: 1 }, player: { x: 0, y: 0, facing: { x: 0, y: 1 }, dead: false }, ranges: [], targetId: 2, objective: { x: -40_000, y: 0 },
      route: [{ x: 0, y: 0 }, { x: 0, y: -2_500 }, { x: -40_000, y: -2_500 }], theme: "color",
      quests: [], shape: "circle", letters: true, markSize: 100, escape: false, returnPlace: null,
      marks: { pings: [], strokes: [{ from: { x: 1_000, y: -3_500 }, to: { x: 3_000, y: -3_500 }, opacity: 1 }] },
      // Ground north of the player, with a slanted west side, and a separate place in the south-east.
      corners: Float32Array.of(-4_000, 5_000, 5_000, -1_000, 5_000, 0, 3_000, 4_000, -1_000, 3_000, 4_000, -2_000),
      agents: [{ id: 2, x: 2_500, y: 0, facing: { x: 1, y: 0 }, kind: "enemy", dead: false, player: false,
        boss: false, quest: false, hurt: false, spirit: null, profession: null, model: 0 }],
    };
    window.minimapShown = true;
    window.minimapSquare = false;
    window.covered = 0;
    window.selected = [];
    const frame = () => {
      overlay.update(window.minimapShown ? { ...content, shape: window.minimapSquare ? "square" : "circle" } : null, { placement: settings.minimapPlacement, range: settings.minimapRange }, window.covered);
      requestAnimationFrame(frame);
    };
    frame();
    (window as unknown as { minimapUnlock(): Promise<void> }).minimapUnlock = async () => {
      settings = await window.gwNative.settings.set({ minimapPlacement: { ...settings.minimapPlacement, locked: false } });
    };
  });
}
const saved = (page: Page): Promise<MinimapPlacement> =>
  page.evaluate(async () => (await window.gwNative.settings.get()).minimapPlacement);
/** RGB at a position given as a fraction of the minimap. */
const color = (page: Page, x: number, y: number) => page.locator(".minimap-canvas").evaluate((element, at) => {
  const canvas = element as HTMLCanvasElement;
  return [...canvas.getContext("2d")!.getImageData(canvas.width * at.x, canvas.height * at.y, 1, 1).data].slice(0, 3);
}, { x, y });

test("the minimap moves, resizes, zooms, locks and stays in place", async () => {
  const fixture = await launchOffline("gw-minimap-");
  try {
    const { page } = fixture;
    await showMinimap(page);
    const root = page.locator("#minimap");
    const canvas = (await page.locator("#canvas").boundingBox())!;
    const first = (await root.boundingBox())!;
    expect([first.width, first.height]).toEqual([320, 320]);
    expect(first.x + first.width).toBeCloseTo(canvas.x + canvas.width - 8, 0);
    expect(first.y).toBeCloseTo(canvas.y + 8, 0);
    const hit = () => root.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
    expect(await hit()).toBe(false);
    // 2,500 units east with a 5,000 range is half the radius to the right.
    const [red, green] = await color(page, 0.75, 0.5);
    expect([red! > 220, green! < 40]).toEqual([true, true]);
    // Its yellow target border follows the point of the tear to the east.
    expect(await color(page, 0.786, 0.5)).toEqual([255, 255, 0]);
    // 2,000 units north, the slanted side is 2,200 units west: 0.28 of the width.
    expect(await color(page, 0.27, 0.3)).not.toEqual([153, 153, 153]);
    expect(await color(page, 0.29, 0.3)).toEqual([153, 153, 153]);
    expect(await color(page, 0.6, 0.6)).not.toEqual([153, 153, 153]);
    // The separate place is filled, and nothing joins it to the other ground.
    expect(await color(page, 0.85, 0.65)).toEqual([153, 153, 153]);
    expect(await color(page, 0.775, 0.585)).not.toEqual([153, 153, 153]);
    // The far objective to the west is an arrow at the left edge.
    expect(await color(page, 0.02, 0.5)).toEqual([34, 239, 34]);

    // A drawing 3,500 units south, east of the player.
    expect((await color(page, 0.7, 0.85)).every((channel) => channel > 220)).toBe(true);
    expect((await color(page, 0.7, 0.88)).every((channel) => channel > 220)).toBe(false);

    // The route goes 2,500 units south, then west.
    expect(await color(page, 0.5, 0.65)).toEqual([34, 239, 34]);
    expect(await color(page, 0.3, 0.75)).toEqual([34, 239, 34]);
    expect(await color(page, 0.7, 0.75)).not.toEqual([34, 239, 34]);

    await page.evaluate(() => (window as unknown as { minimapUnlock(): Promise<void> }).minimapUnlock());
    const lock = root.getByRole("button", { name: "Lock minimap" });
    await expect(lock).toBeVisible();
    expect(await hit()).toBe(true);
    const middle = { x: first.x + 160, y: first.y + 160 };
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.down();
    await page.mouse.move(middle.x - 60, middle.y + 40);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect((await root.boundingBox())!.x).toBeCloseTo(first.x, 0);
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.down();
    await page.mouse.move(middle.x - 60, middle.y + 40);
    await page.mouse.up();
    const moved = (await root.boundingBox())!;
    expect([Math.round(moved.x - first.x), Math.round(moved.y - first.y)]).toEqual([-60, 40]);
    await expect.poll(() => saved(page)).toEqual({ corner: "top-right", x: 68, y: 48, size: 320, locked: false });

    const handle = (await root.getByRole("button", { name: "Resize minimap" }).boundingBox())!;
    await page.mouse.move(handle.x + 10, handle.y + 10);
    await page.mouse.down();
    await page.mouse.move(handle.x - 40, handle.y + 60);
    await page.mouse.up();
    const resized = (await root.boundingBox())!;
    expect([resized.width, resized.height]).toEqual([370, 370]);
    expect(resized.x + resized.width).toBeCloseTo(moved.x + moved.width, 0);
    expect(resized.y).toBeCloseTo(moved.y, 0);
    await expect.poll(async () => (await saved(page)).size).toBe(370);

    await page.mouse.move(resized.x + 185, resized.y + 100);
    await page.mouse.wheel(0, 100);
    await expect.poll(() => page.evaluate(async () => (await window.gwNative.settings.get()).minimapRange)).toBe(5_800);
    await page.screenshot({ path: test.info().outputPath("minimap-unlocked.png") });

    await lock.click();
    await expect.poll(async () => (await saved(page)).locked).toBe(true);
    await expect(lock).toBeHidden();
    expect(await hit()).toBe(false);
    expect(await root.boundingBox()).toEqual(resized);

    // A locked minimap still zooms, and the game does not get that scroll.
    const range = () => page.evaluate(async () => (await window.gwNative.settings.get()).minimapRange);
    await page.evaluate(() => {
      window.gameWheels = 0;
      document.getElementById("canvas")!.addEventListener("wheel", () => { window.gameWheels += 1; });
    });
    await page.mouse.move(resized.x + 185, resized.y + 100);
    await page.mouse.wheel(0, 100);
    await expect.poll(range).toBe(6_700);
    expect(await page.evaluate(() => window.gameWheels)).toBe(0);
    // The corner of the box is outside the circle, so the game gets the scroll.
    await page.mouse.move(resized.x + 5, resized.y + 5);
    await page.mouse.wheel(0, 100);
    await expect.poll(() => page.evaluate(() => window.gameWheels)).toBe(1);
    expect(await range()).toBe(6_700);

    // Shift-drag shows ground outside the range; the game does not get that press.
    await page.evaluate(() => {
      window.gamePresses = 0;
      document.getElementById("canvas")!.addEventListener("mousedown", () => { window.gamePresses += 1; });
    });
    const enemyAt = async (x: number) => { const [red, green] = await color(page, x, 0.5); return red! > 200 && green! < 60; };
    const enemy = 0.5 + 2_500 / 6_700 / 2;
    await expect.poll(() => enemyAt(enemy)).toBe(true);
    await page.mouse.move(resized.x + 185, resized.y + 100);
    await page.keyboard.down("Shift");
    await page.mouse.down();
    await page.mouse.move(resized.x + 185 - 74, resized.y + 100);
    await page.mouse.up();
    await page.keyboard.up("Shift");
    await expect.poll(() => enemyAt(enemy - 74 / 370)).toBe(true);
    expect(await page.evaluate(() => window.gamePresses)).toBe(0);
    await page.mouse.down();
    await page.mouse.up();
    expect(await page.evaluate(() => window.gamePresses)).toBe(1);

    // Control-click selects the enemy beside the pointer; the game does not get that press.
    const enemyX = resized.x + 370 * (enemy - 74 / 370);
    await page.keyboard.down("Control");
    await page.mouse.move(resized.x + 60, resized.y + 185);
    await page.mouse.down();
    expect(await page.evaluate(() => window.selected)).toEqual([]);
    await page.mouse.move(enemyX + 8, resized.y + 185);
    await page.mouse.move(enemyX + 4, resized.y + 185);
    await page.mouse.up();
    await page.keyboard.up("Control");
    expect(await page.evaluate(() => [window.selected, window.gamePresses])).toEqual([[2], 1]);

    // A square minimap keeps the scroll in its corner.
    await page.evaluate(() => { window.minimapSquare = true; window.gameWheels = 0; });
    await page.screenshot({ path: test.info().outputPath("minimap-square.png") });
    await page.mouse.move(resized.x + 5, resized.y + 5);
    await page.mouse.wheel(0, 100);
    await expect.poll(range).toBe(7_700);
    expect(await page.evaluate(() => window.gameWheels)).toBe(0);

    // The World Map covers the minimap, which then leaves the scroll to the game.
    const opacity = () => root.evaluate((element) => Number(getComputedStyle(element).opacity));
    await page.evaluate(() => { window.covered = 0.75; });
    await expect.poll(opacity).toBe(0.25);
    await page.evaluate(() => { window.covered = 1; });
    await expect.poll(opacity).toBe(0);
    await page.mouse.wheel(0, 100);
    await expect.poll(() => page.evaluate(() => window.gameWheels)).toBe(1);
    // It fades in again together with the closing map.
    const seen = await root.evaluate(async (element) => {
      window.covered = 0;
      const values: number[] = [];
      for (let at = performance.now(); performance.now() - at < 600;) {
        await new Promise(requestAnimationFrame);
        values.push(Number(getComputedStyle(element).opacity));
      }
      return values;
    });
    expect(seen.some((value) => value > 0.2 && value < 0.8)).toBe(true);
    expect(seen.at(-1)).toBe(1);

    await page.evaluate(() => { window.minimapShown = false; });
    await expect(root).toBeHidden();
    await page.evaluate(() => { window.minimapShown = true; });
    await expect(root).toBeVisible();
  } finally {
    await closeOffline(fixture);
  }
});
