# Minimap agent observation

Status: offline research and one live session on branch `feat/minimap` for
[PatrykPodworski/gwonmac#8](https://github.com/PatrykPodworski/gwonmac/issues/8).
The live session ran on 29 December 2026. No production reader exists.

Question: can gwonmac publish nearby agents for a separate minimap, and tell
enemies, allies, NPCs, and dead agents apart?

## Verdict

| Question | Verdict | Remaining gate |
| --- | --- | --- |
| Enemy, ally, NPC, spirit or pet, minion | **Supported live** | Observe values 2 and 4. |
| Dead or alive | **Supported live** | Observe a resurrection. |
| Publishing cost | **Feasible** | Measure the production reader in a crowded outpost. |
| No stale agents | **Feasible by design** | Refusal tests and a live map change. |
| Direction with a hidden Compass | **Supported live** | Repeat with the production command. |
| Hide the native Compass | **Built, not run live** | Confirm the window number and the return of the Compass. |

## Input and sources

- Client SHA-256: `b19f16fd415b2bdef6701921921ef3c7eaf40ca03b95385d4ac2ba8624dead98`.
- Reference layout: GWCA `Agent.h` from the GWToolbox++ `master` branch,
  fetched on 29 December 2026. It supplied the hypotheses only.
- Function numbers below are search aids for this input. They are not identity.

## Agent fields

The certified layout already has the agent identifier, position, type, and
player number. All five offsets agree with GWCA. The current client also
supports these fields:

| Offset | Width | Meaning | Evidence in this client |
| --- | --- | --- | --- |
| `0x1b5` | byte | Allegiance, 1 to 6 | Nine functions use it. A filter (`8344`) tests each value from 1 to 6. |
| `0x13c` | u32 | Status. Bit `0x10` is dead | `8329` compares it in an assertion that names `CHAR_STATUS_DEAD` (`AvChar.cpp`). |
| `0x184` | u32 | Login number, zero for a non-player | `8161` uses it to select player name colors. |

Function `8161` selects a name color. It returns grey for a dead agent, red
(`#FF0000`) for allegiance 3, and yellow-green (`#A0FF00`) for allegiance 6.
Other values are green (`#00FF00`) before the player rules apply. This agrees
with the GWCA names: 1 ally, 2 neutral, 3 enemy, 4 spirit or pet, 5 minion,
6 NPC or minipet. This client alone does not separate the meanings of 1, 2, 4,
and 5.

The accessor `8570` returns allegiance. It returns 7 when the agent is absent.

## Limits and cost

A stand-in kernel read the agent table with bounds checks, a distance filter,
and 16 bytes for each published agent. The times are from synthetic data in
Node on an Apple silicon Mac, not from the game.

| Table slots | Living agents | Published | Median scan | 99th percentile |
| ---: | ---: | ---: | ---: | ---: |
| 256 | 60 | 60 | 0.25 µs | 0.29 µs |
| 1,024 | 200 | 200 | 0.91 µs | 1.19 µs |
| 4,096 | 256 | 256 | 3.31 µs | 8.56 µs |

Decoding 256 agents in JavaScript took about 4 µs. A scan on every frame is
practical. The proposed limit is 256 agents in a 4 KiB region. When more agents
qualify, publish the first 256 and set an explicit truncated flag. The largest
real agent count is not measured.

## Stale data

Reuse the companion snapshot rules: an odd sequence during a write, the map
identifier, and an empty result while `resolve_game` reports loading or
unavailable. Publish only for `PLAY_REGION_PVE`. Refuse the complete result
when the table header is invalid. Skip one agent when its record is invalid.

## Live session

The operator played. Each capture read the agent table twice, 1.5 seconds
apart, and saved a screenshot for comparison.

| State | Result |
| --- | --- |
| Crowded outpost | 346 slots, 102 living agents: 83 NPCs, 11 players, 8 other allies. The Compass showed the same kinds of dots. They were not matched one by one. |
| Explorable area, player alone | 1 player and 1 NPC. The screen showed the same. |
| Enemies in view | 4 enemies. The screen showed 4 red names. |
| After a kill, with 7 heroes | 7 allies, 4 dead enemies beside the player, 3 minions, 5 living enemies. One living enemy was a hostile spirit. |
| Compass hidden | The frame reported not visible. `cameraSequence` still advanced about 60 times each second. |
| Compass hidden, camera turned | The direction changed from 18 to 130 degrees. The player did not move. |

Other observations:

- A hostile spirit has allegiance 3, not 4.
- Three dead agents near the earlier fight had allegiance 6. Their origin is
  unknown. Do not derive the side of a dead agent from its allegiance.
- Four living enemies at 4,400 to 4,600 units were in the table, but no dot was
  visible on the Compass. Four enemies at 4,000 to 4,300 units did have dots.
  The drawing limit of the native Compass is not measured.
- The player hid the Compass in the game's interface settings. This is a player
  setting. It does not show which native call a command must use.

The session used a scratch reader. `pnpm recon:agents` did not start capturing.
It waits for `window.gwCompanionState`, but the `cartography-probe` scenario
uses the `none` program, which does not publish that state.

## Facing, health, boss, and quest giver

GWCA supplied the hypotheses. These functions in the current client support them:

| Offset | Meaning | Evidence |
| --- | --- | --- |
| `0x50`, `0x54` | Cosine and sine of the facing | `8158` multiplies them with the velocity and selects one of eight run animations. |
| `0x134` | Health from 0 to 1 | `8566` copies it for display, clamped, and writes 0 for a dead agent. |
| `0x15c`, bit `0x400` | Boss | `8341` sets `0xc00`, then gives the model a colored glow. |
| `0x15c`, bit `0x2` | Quest giver | `8260` puts an icon above the agent, then sets the bit. `8261` clears both. |

| Character number `+0xf4`, tag `0x20000000` | Class of a non-player | `9135` finds the 0x30-byte class record at world context `+0x7fc`, count at `+0x804`. |
| Class `+0x10`, bit `0x10000` | Hidden | `8344`, the game's target filter, refuses such a character at once. |
| `0x10e`, class `+0x14` | Profession | `8241` reads the agent's byte, else the class record. |

Not confirmed live: each of these fields, the item type `0x400`, the gadget type
`0x200`, and the creature numbers 2926, 2927, and 2937 of the area spirits.

## Active quest

Function `9157` stores the active quest identifier, finds its record in the quest
log, and tests both marker coordinates for infinity. It proves these fields:

| Place | Meaning |
| --- | --- |
| World context `+0x528` | Active quest identifier |
| World context `+0x52c` | Quest log: buffer, capacity, size |
| Quest record, 0x34 bytes, `+0x18` and `+0x1c` | Marker X and Y. Infinity means no marker. |

One live read had the marker at (-23172, 17315) and the player at (9248, 12379).
The projected edge direction was (0.76, -0.65). The native Compass arrow was
measured at the same direction.

## Hiding the native Compass

GWToolbox++ hides the Compass with `SetWindowVisible(WindowID_Compass, false)`. In the
9e50 client this is function 10814 `(window, visible)`. It writes the visible bit of
the window preference, marks the preferences as changed, and sends UI message
0x10000144. An equal value changes nothing. The number 7 for the Compass comes from
GWCA `UIMgr.h`; it is not proved in the client. The live check must confirm it.

The game selects a manual target with function 7357 `(agent)`, which calls the selector 7329
`(manual, automatic)` with the current automatic target. The selector stops the game when
the agent is gone, so the command first asks function 8382 for the agent record.

A hidden Compass has these consequences here:

- The transform copies the camera direction from the native CompassMap update.
  In the live session this update continued while the frame was hidden.
- The Cartography and Compass-range controls are placed beside the Compass.
  They disappear when its frame is not visible.
- Compass terrain and ranges draw inside the Compass, so they disappear too.

- The hero flag buttons belong to the Compass window. They also disappear.

## Pings and drawings

The game announces a drawing with UI message 0x1000009e `(player, session, count, points)` and
its own ping with 0x1000009f `(point, color, muted)`. Functions 9002 and 9003 send them. One step
of a point is 96 world units in GWToolbox++; the live check must confirm this scale. A drawing with
one point in a new session is a ping. A call on an agent is a packet without a UI message, so it is
not covered.

## Next questions

1. Does the Compass keep its saved position after it is hidden and shown again?
2. Which agents have allegiance 2 and 4 in live play?
3. Does the dead bit clear after a resurrection?
4. Does any outpost exceed 256 living agents? The largest observed count is 102.
