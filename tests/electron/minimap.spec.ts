/** Exercises the production minimap window through offline Electron. */
import { expect, test, type Page } from "@playwright/test";
import type { MinimapPlacement } from "../../src/shared/minimap-settings.js";
import { closeOffline, launchOffline } from "./fixtures.mjs";

type OverlayModule = typeof import("../../src/renderer/cartography-spike/minimap-overlay.js");
type Content = Parameters<ReturnType<OverlayModule["createMinimapOverlay"]>["update"]>[0];
declare global { interface Window { minimapShown: boolean; gameWheels: number } }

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
    });
    const content: Content = {
      direction: { x: 0, y: 1 }, player: { x: 0, y: 0 }, ranges: [], targetId: 2, objective: { x: -40_000, y: 0 }, theme: "color",
      // Ground north of the player, with a slanted west side.
      corners: Float32Array.of(-4_000, 5_000, 5_000, -1_000, 5_000, 0),
      agents: [{ id: 2, x: 2_500, y: 0, side: "enemy", dead: false, player: false }],
    };
    window.minimapShown = true;
    const frame = () => {
      overlay.update(window.minimapShown ? content : null, { placement: settings.minimapPlacement, range: settings.minimapRange });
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
    expect(await color(page, 0.75, 0.5)).toEqual([255, 79, 69]);
    // 2,000 units north, the slanted side is 2,200 units west: 0.28 of the width.
    expect(await color(page, 0.27, 0.3)).not.toEqual([153, 153, 153]);
    expect(await color(page, 0.29, 0.3)).toEqual([153, 153, 153]);
    expect(await color(page, 0.6, 0.6)).not.toEqual([153, 153, 153]);
    // The far objective to the west is an arrow at the left edge.
    expect(await color(page, 0.04, 0.5)).toEqual([46, 230, 74]);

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

    await page.evaluate(() => { window.minimapShown = false; });
    await expect(root).toBeHidden();
    await page.evaluate(() => { window.minimapShown = true; });
    await expect(root).toBeVisible();
  } finally {
    await closeOffline(fixture);
  }
});
