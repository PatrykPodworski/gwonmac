/** Mounts the Inventory page into the Hub page that its loader opened. */
import { createApp, h } from "vue";
import type { InventoryViewOptions } from "../../../src/shared/inventory-view";
import InventoryView from "./components/InventoryView.vue";
import "./styles/inventory.css";

export function mountInventory(target: HTMLElement, options: InventoryViewOptions): { dispose(): void } {
  const app = createApp({ setup: () => () => h(InventoryView, { options }) });
  app.mount(target);
  return { dispose: () => app.unmount() };
}
