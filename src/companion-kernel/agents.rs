//! Bounded publication of the agents around the current player, for the
//! minimap, of the quest markers, and of pings and drawings on the Compass. It
//! publishes positions, facing and certified state bits, never a name, a pointer or a health value.
//!
//! Agents are published only in PvE with a known player, so a loading screen
//! or a PvP map withdraws every one of them. A table header that contradicts
//! itself refuses the complete publication; one invalid record is skipped.

use core::ptr::{addr_of_mut, write_volatile};

use crate::abi::*;
use crate::memory::{checked_add, checked_mul, contains, indexed, offset, pointer, read_f32, read_u32};
use crate::{find_player_agent, finite_position, resolve_game, GameState};

static mut POINTER: u32 = 0;
static mut SEQUENCE: u32 = 0;

const LIVING_AGENT_TYPE: u32 = 0xdb;
const ITEM_AGENT_TYPE: u32 = 0x400;
const GADGET_AGENT_TYPE: u32 = 0x200;
const STATUS_DEAD: u32 = 0x10;
const TRAIT_QUEST: u32 = 0x2;
const TRAIT_BOSS: u32 = 0x400;
/// GWToolbox++ darkens an enemy at or below this share of its health.
const HURT_HEALTH: f32 = 0.9;
/// Creature numbers of the spirits whose area GWToolbox++ draws by default:
/// Edge of Extinction, Quickening Zephyr and Winnowing.
const AREA_SPIRITS: [u32; 3] = [2_927, 2_937, 2_926];

/// One class record of a non-player character, and the tag of its number.
const CLASS_BYTES: u32 = 0x30;
const CLASS_FLAGS: u32 = 0x10;
const CLASS_PROFESSION: u32 = 0x14;
const CLASS_TAG: u32 = 0x2000_0000;
/// The game's own target filter refuses an agent of such a class.
const CLASS_HIDDEN: u32 = 0x1_0000;
const PROFESSIONS: u32 = 10;

/// One quest-log record. The proved "set active quest" function searches the
/// log with this stride and tests both marker coordinates for infinity.
const QUEST_BYTES: u32 = 0x34;
const QUEST_MARKER: u32 = 0x18;
const MAX_QUESTS: u32 = 1_024;

/// UI messages of the two proved senders. A drawing carries its player,
/// session, point count and point list; a ping carries one point and a color.
const COMPASS_DRAW: u32 = 0x1000_009e;
const COMPASS_PING: u32 = 0x1000_009f;

unsafe fn snapshot() -> *mut AgentSnapshot {
    unsafe { POINTER as *mut AgentSnapshot }
}

struct Table {
    buffer: u32,
    size: u32,
    /// Bytes every record needs for the furthest certified field.
    record_bytes: u32,
    classes: u32,
    class_count: u32,
}

unsafe fn table(layout: Layout, game: u32) -> Option<Table> {
    if layout.agent_status == 0
        || layout.agent_login_number == 0
        || layout.agent_allegiance == 0
        || layout.agent_facing == 0
        || layout.agent_health == 0
        || layout.agent_traits == 0
        || layout.agent_profession == 0
        || layout.world_npcs == 0
    {
        return None;
    }
    let buffer = unsafe { read_u32(layout.agent_array) }?;
    let capacity = offset(layout.agent_array, 4).and_then(|at| unsafe { read_u32(at) })?;
    let size = offset(layout.agent_array, 8).and_then(|at| unsafe { read_u32(at) })?;
    if size == 0 || size > capacity || capacity > 4_096 || !contains(buffer, checked_mul(size, 4)?) {
        return None;
    }
    let furthest = [
        layout.agent_id,
        layout.agent_x,
        layout.agent_y,
        layout.agent_type,
        layout.agent_status,
        layout.agent_login_number,
        layout.agent_allegiance & !3,
        checked_add(layout.agent_facing, 4)?,
        layout.agent_health,
        layout.agent_traits,
        layout.agent_player_number & !3,
        layout.agent_profession & !3,
    ]
    .into_iter()
    .max()?;
    let (classes, class_count) = unsafe { class_table(layout, game) }.unwrap_or((0, 0));
    Some(Table { buffer, size, record_bytes: checked_add(furthest, 4)?, classes, class_count })
}

unsafe fn class_table(layout: Layout, game: u32) -> Option<(u32, u32)> {
    let world = offset(game, layout.world_context)
        .and_then(|at| unsafe { pointer(at, checked_add(layout.world_npcs, 12)?) })?;
    let classes = unsafe { read_u32(offset(world, layout.world_npcs)?) }?;
    let count = unsafe { read_u32(offset(world, checked_add(layout.world_npcs, 8)?)?) }?;
    (classes != 0 && contains(classes, checked_mul(count, CLASS_BYTES)?)).then_some((classes, count))
}

/// The flags and the profession of a character class; zeros when it is unknown.
unsafe fn class_of(table: &Table, class: u32) -> (u32, u32) {
    let index = class ^ CLASS_TAG;
    if index >= table.class_count {
        return (0, 0);
    }
    let word = |field: u32| indexed(table.classes, index, CLASS_BYTES)
        .and_then(|record| offset(record, field))
        .and_then(|at| unsafe { read_u32(at) })
        .unwrap_or(0);
    (word(CLASS_FLAGS), word(CLASS_PROFESSION))
}

unsafe fn read_agent(layout: Layout, table: &Table, id: u32) -> Option<AgentRecord> {
    let address = indexed(table.buffer, id, 4).and_then(|at| unsafe { pointer(at, table.record_bytes) })?;
    let word = |field: u32| offset(address, field).and_then(|at| unsafe { read_u32(at) });
    let float = |field: u32| offset(address, field).and_then(|at| unsafe { read_f32(at) });
    if word(layout.agent_id)? != id {
        return None;
    }
    let x = float(layout.agent_x)?;
    let y = float(layout.agent_y)?;
    let facing = [float(layout.agent_facing)?, float(checked_add(layout.agent_facing, 4)?)?];
    if !finite_position(x) || !finite_position(y) || !facing.iter().all(|part| (-1.01..=1.01).contains(part)) {
        return None;
    }
    let mut model = 0;
    let state = match word(layout.agent_type)? {
        // Only a living record has the fields below.
        LIVING_AGENT_TYPE => {
            // The side is one byte. Its aligned word stays inside the proved record.
            let side = word(layout.agent_allegiance & !3)? >> ((layout.agent_allegiance & 3) * 8) & 0xff;
            if !(1..=6).contains(&side) {
                return None;
            }
            let traits = word(layout.agent_traits)?;
            let player = word(layout.agent_login_number)? != 0;
            let bit = |set: bool, value: u32| if set { value } else { 0 };
            let class = word(layout.agent_player_number & !3)?;
            let creature = class & 0xffff;
            let (class_flags, class_profession) = if player { (0, 0) } else { unsafe { class_of(table, class) } };
            if class_flags & CLASS_HIDDEN != 0 {
                return None;
            }
            if !player {
                model = creature;
            }
            let own = word(layout.agent_profession & !3)? >> ((layout.agent_profession & 3) * 8) & 0xff;
            let profession = if own != 0 { own } else { class_profession };
            let spirit = AREA_SPIRITS.iter().position(|known| !player && *known == creature);
            side | bit(word(layout.agent_status)? & STATUS_DEAD != 0, AGENT_DEAD)
                | bit(player, AGENT_PLAYER)
                | bit(traits & TRAIT_BOSS != 0, AGENT_BOSS)
                | bit(traits & TRAIT_QUEST != 0, AGENT_QUEST)
                | bit(float(layout.agent_health)? <= HURT_HEALTH, AGENT_HURT)
                | spirit.map_or(0, |index| (index as u32 + 1) << AGENT_SPIRIT_SHIFT)
                | if profession <= PROFESSIONS { profession << AGENT_PROFESSION_SHIFT } else { 0 }
        },
        ITEM_AGENT_TYPE => AGENT_ITEM,
        GADGET_AGENT_TYPE => AGENT_GADGET,
        _ => return None,
    };
    Some(AgentRecord { id, state, x, y, facing, model })
}

/// The quest log: the active quest's number, the records and their count.
unsafe fn quest_log(layout: Layout, game: u32) -> Option<(u32, u32, u32)> {
    if layout.world_context == 0 || layout.world_active_quest == 0 || layout.world_quest_log == 0 {
        return None;
    }
    let required = checked_add(layout.world_quest_log.max(layout.world_active_quest), 12)?;
    let world = offset(game, layout.world_context).and_then(|at| unsafe { pointer(at, required) })?;
    let active = unsafe { read_u32(offset(world, layout.world_active_quest)?) }?;
    let log = offset(world, layout.world_quest_log)?;
    let size = unsafe { read_u32(offset(log, 8)?) }?;
    if size == 0 || size > MAX_QUESTS {
        return None;
    }
    Some((active, unsafe { pointer(log, checked_mul(size, QUEST_BYTES)?) }?, size))
}

/// A quest's number and marker. An infinite coordinate means the quest has no
/// place on this map.
unsafe fn read_quest(records: u32, index: u32) -> Option<(u32, [f32; 2])> {
    let quest = indexed(records, index, QUEST_BYTES)?;
    let marker = offset(quest, QUEST_MARKER)?;
    let x = unsafe { read_f32(marker) }?;
    let y = unsafe { read_f32(offset(marker, 4)?) }?;
    if !finite_position(x) || !finite_position(y) {
        return None;
    }
    Some((unsafe { read_u32(quest) }?, [x, y]))
}

struct Source {
    layout: Layout,
    table: Table,
    player: AgentRecord,
    quests: Option<(u32, u32, u32)>,
}

/// Writes one complete publication. The odd sequence brackets the records as
/// well as the header, so a reader never pairs old records with a new count.
unsafe fn publish(flags: u32, map_id: u32, source: Option<Source>) {
    let next = unsafe { SEQUENCE }.wrapping_add(2) & !1;
    let target = unsafe { snapshot() };
    unsafe { write_volatile(addr_of_mut!((*target).sequence), next.wrapping_sub(1)) };
    let mut flags = flags;
    let mut count = 0;
    let mut position = (0.0, 0.0);
    let mut marker = [0.0, 0.0];
    let mut quest_count = 0;
    let mut player_state = 0;
    let mut facing = [0.0, 0.0];
    if let Some(Source { layout, table, player, quests }) = source {
        let (active, records, size) = quests.unwrap_or((0, 0, 0));
        for index in 0..size {
            let Some((id, place)) = (unsafe { read_quest(records, index) }) else { continue };
            if id == active {
                flags |= FLAG_AGENTS_OBJECTIVE;
                marker = place;
            } else if quest_count < QUEST_RECORDS {
                unsafe { write_volatile(addr_of_mut!((*target).quests[quest_count]), place) };
                quest_count += 1;
            }
        }
        position = (player.x, player.y);
        player_state = player.state;
        facing = player.facing;
        // Characters come first, so a pile of items cannot push out an enemy.
        for living in [true, false] {
            for id in 1..table.size {
                if id == player.id {
                    continue;
                }
                let Some(agent) = (unsafe { read_agent(layout, &table, id) }) else { continue };
                if (agent.state & 0xff < AGENT_ITEM) != living {
                    continue;
                }
                if count >= AGENT_RECORDS {
                    flags |= FLAG_AGENTS_TRUNCATED;
                    break;
                }
                unsafe { write_volatile(addr_of_mut!((*target).agents[count]), agent) };
                count += 1;
            }
        }
    }
    unsafe {
        write_volatile(addr_of_mut!((*target).magic), AGENT_MAGIC);
        write_volatile(addr_of_mut!((*target).abi_and_size), AGENT_ABI_AND_SIZE);
        write_volatile(addr_of_mut!((*target).flags), flags);
        write_volatile(addr_of_mut!((*target).map_id), map_id);
        write_volatile(addr_of_mut!((*target).count), count as u32);
        write_volatile(addr_of_mut!((*target).player_x), position.0);
        write_volatile(addr_of_mut!((*target).player_y), position.1);
        write_volatile(addr_of_mut!((*target).objective_x), marker[0]);
        write_volatile(addr_of_mut!((*target).objective_y), marker[1]);
        write_volatile(addr_of_mut!((*target).player_state), player_state);
        write_volatile(addr_of_mut!((*target).quest_count), quest_count as u32);
        write_volatile(addr_of_mut!((*target).player_facing), facing);
        write_volatile(addr_of_mut!((*target).sequence), next);
        SEQUENCE = next;
    }
}

pub(crate) unsafe fn initialize(pointer: u32) {
    unsafe {
        POINTER = pointer;
        SEQUENCE = 0;
    }
    for index in 0..AGENT_BYTES / 4 {
        unsafe { write_volatile((pointer + index * 4) as *mut u32, 0) };
    }
    unsafe { publish(0, 0, None) };
}

/// Copies one ping or drawing before the game's message ends.
pub(crate) unsafe fn observe_ui(layout: Layout, message: u32, payload: u32) {
    if message != COMPASS_DRAW && message != COMPASS_PING {
        return;
    }
    if !matches!(unsafe { resolve_game(layout) }, GameState::Ready { play_region: PLAY_REGION_PVE, .. }) {
        return;
    }
    let _ = unsafe { copy_mark(message, payload) };
}

unsafe fn copy_mark(message: u32, payload: u32) -> Option<()> {
    let word = |index: u32| indexed(payload, index, 4).and_then(|at| unsafe { read_u32(at) });
    let (player, session, count, points) = if message == COMPASS_DRAW {
        (word(0)?, word(1)?, word(2)?, word(3)?)
    } else {
        (0, word(2)?, 1, payload)
    };
    if count == 0 || count > MARK_POINTS as u32 || (message == COMPASS_DRAW && player == 0)
        || points & 3 != 0 || !contains(points, checked_mul(count, 8)?)
    {
        return None;
    }
    let mut copied = [[0; 2]; MARK_POINTS];
    for (index, point) in copied.iter_mut().enumerate().take(count as usize) {
        let axis = |part: u32| indexed(points, index as u32 * 2 + part, 4).and_then(|at| unsafe { read_u32(at) });
        *point = [axis(0)?, axis(1)?];
    }
    let target = unsafe { snapshot() };
    let id = unsafe { (*target).mark_count }.wrapping_add(1).max(1);
    let next = unsafe { SEQUENCE }.wrapping_add(2) & !1;
    unsafe {
        let slot = addr_of_mut!((*target).marks[(id as usize - 1) % MARK_RECORDS]);
        write_volatile(addr_of_mut!((*target).sequence), next.wrapping_sub(1));
        write_volatile(addr_of_mut!((*slot).points), copied);
        write_volatile(addr_of_mut!((*slot).id), id);
        write_volatile(addr_of_mut!((*slot).player), player);
        write_volatile(addr_of_mut!((*slot).session), session);
        write_volatile(addr_of_mut!((*slot).count), count);
        write_volatile(addr_of_mut!((*target).mark_count), id);
        write_volatile(addr_of_mut!((*target).sequence), next);
        SEQUENCE = next;
    }
    Some(())
}

pub(crate) unsafe fn tick(layout: Layout) {
    let (game, map_id, player_number) = match unsafe { resolve_game(layout) } {
        GameState::Ready { game, map_id, player_number, play_region: PLAY_REGION_PVE, .. } => {
            (game, map_id, player_number)
        },
        GameState::Loading => return unsafe { publish(FLAG_AGENTS_LOADING, 0, None) },
        GameState::Ready { .. } | GameState::Unavailable => return unsafe { publish(0, 0, None) },
    };
    let source = unsafe { table(layout, game) }.and_then(|table| {
        let id = unsafe { find_player_agent(layout, player_number) }?;
        let player = unsafe { read_agent(layout, &table, id) }?;
        Some(Source { layout, table, player, quests: unsafe { quest_log(layout, game) } })
    });
    match source {
        Some(source) => unsafe { publish(FLAG_AGENTS_READY, map_id, Some(source)) },
        None => unsafe { publish(0, 0, None) },
    }
}
