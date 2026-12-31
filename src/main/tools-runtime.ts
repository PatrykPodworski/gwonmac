/**
 * Owns every optional main-process Tools implementation for one Tools-capable
 * launch. Core never imports this module, its stores, or its network client.
 */
import { dirname, join } from "node:path";
import { EliteTrackingStore } from "./core/elite-tracking.js";
import { InventoryStore } from "./core/inventory-store.js";
import { ItemAssets } from "./core/item-assets.js";
import { clipboard, shell, type BrowserWindow } from "electron";
import type { AppSettings, SettingsResetOutcome } from "../shared/contracts.js";
import { featureActivationRequested } from "../shared/feature-contracts.js";
import { AllowlistError } from "../shared/errors.js";
import type { PreferencesCoordinator } from "./core/preferences-coordinator.js";
import type { MultipleAccountsController } from "./multiple-accounts-controller.js";
import type { ActiveClient } from "./active-client.js";
import { gwDatDecoderPath, type GamePaths } from "./paths.js";
import type { WindowRegistry } from "./window-registry.js";
import { BuildLibraryCoordinator } from "./core/build-library-coordinator.js";
import { TradeChatService } from "./core/trade-chat-service.js";
import { TradeSavedStore } from "./core/trade-saved-store.js";
import { TravelHistoryStore } from "./core/travel-history.js";
import { registerToolsIpcHandlers } from "./tools-ipc.js";
import { CartographyMapKnowledgeStore } from "./core/cartography-map-knowledge.js";
import type { ClientSession } from "../shared/contracts.js";
import { Mutex } from "./core/mutex.js";

export interface ToolsRuntime {
  /** An item's inventory picture from the player's own game files, or null. */
  itemPicture(fileId: number, dyes: number): Promise<Buffer | null>;
  applySettings(settings: AppSettings): Promise<void>;
  resetSettings(): Promise<SettingsResetOutcome>;
  dispose(): Promise<void>;
}

export function createToolsRuntime(input: Readonly<{
  paths: GamePaths;
  windows: WindowRegistry;
  accounts: MultipleAccountsController;
  preferences: PreferencesCoordinator;
  initialSettings: AppSettings;
  activeClient(): ActiveClient | null;
  getClientSession(win: BrowserWindow): ClientSession;
}>): ToolsRuntime {
  const cartographyMapKnowledge = new CartographyMapKnowledgeStore(input.paths.cartographyMapKnowledge);
  const eliteTracking = new EliteTrackingStore();
  const elitePath = (win: BrowserWindow) => join(dirname(input.accounts.buildLibraryPathFor(win)), "elite-tracking.json");
  const inventory = new InventoryStore();
  let itemAssets: Readonly<{ store: ActiveClient["store"]; value: ItemAssets }> | null = null;
  /** One reader per client build; it holds that build's decoded text and tables. */
  const itemsOf = ({ store, wasmPath }: ActiveClient): ItemAssets => {
    if (itemAssets?.store !== store) {
      itemAssets = { store, value: new ItemAssets({ store, wasmPath, decoderPath: gwDatDecoderPath(), cacheRoot: input.paths.skillAssets }) };
    }
    return itemAssets.value;
  };
  const buildLibraries = new BuildLibraryCoordinator();
  const tradeChat = new TradeChatService();
  const tradeSaved = new TradeSavedStore(input.paths.tradeSaved);
  const travelHistory = new TravelHistoryStore(input.paths.travelHistory);
  let settings = input.initialSettings;
  const fileGates = {
    buildLibrary: new Mutex(),
    cartography: new Mutex(),
    travelPalette: new Mutex(),
    inventory: new Mutex(),
  } as const;
  let tradeEnabled = featureActivationRequested("tradeChat", settings);
  const isFeatureEnabled = (
    feature: "buildLibrary" | "travelPalette" | "tradeChat" | "cartography" | "inventory",
  ): boolean => featureActivationRequested(
    feature === "travelPalette" ? "travel" : feature,
    settings,
  );

  const runFeature = <Result>(feature: keyof typeof fileGates, label: string, operation: () => Promise<Result>): Promise<Result> =>
    fileGates[feature].run(async () => {
      if (!isFeatureEnabled(feature)) {
        throw new AllowlistError(`${label} is disabled`);
      }
      return operation();
    });

  registerToolsIpcHandlers({
    windows: input.windows,
    getSettings: () => input.preferences.getSettings(),
    getClientSession: input.getClientSession,
    getCartographyMapKnowledge: (kernelSha256) => {
      const fingerprint = input.activeClient()?.clientFingerprint;
      return fingerprint ? cartographyMapKnowledge.get(fingerprint, kernelSha256) : Promise.resolve([]);
    },
    recordCartographyMapKnowledge: (value) => {
      const fingerprint = input.activeClient()?.clientFingerprint;
      return fingerprint ? cartographyMapKnowledge.record(fingerprint, value) : Promise.resolve([]);
    },
    isFeatureEnabled,
    runFeature,
    getBuildLibrary: (win: BrowserWindow) =>
      buildLibraries.get(win, input.accounts.buildLibraryPathFor(win)),
    setBuildLibrary: (win: BrowserWindow, library) =>
      buildLibraries.set(win, input.accounts.buildLibraryPathFor(win), library),
    openEliteWiki: (url) => shell.openExternal(url),
    getEliteTracking: (win, characterKey) => eliteTracking.get(elitePath(win), characterKey),
    updateEliteTracking: (win, value) => eliteTracking.update(elitePath(win), value),
    getTravelPreferences: () => input.preferences.getTravelPreferences(),
    setTravelPreferences: (update) => input.preferences.updateTravelPreferences(update),
    getTravelHistory: (characterKey) => travelHistory.get(characterKey),
    recordTravelHistory: (characterKey, mapId) =>
      travelHistory.record(characterKey, mapId),
    getInventory: (win) => inventory.get(input.accounts.inventoryPathFor(win)),
    recordInventory: async (win, value) => {
      const path = input.accounts.inventoryPathFor(win);
      const client = input.activeClient();
      if (client === null) throw new Error("Guild Wars is not ready");
      if (!isFeatureEnabled("inventory")) throw new AllowlistError("Inventory is disabled");
      // The texts can need a download. A change of settings waits for the gate, so only the write holds it.
      const version = inventory.version(path, value.characterKey);
      const items = await itemsOf(client).describe(value.items, value.sex);
      await runFeature("inventory", "Inventory", () => inventory.record(path, value, items, version));
    },
    clearInventory: (win) => inventory.clear(input.accounts.inventoryPathFor(win)),
    removeInventoryCharacter: (win, characterKey) => inventory.remove(input.accounts.inventoryPathFor(win), characterKey),
    copyInventory: async (text) => clipboard.writeText(text),
    tradeChat,
    getTradeSaved: () => tradeSaved.get(),
    setTradeSaved: (value) => tradeSaved.set(value),
  });

  return Object.freeze({
    async itemPicture(fileId: number, dyes: number) {
      const client = input.activeClient();
      return client && itemsOf(client).picture(fileId, dyes);
    },
    async applySettings(nextSettings: AppSettings) {
      const nextTradeEnabled = featureActivationRequested("tradeChat", nextSettings);
      settings = nextSettings;
      if (!isFeatureEnabled("inventory")) inventory.dropPending();
      if (tradeEnabled && !nextTradeEnabled) tradeChat.dispose();
      tradeEnabled = nextTradeEnabled;
      await Promise.all([
        fileGates.buildLibrary.settled,
        fileGates.cartography.settled,
        fileGates.travelPalette.settled,
        fileGates.inventory.settled,
      ]);
    },
    resetSettings: () => input.preferences.resetSettings(),
    async dispose() {
      settings = { ...settings, gwonmacTools: false };
      tradeEnabled = false;
      tradeChat.dispose();
      await Promise.all([
        fileGates.buildLibrary.settled,
        fileGates.cartography.settled,
        fileGates.travelPalette.settled,
        fileGates.inventory.settled,
      ]);
    },
  });
}
