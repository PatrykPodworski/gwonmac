//! Bounded, read-only copy of the current character's item containers and quest
//! log for the Inventory page and the developer item reader. It walks the bag
//! pointers and publishes each item's plain fields, modifiers and encoded
//! names, then each quest in the log.
//!
//! The item, bag and context offsets are the ones the certified Quick Item Move
//! transform uses, so the host requests this region only on a client where that
//! capability is certified. Fields that transform does not read (model id,
//! value, equipped mark, profession, other names) follow the GWCA Item layout
//! and stay unproved until a live dump confirms them.
//!
//! The quest log offsets follow the GWCA WorldContext layout and no certificate
//! proves them. They are used only while the two certified fields around them,
//! the party effects and the hero flags, are at their expected offsets.
//!
//! The appearance word names the body shape that armor pictures need. An
//! unreadable one is published as unknown and never withholds the items.
//!
//! The gold offsets follow the GWCA Inventory layout. An amount above the limit
//! of the game is published as unknown and never withholds the items.
//!
//! No game pointer is published. A name or modifier list that does not fit is
//! reported through `FLAG_INVENTORY_OVERFLOW`, never shortened silently.

use core::ptr::write_volatile;

use crate::abi::*;
use crate::character_list::character_traits;
use crate::memory::*;
use crate::play_region::current_character_key;
use crate::{resolve_game, GameState};

const PUBLISH_TICKS: u32 = 60;

const GAME_ITEMS: u32 = 0x40;
const ITEMS_ARRAY: u32 = 0xb8;
const ITEMS_ARRAY_SIZE: u32 = 0xc0;
const ITEMS_INVENTORY: u32 = 0xf8;
const INVENTORY_GOLD: u32 = 0x90;
const INVENTORY_GOLD_STORAGE: u32 = 0x94;
const MAX_GOLD: u32 = 100_000;
const MAX_GOLD_STORAGE: u32 = 1_000_000;
const BAG_BYTES: u32 = 0x28;
const BAG_ITEMS: u32 = 0x18;
const BAG_CAPACITY: u32 = 0x20;
const ITEM_BYTES: u32 = 0x54;
const MAX_BAG_CAPACITY: u32 = 256;
const MAX_MODIFIERS: u32 = 64;
const MAX_NAME_UNITS: u32 = 512;

const WORLD_PARTY_EFFECTS: u32 = 0x508;
const WORLD_ACTIVE_QUEST: u32 = 0x528;
const WORLD_QUEST_LOG: u32 = 0x52c;
const WORLD_HERO_FLAGS: u32 = 0x584;
const QUEST_BYTES: u32 = 0x34;
const MAX_QUEST_LOG: u32 = 1_024;

const CHECK_BAG: u32 = 1 << 0;
const CHECK_SLOT: u32 = 1 << 1;
const CHECK_ITEM_ARRAY: u32 = 1 << 2;
const CHECK_CUSTOMIZED: u32 = 1 << 3;

const HEADER_WORDS: u32 = 18;
const BAG_WORDS: u32 = 5;
const ITEM_WORDS: u32 = 16;
const QUEST_WORDS: u32 = 11;
const BAGS_AT: u32 = HEADER_WORDS;
const ITEMS_AT: u32 = BAGS_AT + INVENTORY_BAGS * BAG_WORDS;
const QUESTS_AT: u32 = ITEMS_AT + INVENTORY_ITEMS * ITEM_WORDS;
const POOL_AT: u32 = QUESTS_AT + INVENTORY_QUESTS * QUEST_WORDS;

const _: [(); INVENTORY_BYTES as usize] = [(); ((POOL_AT + INVENTORY_POOL_WORDS) * 4) as usize];

static mut POINTER: u32 = 0;
static mut SEQUENCE: u32 = 0;

#[derive(Clone, Copy)]
struct Summary {
    flags: u32,
    map_id: u32,
    instance_type: u32,
    key: u64,
    items: u32,
    pool: u32,
    array_size: u32,
    rejected: u32,
    quests: u32,
    active_quest: u32,
    appearance: u32,
    gold: u32,
    gold_storage: u32,
}

const EMPTY: Summary = Summary {
    flags: 0,
    map_id: 0,
    instance_type: 0,
    key: 0,
    items: 0,
    pool: 0,
    array_size: 0,
    rejected: 0,
    quests: 0,
    active_quest: 0,
    appearance: 0,
    gold: 0,
    gold_storage: 0,
};

/// Writes one word of the region. Every caller passes an index below
/// `INVENTORY_BYTES / 4`, and `companion_init` validated the whole region.
unsafe fn put(word: u32, value: u32) {
    if word < INVENTORY_BYTES / 4 {
        unsafe { write_volatile((POINTER + word * 4) as *mut u32, value) };
    }
}

unsafe fn field(base: u32, at: u32) -> Option<u32> {
    unsafe { read_u32(offset(base, at)?) }
}

/// Appends a modifier list. Returns `offset << 16 | count`.
unsafe fn copy_modifiers(summary: &mut Summary, item: u32) -> Option<u32> {
    let buffer = unsafe { field(item, 0x10) }?;
    let count = unsafe { field(item, 0x14) }?;
    if count == 0 || buffer == 0 {
        return Some(0);
    }
    if count > MAX_MODIFIERS || summary.pool + count > INVENTORY_POOL_WORDS {
        summary.flags |= FLAG_INVENTORY_OVERFLOW;
        return Some(0);
    }
    let start = summary.pool;
    for index in 0..count {
        let value = unsafe { read_u32(indexed(buffer, index, 4)?) }?;
        unsafe { put(POOL_AT + start + index, value) };
    }
    summary.pool += count;
    Some(start << 16 | count)
}

/// Appends a zero-terminated encoded string, two units per word.
/// Returns `offset << 16 | units`.
unsafe fn copy_name(summary: &mut Summary, item: u32, at: u32) -> Option<u32> {
    let text = unsafe { field(item, at) }?;
    if text == 0 {
        return Some(0);
    }
    let start = summary.pool;
    let mut pending = 0;
    let mut units = 0;
    loop {
        let unit = unsafe { read_u16(indexed(text, units, 2)?) }? as u32;
        if unit == 0 {
            break;
        }
        if units >= MAX_NAME_UNITS || start + units / 2 >= INVENTORY_POOL_WORDS {
            summary.flags |= FLAG_INVENTORY_OVERFLOW;
            return Some(0);
        }
        if units & 1 == 0 {
            pending = unit;
        } else {
            pending |= unit << 16;
        }
        unsafe { put(POOL_AT + start + units / 2, pending) };
        units += 1;
    }
    summary.pool += (units + 1) / 2;
    Some(start << 16 | units)
}

unsafe fn copy_item(
    summary: &mut Summary,
    array: u32,
    bag: u32,
    bag_index: u32,
    slot: u32,
    item: u32,
) -> Option<()> {
    let id = unsafe { field(item, 0) }?;
    let mut checks = 0;
    if unsafe { field(item, 0x0c) }? == bag {
        checks |= CHECK_BAG;
    }
    if unsafe { field(item, 0x50) }? & 0xff == slot {
        checks |= CHECK_SLOT;
    }
    if id < summary.array_size && unsafe { read_u32(indexed(array, id, 4)?) } == Some(item) {
        checks |= CHECK_ITEM_ARRAY;
    }
    if unsafe { field(item, 0x18) }? != 0 {
        checks |= CHECK_CUSTOMIZED;
    }
    let words = [
        id,
        bag_index << 16 | slot,
        checks,
        unsafe { field(item, 0x1c) }?,
        unsafe { field(item, 0x20) }?,
        unsafe { field(item, 0x24) }?,
        unsafe { field(item, 0x28) }?,
        unsafe { field(item, 0x2c) }?,
        unsafe { field(item, 0x4c) }?,
        unsafe { field(item, 0x48) }?,
        unsafe { copy_modifiers(summary, item) }?,
        unsafe { copy_name(summary, item, 0x34) }?,
        unsafe { copy_name(summary, item, 0x38) }?,
        unsafe { copy_name(summary, item, 0x3c) }?,
        unsafe { copy_name(summary, item, 0x30) }?,
        unsafe { field(item, 0x50) }?,
    ];
    let row = ITEMS_AT + summary.items * ITEM_WORDS;
    for (index, word) in words.iter().enumerate() {
        unsafe { put(row + index as u32, *word) };
    }
    summary.items += 1;
    Some(())
}

unsafe fn copy_bag(summary: &mut Summary, array: u32, inventory: u32, bag_index: u32) -> Option<()> {
    let row = BAGS_AT + bag_index * BAG_WORDS;
    let slot = indexed(inventory, bag_index, 4)?;
    if unsafe { read_u32(slot) }? == 0 {
        return Some(());
    }
    let bag = unsafe { pointer(slot, BAG_BYTES) }?;
    let capacity = unsafe { field(bag, BAG_CAPACITY) }?;
    // A stored type of zero is distinguishable from an absent bag by bit 31.
    unsafe {
        put(row, 1 << 31 | field(bag, 0)? & 0xffff);
        put(row + 1, field(bag, 0x04)?);
        put(row + 2, field(bag, 0x0c)?);
        put(row + 3, field(bag, 0x10)?);
        put(row + 4, capacity);
    }
    if capacity == 0 {
        return Some(());
    }
    if capacity > MAX_BAG_CAPACITY {
        return None;
    }
    let slots = unsafe { pointer(offset(bag, BAG_ITEMS)?, checked_mul(capacity, 4)?) }?;
    for index in 0..capacity {
        let at = indexed(slots, index, 4)?;
        if unsafe { read_u32(at) }? == 0 {
            continue;
        }
        if summary.items >= INVENTORY_ITEMS {
            summary.flags |= FLAG_INVENTORY_OVERFLOW;
            return Some(());
        }
        let copied = unsafe { pointer(at, ITEM_BYTES) }.and_then(|item| unsafe {
            copy_item(summary, array, bag, bag_index, index, item)
        });
        if copied.is_none() {
            summary.rejected += 1;
        }
    }
    Some(())
}

/// Copies the quest log. `None` leaves the log unread, never partly read.
unsafe fn copy_quests(summary: &mut Summary, layout: Layout, game: u32) -> Option<()> {
    if layout.world_context == 0
        || layout.world_party_effects != WORLD_PARTY_EFFECTS
        || layout.world_hero_flags != WORLD_HERO_FLAGS
    {
        return None;
    }
    let world = unsafe { pointer(offset(game, layout.world_context)?, WORLD_HERO_FLAGS) }?;
    let active = unsafe { field(world, WORLD_ACTIVE_QUEST) }?;
    let size = unsafe { field(world, WORLD_QUEST_LOG + 8) }?;
    if size > MAX_QUEST_LOG {
        return None;
    }
    let count = size.min(INVENTORY_QUESTS);
    if count != 0 {
        let log = unsafe { pointer(offset(world, WORLD_QUEST_LOG)?, checked_mul(size, QUEST_BYTES)?) }?;
        for index in 0..count {
            let quest = indexed(log, index, QUEST_BYTES)?;
            let id = unsafe { field(quest, 0) }?;
            if id == 0 || id > 0xffff {
                return None;
            }
            let words = [
                id,
                unsafe { field(quest, 0x04) }?,
                unsafe { field(quest, 0x14) }?,
                unsafe { field(quest, 0x28) }?,
                unsafe { field(quest, 0x18) }?,
                unsafe { field(quest, 0x1c) }?,
                unsafe { copy_name(summary, quest, 0x08) }?,
                unsafe { copy_name(summary, quest, 0x0c) }?,
                unsafe { copy_name(summary, quest, 0x10) }?,
                unsafe { copy_name(summary, quest, 0x2c) }?,
                unsafe { copy_name(summary, quest, 0x30) }?,
            ];
            for (word, value) in words.iter().enumerate() {
                unsafe { put(QUESTS_AT + index * QUEST_WORDS + word as u32, *value) };
            }
        }
    }
    if size > count {
        summary.flags |= FLAG_INVENTORY_OVERFLOW;
    }
    summary.flags |= FLAG_INVENTORY_QUESTS;
    summary.quests = count;
    summary.active_quest = active;
    Some(())
}

unsafe fn collect(layout: Layout) -> Summary {
    let (game, map_id, instance_type, pre_searing) = match unsafe { resolve_game(layout) } {
        GameState::Ready {
            game, map_id, instance_type, pre_searing, play_region: PLAY_REGION_PVE, ..
        } => (game, map_id, instance_type, pre_searing),
        GameState::Loading => return Summary { flags: FLAG_INVENTORY_LOADING, ..EMPTY },
        GameState::Ready { .. } | GameState::Unavailable => return EMPTY,
    };
    let Some(key) = (unsafe { current_character_key(layout, game) }) else {
        return EMPTY;
    };
    let Some(items) = offset(game, GAME_ITEMS)
        .and_then(|at| unsafe { pointer(at, ITEMS_INVENTORY + 4) })
    else {
        return EMPTY;
    };
    let Some(inventory) = offset(items, ITEMS_INVENTORY)
        .and_then(|at| unsafe { pointer(at, INVENTORY_BAGS * 4) })
    else {
        return EMPTY;
    };
    let (Some(array), Some(array_size)) =
        (unsafe { field(items, ITEMS_ARRAY) }, unsafe { field(items, ITEMS_ARRAY_SIZE) })
    else {
        return EMPTY;
    };
    let mut summary = Summary {
        flags: FLAG_INVENTORY_READY | if pre_searing { FLAG_INVENTORY_PRE_SEARING } else { 0 },
        map_id,
        instance_type,
        key,
        array_size,
        ..EMPTY
    };
    // Index 0 is the client's "no bag" entry.
    for bag_index in 1..INVENTORY_BAGS {
        if unsafe { copy_bag(&mut summary, array, inventory, bag_index) }.is_none() {
            summary.rejected += 1;
        }
    }
    let _ = unsafe { copy_quests(&mut summary, layout, game) };
    if let Some(traits) = unsafe { character_traits(layout, key) } {
        summary.flags |= FLAG_INVENTORY_APPEARANCE
            | if traits.melandrus_accord { FLAG_INVENTORY_ACCORD } else { 0 };
        summary.appearance = traits.appearance;
    }
    if let (Some(gold), Some(gold_storage)) =
        (unsafe { field(inventory, INVENTORY_GOLD) }, unsafe { field(inventory, INVENTORY_GOLD_STORAGE) })
    {
        if gold <= MAX_GOLD && gold_storage <= MAX_GOLD_STORAGE {
            summary.flags |= FLAG_INVENTORY_GOLD;
            summary.gold = gold;
            summary.gold_storage = gold_storage;
        }
    }
    summary
}

/// One complete publication. The odd sequence brackets the walk because the
/// rows are written straight into the region.
unsafe fn publish(layout: Option<Layout>) {
    let next = unsafe { SEQUENCE }.wrapping_add(2) & !1;
    unsafe {
        put(2, next.wrapping_sub(1));
        for bag in 0..INVENTORY_BAGS * BAG_WORDS {
            put(BAGS_AT + bag, 0);
        }
        let summary = match layout {
            Some(layout) => collect(layout),
            None => EMPTY,
        };
        put(0, INVENTORY_MAGIC);
        put(1, INVENTORY_ABI);
        put(3, summary.flags);
        put(4, INVENTORY_BYTES);
        put(5, summary.map_id);
        put(6, summary.instance_type);
        put(7, summary.key as u32);
        put(8, (summary.key >> 32) as u32);
        put(9, summary.items);
        put(10, summary.pool);
        put(11, summary.array_size);
        put(12, summary.rejected);
        put(13, summary.quests);
        put(14, summary.active_quest);
        put(15, summary.appearance);
        put(16, summary.gold);
        put(17, summary.gold_storage);
        put(2, next);
        SEQUENCE = next;
    }
}

pub(crate) unsafe fn initialize(pointer: u32) {
    unsafe {
        POINTER = pointer;
        SEQUENCE = 0;
        for word in 0..INVENTORY_BYTES / 4 {
            put(word, 0);
        }
        publish(None);
    }
}

pub(crate) unsafe fn tick(layout: Layout, tick: u32) {
    if tick % PUBLISH_TICKS == 0 {
        unsafe { publish(Some(layout)) };
    }
}
