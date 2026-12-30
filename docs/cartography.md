# Cartography

GWonMac has three independent native-map layers:

- **Cartography grid** draws Guild Wars' fixed 32×32 map-unit exploration cells
  only where exploration remains on the Mission Map and World Map. **Markers on
  Compass** includes the Compass
  only when explicitly enabled. It defaults to off, including existing profiles
  that do not yet have this preference.
- **Walkable terrain** shades the current instance's certified pathing geometry
  on the Compass and Mission Map while preserving the native map artwork.
- **Compass ranges** draws the standard Shout, Cast, Spirit, and Ext. Spirit
  distances around the player. The native Compass edge already represents
  Compass range, so the overlay does not repeat it. Choose distinct colors or
  a high-contrast monochrome treatment from the Compass menu or Maps settings.

The layers can be enabled separately. Cartographer, Synthwave, and Monochrome
styles are included. **Customize style** creates an editable copy of a built-in
style. **Terrain border thickness** is available beside the main controls for
both built-in and custom styles; 0 hides the border. Changing a built-in style
creates a custom copy automatically. Custom colors, line patterns, widths, and
cell markers can be copied and
imported as versioned text. Each color has a picker and a six-digit hex field.
Opacity and line width have a slider and a numeric field. Slider values preview
while dragging and save on release. Saved changes update every open game window
without a reload when Tools and Maps are active.

A Core launch installs no Maps or Compass native hooks, imports no Maps renderer
implementation, and exposes no Maps IPC. Tools mode installs the certified hooks;
its Maps switch then controls live activity. Turning Tools off stops activity
immediately; restart the application to load the Core client without those hooks.

Maps settings remain available when Tools are off. The page explains how to
enable Maps and whether an application restart is needed. An illustrative
preview shows the selected colors, border, and remaining markers without a game
session. Inspection outlines and Compass inspection options are disclosed
separately. **Use Cartographer defaults** selects the built-in style without
deleting custom styles. Deletion requires confirmation with the style name.

Failed saves remain visibly unsaved. **Retry** repeats the intended change;
**Revert** restores the confirmed settings. Other edits are blocked until
the player resolves the failure, preventing a stale whole-preset overwrite.

## One evidence pipeline

The client provides a continent-wide exploration bitmap. A compact GWToolbox++
mask estimates which cells can award exploration somewhere. These form an
independent continent partition:

```text
explored creditable = explored AND creditable
remaining estimate  = NOT explored AND creditable
```

The current instance adds exact, live evidence:

```text
actionable now = remaining estimate AND currently reachable
```

GWonMac remembers the revealable-cell mask for each visited map. It does not
store the number shown on the World Map. The current exploration bitmap always
recalculates that number.

For a grouped World Map number, evidence has this priority:

1. Use live current-map cells when that map overlaps the group.
2. Otherwise, use remembered visited-map cells when they overlap the group.
3. Otherwise, use the continent-wide estimate.

A proven zero hides the group. It does not fall back to a larger estimate. For
example, live map evidence can replace an estimated `12` with actionable `2`.
After both cells are explored, the number disappears. After travel or restart,
the remembered `2` remains the basis for the lighter non-current number.

The default visual language is:

- explored cells: no exploration artwork;
- hollow amber: an unexplored continent candidate;
- solid orange: confirmed actionable in the loaded instance; and
- no grey marker.

Continent progress remains visible if current pathing is unavailable. Missing
Compass or map-window projection hides only that surface. Amber is an estimate,
not proof that the current instance can reach a cell. Existing marker shapes and
colors distinguish live evidence from estimates; no permanent lattice or
explored-area tint covers the map.

## Map presentation

Guild Wars exposes separate native contexts for the close-up Mission Map and
the continent-scale World Map. GWonMac certifies each context independently.
Both surfaces consume the same continent state and global grid phase. A failure
on either map hides only that surface.

Continent progress and guidance cover Tyria, Pre-Searing, Cantha, and Elona.
The Battle Isles, Realm of Torment, dungeons, and other maps outside a campaign
world map keep the local walkable-terrain layer but hide global exploration
guidance. The compact control remains visible and explains this
limited mode when opened. Settings remain intact and apply again automatically
after travel to a fully supported area.

The World Map projection comes from a complete native event context.
Unrelated or incomplete events leave the last complete projection intact.
Each presentation read also checks the certified native display flag, which
clears before the close fade starts. Closing withdraws all World Map overlays;
reopening requires another complete projection. Mission Map and Compass
readings reject hidden frames and frames that are being destroyed.

At 18 pixels or more per cell, the map draws individual amber diamonds and
orange actionable markers. At 8–18 pixels it groups the global grid into 4×4
clusters. Below 8 pixels it uses 16×16 clusters. Cluster origins are fixed to
the global grid, so they do not jump during pan, resize, or travel. Unreadable
progress hides below the minimum safe scale. Large cached tiles use clusters
when individual markers exceed the drawing budget, so resizing does not erase
remaining guidance.

The detailed walkability veil is shown on the Compass and Mission Map. It
darkens the area outside walkable terrain while leaving the interior clear,
with the chosen boundary color. The continent-scale view keeps remaining
markers and clusters. Explored cells are clear on every map.

**Reveal range** selects Off, Normal 3×3, or Bird's Eye 7×7. Set it in Maps
settings or with **Reach** in the in-game Cartography panel. When it is on, the
Mission Map and World Map draw a reach guide:

- Each cell where the reveal square touches a remaining marker receives a tint.
  A stronger tint means that standing there reveals more remaining cells.
- A faint lattice inside the tinted area lets the player count cells.
- A thin outline in the lattice color marks the edge of the reach. Cells outside
  it reveal nothing and stay clear.

The guide disappears with the last marker in an area. At clustered zoom levels,
only the tint and outline remain. The Compass does not draw the guide; it shows
the range around the player instead. Cyan and magenta stay reserved for hover
inspection, so a thick range square always means a hover.

Hold Shift while hovering the map window to inspect the normal 3×3 reveal
range. Hold Option+Shift for Bird's Eye 7×7 inspection. A badge on the corner of the range
shows how many remaining cells standing in the hovered cell reveals. The diamond is the
default marker; custom styles can select corner brackets, crosses, stipple, or
hatching.

The Compass stays local and precise. It uses the same fixed grid, live terrain,
exploration, and actionable state, but does not draw continent clusters or the
continent tint. It works before the map window is opened.

Terrain, remaining markers, and ranges are composed inside their owning native
maps. Compass terrain and markers share a native Canvas texture; ranges have a
separate retained mesh. Mission and World Map bitmap quads draw after their
native background and before foreground icons. [Elite skills](elite-skills.md#map-markers)
markers use the same native owner and draw after these layers. Native matrices and clipping
control continuous motion and coverage by later panels and tooltips. The old
positioned browser drawing surfaces are removed. Menus and tooltips remain
application UI. Compass and Mission Map share the inverse-veil painter.

The Compass caches one nearby terrain texture. It repaints when the map, terrain
tile, style, opacity, or interface scale changes. Movement within a tile and
camera rotation update only native mesh coordinates. Optional Compass inspection
repaints when its selected player cell changes; it does not follow every subcell
movement in the CPU painter. The texture has a fixed
size limit, and its input buffer is released after the native copy.
The Canvas owns its mesh and model. The game can still hold that model in
its render queue after the Canvas closes, so the model is never freed or
written while it is queued: closing detaches it at once, and a later frame
frees it when the queue and graphics phase allow. A new Canvas waits for that
release and then retries. Each native update publishes the Compass camera and
rectangle first, because the host sizes the first terrain tile from them.
Missing native support or stale map identity hides Compass terrain without changing settings.
Stationary Compass geometry is reused; range geometry changes only with its
Canvas rectangle or artwork, not camera motion.

Client updates require one coherent surface certificate and memory layout. The
October layout is checked through current character, region, and observation
proofs before the transform selects its exact frame dispatchers and table slots.
The reachability kernel accepts that same layout identifier. Its offline tests
populate only the selected layout's globals and execute the compiled kernel.
A successful Enhancement proof does not prove these separate Maps boundaries.

Textures are published from the application's animation frame, outside the
client's own frame. The client can suspend while flushing its graphics queue.
Creating or retexturing a model can start another flush, which asserts
`m_queueFlushing == GR_QUEUES` in `GrDev.cpp`. Every publisher first checks the
certified current device and queue phase, including before its first upload.
A missing device or an active flush reports busy without changing native state.
The host keeps the current artwork and retries on a later frame.

Guild Wars asserts `m_renderRefCount == 0` in
`GrModel.cpp` when a retained model is retextured while its renderer still
holds it, and that assertion aborts the client. Every Compass and map publish
therefore reads the same native field first. While it is held, the publish
reports busy, changes nothing, and the current texture stays drawn; the next
frame publishes again. The guard's native lookup and field owner are part of
each transform's exact function proof.

Mission and World Map cache artwork in world coordinates, with a margin around
the visible rectangle. Small pans reuse it. Zoom moves it continuously through
the native camera; raster detail changes in eighth-octave steps. Textures are
bounded to 2048 pixels per edge. Hover and Shift inspection use independent
small textures, so moving the pointer does not rebuild terrain or remaining
markers. Closing a map withdraws its drawing. As on the Compass, a model that
is still in the render queue is retired, not freed: the next native callback
frees it once the queue lets go, and new uploads wait until then. A closed map
holds at most one such mesh and model. Graphics resets invalidate uploads, and
loader disposal frees
its detached canvases and listeners. Failed installation releases each resource
already acquired; one failed native withdrawal does not stop other cleanup.
The lifecycle reports a disposal failure once, clears ownership, and continues
renderer shutdown. Failure to load optional Maps code does not stop the game.
Missing native support hides that surface and skips its CPU painter. Compass
geometry remains available for a healthy Mission Map projection.

Exploration invalidation compares bitmap contents rather than the observation
sequence. Identical polls reuse the masks and artwork; real progress updates
at the existing model polling interval. Native presentation remains at the
game's frame rate. Cached textures trade bounded memory and slight raster
resampling during zoom for fewer CPU paints and GPU uploads.

Compass ranges also work without opening the Mission Map. Their radii are
1012, 1248, 2512, and 3500 Guild Wars units, projected from the certified
5000-unit Compass edge. Click the separate circular control beside the Compass
to open its menu. Use the menu to show or hide all ranges, choose individual
ranges, and preview each ring's opacity. Turning the master off preserves those
choices. Settings → Maps provides the same durable controls.

The Cartography and Compass-range controls form one centred stack. A lone
available control remains centred by itself. Both menus use the same size,
spacing, idle visibility, and outward-facing placement.

## Minimap

The minimap is a separate, optional PvE window on top of the game. It is off by
default. It shows characters, items, and gadgets around the player, walkable
ground, and the selected Compass ranges. It follows the look of the GWToolbox++
minimap. **Rotation** follows the camera or keeps north up. **Shape** is a circle or a
square. **Compass letters** shows N, E, S and W.
**Range** is the distance from the player to the edge, from 1,500 to 25,000 units.
**Mark size** changes all marks, from 50% to 300%.

The current target has a yellow border. The active quest has a star, or an arrow at
the edge when it is outside the range. **All quests** also marks the other quests of the log in dark green; it is
off by default. The minimap fades out in 0.2 seconds when the World Map opens, and fades in
in 0.3 seconds, together with the map, when it closes. The game marks the map as open only after its fade, so the
minimap starts at the first event of the new map window.

**Path to quest** draws the way from you to the objective. It is on by default. The
reachability kernel copies each way between two reachable trapezoids, so the path
obeys closed gates and bridges, and stops at travel doorways. The path search
runs in the minimap. It measures the way to the objective from every crossing between two trapezoids once,
again only when the objective, the map, or a gate changes. The line then follows the player
without a new search, and is pulled tight around the corners. A map of 6,317 trapezoids takes about 90 ms, in parts of 4 ms
for each frame. The kernel links every trapezoid on one side of a portal to every one on the other side;
a link between two that do not touch costs extra. The game reports the trapezoid of the player five times a second, so the
search checks it against the position. There is no line when the
nearest reachable ground is more than 1,500 units from the objective, for example because
it is on another map.

Scroll over the circle to zoom. The game does not receive that scroll. Hold
Shift and drag to look at other ground. The view returns when the player moves. Hold
Control and click to select the nearest character within 600 units of that place. A
locked minimap passes every other click to the game. **Adjust position and size** unlocks it:
drag to move, pull the corner to resize, then select the lock. The box keeps its distance from the nearest corner of the game window.

The companion kernel publishes at most 256 agents, characters first. Each has a
position, a facing, a kind, and state bits: dead, player, boss, quest giver, and
90% health or less. Three area spirits have a number. A character also has its profession, and a
non-player its creature number. The kernel skips a character that the game's own target filter hides.
It also publishes at most 32 markers of other quests, and the last 16 pings and drawing parts. It never publishes a name, a
health value, or a pointer. It publishes only in PvE with a known player. A map load, a PvP map, a
torn publication, or 500 ms without an update hides the minimap. The fields
are proved from thirteen official functions; a changed function withdraws only
`agentObservation`.

| Mark | Meaning |
| --- | --- |
| Orange, with a point | You, and the direction you look |
| Red, dark red | Enemy, enemy at 90% health or less |
| Large, in a profession color | Boss |
| Green, light green, star | Ally or player, other character, quest giver |
| Olive, small teal, blue | Spirit or pet, minion, neutral creature |
| Black, faint green | Dead enemy, dead friend |
| Small blue squares | Items and gadgets |
| Large colored circle | Edge of Extinction, Quickening Zephyr, or Winnowing |
| Orange arrow at the edge | North |

A pale disc of 1,012 units around you, as on the Compass, shows where enemies notice you. Characters are at
least 5 pixels in radius at the normal size. A ring of 5,000 units shows the Compass edge when the range is larger. A dead ally
as the target has a ring that shows which enemies can notice a resurrection.

**Skill ranges** adds purple marks for some skills of the player. With Heart of Shadow or
Viper's Defense on the skill bar, a ring of 360 units shows how far the skill moves the player, and a short line
shows the direction away from the target. While Shadow Walk or Shadow of Haste is active, a square
shows the place of return, with its earshot ring. The place is the last position before the effect
started. The skill bar comes from the party observation, and the effects from the player-effect
observation. The minimap turns the latter on for this.

Pings and drawings of the party on the Compass also show on the minimap. A ping is a red spot with a
growing ring for three seconds. A drawing is a white line for five seconds. A ping outside the range
stays at the edge. The kernel copies both from the game's own interface messages, so they also
arrive while the Compass is hidden. You cannot ping or draw on the minimap: show the Compass for that.

**Hide the game Compass** hides the native Compass while the minimap is on. It is on by
default. It uses the game's own window preference, the same one as in the interface
settings of the game. The Compass comes back when the minimap turns off or a PvP area
starts. If the game closes first, the Compass stays hidden: turn the minimap on
and off, or use the interface settings of the game. The camera direction still updates while the Compass is hidden. The
Compass ranges stay available on the minimap, but the round controls beside
the Compass disappear. Use Settings → Maps instead.

The two commands, select a target and hide or show the Compass, form the capability
`minimapActions`. They wait in the shared mailbox and run on the game thread. A select
runs only when the agent still exists. The renderer gives an agent number or a yes/no;
the window number is fixed in the transform. The commands need a known PvE area, except that the
Compass can always be shown again. Four exact official functions prove them; a changed
function withdraws only `minimapActions`, and the minimap continues without them.

The ground is one image for each map, drawn from the pathing trapezoids that the
reachability kernel copies. Slanted walls therefore have no steps.

`cartography-spike/minimap-scene.ts` owns the geometry,
`cartography-spike/minimap-ground.ts` owns the ground image,
`cartography-spike/minimap-route.ts` finds the path to the quest,
`cartography-spike/minimap-player-skills.ts` owns skill marks,
`cartography-spike/minimap-marks.ts` owns the age of pings and drawings,
`cartography-spike/minimap-world-map.ts` finds the start of the World Map's fade,
`cartography-spike/minimap-paint.ts` paints the scene,
`minimap-actions.ts` owns the two commands, and
`cartography-spike/minimap-overlay.ts` owns the window.

## Safety and lifecycle

Raw WASM addresses never reach the renderer. A generation mismatch, loading,
invalid scalar, excessive geometry, uncertain projection, or unsupported build
fails the dependent evidence layer closed. Travel withdraws stale orange and
terrain immediately without discarding a healthy continent snapshot.

An area without continent progress fails only that evidence layer closed with
the bounded `unsupported-area` reason. Certified local terrain can remain
available, but limited-area reachability cannot update visited-map knowledge.

Main stores visited-map knowledge atomically in
`cartography-map-knowledge.json`. The file contains global map geometry, not
account or character progress. Normal and Bird's Eye reveal modes stay
separate. Repeated visits only add proven cells. Corrupt data is quarantined,
and a different installed Guild Wars content generation or reachability kernel
starts an empty ledger.

## Evidence export

**Export Cartography Evidence** writes one strict report for the current
continent, an optional current-instance record, a deterministic color preview,
and `cartography-summary.txt`. The continent report remains exportable when the
kernel is unavailable. The summary labels amber as an estimate and includes the
exact current-instance failure reason.

Reports contain no account name, character name, route, chat, pointer, free
text, or raw memory. Use `pnpm cartography:validate`,
`pnpm cartography:compare`, and `pnpm cartography:merge` to inspect reports.
Merged evidence is review input and never becomes shipped truth automatically.

## Verification

The operator matrix and capture labels are in
[Live cartography certification](live-cartography-certification.md). Shipping
requires stable projection through movement, rotation, pan, zoom, map-window
move and resize, travel, loading, close/reopen, and context restoration.
