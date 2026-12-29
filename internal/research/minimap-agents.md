# Minimap agent observation

Status: offline research on branch `feat/minimap` for
[PatrykPodworski/gwonmac#8](https://github.com/PatrykPodworski/gwonmac/issues/8).
No live check has run. No production reader exists.

Question: can gwonmac publish nearby agents for a separate minimap, and tell
enemies, allies, NPCs, and dead agents apart?

## Verdict

| Question | Verdict | Remaining gate |
| --- | --- | --- |
| Enemy, ally, NPC, spirit or pet, minion | **Feasible** | Live comparison with name colors. |
| Dead or alive | **Feasible** | Live comparison after a kill and a resurrection. |
| Publishing cost | **Feasible** | Measure the production reader in a crowded outpost. |
| No stale agents | **Feasible by design** | Refusal tests and a live map change. |
| Hide the native Compass | **Open** | Prove a direction source that survives hiding. |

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

## Hiding the native Compass

GWToolbox++ hides the Compass frame with a native frame-visibility call. gwonmac
has no such command. A hidden Compass has these consequences here:

- The transform copies the camera direction from the native CompassMap update.
  If that update stops while the frame is hidden, the direction becomes stale.
- The Cartography and Compass-range controls are placed beside the Compass.
  They disappear when its frame is not visible.
- Compass terrain and ranges draw inside the Compass, so they disappear too.

## Next questions

1. Does the native CompassMap update continue while its frame is hidden? If it
   does not, find a certified camera direction that is independent of the
   Compass.
2. Which native call hides and restores the frame, and does the player's saved
   window layout stay unchanged?
3. Do the six allegiance values and the dead bit match the game in live play?
4. What is the largest number of living agents in a crowded outpost?
