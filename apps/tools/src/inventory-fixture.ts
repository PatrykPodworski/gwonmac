/** Synthetic saved items for the Hub browser fixture. No picture ships here, so each tile shows its symbol. */
import { EMPTY_INVENTORY, type InventoryDocument, type SavedItem } from "../../../src/shared/inventory";

const HOUR = 3_600_000;
const item = (bag: number, slot: number, type: number, name: string, more: Partial<SavedItem> = {}): SavedItem => ({
  bag, slot, modelId: type * 1_000 + name.length, type, quantity: 1, stackable: false, name, details: [], rarity: "common",
  value: 0, profession: 0, customized: false, dye: [0, 0, 0], picture: null, ...more,
});
const stack = (bag: number, slot: number, type: number, name: string, quantity: number) =>
  item(bag, slot, type, name, { quantity, stackable: true, details: [["basic", "Common crafting material"]] });

export function inventoryFixture(empty: boolean): InventoryDocument {
  if (empty) return EMPTY_INVENTORY;
  const seen = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();
  return {
    formatVersion: 1,
    storage: { seenAt: seen(0.1), gold: 412_350, items: [
      stack(6, 3, 11, "Iron Ingots", 250), stack(6, 5, 11, "Bones", 170), stack(8, 0, 11, "Iron Ingots", 55),
      item(8, 1, 27, "Zodiac Sword of Fortitude", { rarity: "rare", details: [["basic", "Slashing Dmg: 15-22"], ["dull", " (Requires 9 Swordsmanship)\n"], ["rare", "Health +30"]] }),
      ...Array.from({ length: 60 }, (_, index) => item(9 + Math.floor(index / 25), index % 25, 30, `Fixture Trophy ${index + 1}`)),
    ] },
    characters: {
      monk: { seenAt: seen(0), preSearing: false, accord: false, gold: 8_204, items: [
        item(22, 0, 26, "Bo Staff of Healing", { rarity: "unique", details: [["basic", "Energy +10\nHealing Prayers (Requires 9 Healing Prayers)"]], customized: true }),
        item(22, 2, 7, "Woven Vestments", { profession: 3, details: [["basic", "Armor: 60"]] }), stack(1, 0, 11, "Bones", 12), item(1, 1, 29, "Salvage Kit", { details: [["basic", "Uses remaining: 14"]] }),
      ] },
      warrior: { seenAt: seen(50), preSearing: false, accord: false, gold: 100_000, items: [
        item(22, 0, 2, "Chaos Axe", { rarity: "uncommon", details: [["basic", "Slashing Dmg: 6-28 (Requires 9 Axe Mastery)"]] }), stack(1, 4, 11, "Iron Ingots", 8),
        item(1, 5, 24, "A Shield Whose Very Long Name Does Not Fit On One Line", { rarity: "enhance" }),
        ...([[9, "Tactics"], [9, "Strength"], [12, "Tactics"]] as const).map(([level, attribute], index) =>
          item(1, 6 + index, 24, `${attribute} Shield ${level}`, { details: [["basic", "Armor: 16"], ["dull", ` (Requires ${level} ${attribute})`]] })),
      ] },
      // This character never went through the Searing.
      0: { seenAt: seen(300), preSearing: true, accord: false, gold: 61, items: [item(1, 0, 34, "Miniature Jade Armor", { rarity: "rare" }), stack(1, 1, 11, "Iron Ingots", 3)] },
      // In Melandru's Accord, so it has no storage and no trade.
      accord: { seenAt: seen(20), preSearing: false, accord: true, gold: 1_250, items: [item(1, 0, 27, "Fiery Dragon Sword", { rarity: "unique" }), stack(1, 1, 11, "Iron Ingots", 40)] },
    },
  };
}
