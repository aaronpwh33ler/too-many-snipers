# Too Many Snipers

A low-poly, web-based 1v1 sniper duel built on Three.js. Each round you get 30
seconds to find a hiding spot on your half of a big map — then everyone freezes,
and it becomes a patient hunt through the scope. First accurate shot wins the
round. First to 3 rounds (configurable up to 33) wins the match.

Play against a bot, or host a room and play a friend over WebSocket.

---

> **Map editor:** `/editor/` (parked: not linked from the menu for now) authors
> `tms-level-v1` files against the real engine. Committed maps live in
> [`public/maps/`](public/maps/); see [§9](#9-map-editor-and-level-files).

---

## Table of contents

1. [Run it](#1-run-it)
2. [Project layout](#2-project-layout)
3. [Game loop & rules](#3-game-loop--rules)
4. [The world: coordinates, terrain, and the height field](#4-the-world-coordinates-terrain-and-the-height-field)
5. [Props: the only real "level content"](#5-props-the-only-real-level-content)
6. [Collision, bullets, sightlines](#6-collision-bullets-sightlines)
7. [Exposure & line-of-sight — the "never truly hidden" rule](#7-exposure--line-of-sight--the-never-truly-hidden-rule)
8. [Enemies: the bot & the networked friend](#8-enemies-the-bot--the-networked-friend)
9. [Map editor and level files](#9-map-editor-and-level-files)
10. [Reference tables (constants, guns, colors, protocol)](#10-reference-tables)

---

## 1. Run it

**Easiest:** double-click `Play Too Many Snipers.command` — it starts the server
(if needed) and opens the game in your browser.

Or from a terminal:

```bash
npm install   # one time — installs `ws` for multiplayer
npm start     # then open http://localhost:8080
```

`Vs bot` works even without `npm install`, and on phones (touch controls appear
automatically). Friend matches work from any
host: with this server they use its WebSocket relay (needs `ws`); on static hosting
such as GitHub Pages the browsers connect directly over WebRTC, introduced by the
public PeerJS service.

⚠️ Do **not** open `public/index.html` directly (`file://`) — browsers block ES
modules that way. It must be served, hence the launcher.

The stack is intentionally tiny: a Node static-file server + a WebSocket relay,
and a browser client using a **vendored copy of Three.js r160**
(`public/lib/three.module.js`) so the game runs fully offline. No build step, no
bundler, no npm dependencies beyond `ws`.

---

## 2. Project layout

| File | Responsibility |
|---|---|
| `server.js` | Static file server + WebSocket room relay. A dumb pipe: it pairs two players by a 4-letter code and forwards JSON between them. Never touches game logic. |
| `public/index.html` | All HTML, CSS, HUD, menu, scope overlay, pose-wheel SVG. Import-map points `three` → the vendored module. |
| `public/js/main.js` | Menu wiring, loadout picker with a live 3D preview, host/join flow, game start. |
| `public/js/game.js` | **The game.** Phase state machine (hide → countdown → snipe → round end), first-person controls, shooting, glints, scope/breath, HUD, network glue. |
| `public/js/world.js` | **The battlefield.** Height grid, collision, sightlines, exposure, bullet tracing, level loading. |
| `public/js/maps/` | **The nine maps**, one file each, listed in menu order in `index.js`. A file holds everything about its map: light, weather, ground, landform and what stands where. |
| `public/js/terrain-gen.js` | Turns a map's landform into a height field with roads and far mountains; shared helpers (`shelves`, `terrace`). |
| `public/js/mapgen.js` | The kit a map's `dress` function builds with (`put`, `row`, `satellite`, `woodland`, `infill`, ...). Outputs level-file props. |
| `public/js/props-catalog.js`, `public/js/props/` | Every prop's builder and collision rules (`CATALOG`), grouped by setting: wild, ice, city, site, west, desert, town, yard. |
| `public/js/prop-kit.js`, `prop-models.js` | Geometry helpers and painted textures for props / the few modelled ones (trees, rocks). |
| `public/js/finish.js` | What a map lays over everything on it: snow or dust, rain-darkened stone, lamp light at night. |
| `public/js/scenery.js` | Visual only: lights, sky, water, grass, ground shader, instancing and level of detail. |
| `public/js/post.js`, `quality.js` | High-tier image pipeline and the Fast / High switch (see below). |
| `public/js/hud.js`, `public/ui.css` | HUD, compass, scope, touch controls; all interface styling. |
| `public/js/killcam.js` | After a kill: where the shot came from, and the bullet camera that ends a match. |
| `public/js/rigged.js` | Character and rifle GLBs, fetched on demand. |
| `public/editor/` | The map editor. |
| `tools/grade-backdrops.py` | Colour-grades renders of the maps into the menu's backdrops and cards (`public/assets/maps/`). |
| `tools/paint-grounds.py` | Paints the heath, sand and snow ground textures. |
| `tools/pose-icons.mjs` | Renders the white stance pictures in `public/assets/ui/` from the soldier model. |
| `tools/pack-gun.py` | Shrinks a rifle GLB's textures for the web: `in.glb public/assets/guns/sniper_<id>.glb`. |
| `tools/reskin.py` | Puts a new unrigged character onto an existing one's skeleton and clips: `old.glb new.glb out.glb`. |
| `tools/blender/` | Builds the pine, golden tree, log and their shared leaf sheet: `bake.py <dir> <card>` for each card, `atlas.py <dir> <nature.webp>`, `trees.py <dir>`. Needs `pip install bpy`. |
| `public/js/soldier.js` | Low-poly character mannequin + rifle models. Pose height reference table. Gun & color catalogs. |
| `public/js/bot.js` | The AI opponent: scan → detect → aim → fire, with difficulty presets. |
| `public/js/rng.js` | `mulberry32` seeded PRNG + value-noise `fbm`. The source of all determinism. |
| `public/js/net.js` | Two-player link: WebSocket relay or direct WebRTC. |
| `public/js/audio.js` | Recorded sounds from `public/assets/sfx/` (sources in its `CREDITS.txt`), placed in 3D with map echo and sound-travel delay. |
| `public/js/air.js` | Light shafts, mist, drifting leaves, snow, dust and rain (`air` in the map's file). Fades out through a scope. |
| `public/js/settings.js` | Volume and look speed, kept in the browser. |
| `public/lib/three.module.js` | Three.js r160, vendored. |

---

## 3. Game loop & rules

A **match** is a series of **rounds**; each round has four phases. State lives in
`Game` (`game.js`); phase timers count down in `update(dt)`.

| Phase | Duration | What happens |
|---|---|---|
| **hide** | 30 s (`HIDE_TIME`) | Both players move freely inside their own half, choose a pose, and **lock in** (`E`). A glowing fence marks the hide zone; a red compass marker points at the enemy half. The enemy is **invisible** — both hide simultaneously. You cannot lock in from an unfair spot (see §7). |
| **countdown** | 3 s (`COUNTDOWN`) | Both locked. Positions & poses frozen. Beeps. Against the bot, the engine guarantees its spot is visible from where *you* locked in. |
| **snipe** | up to 150 s (`SNIPE_TIME`) | The hunt. Without a mouse: hold Shift (or tap C) to scope, W/S to zoom, F to steady breath, Space to fire. With one: right-click to scope, scroll to zoom, Shift to steady, left-click to fire (bolt-action, ~2.6 s recycle). First accurate hit ends the round. If the timer expires with no hit → **stalemate**, no points. |
| **roundEnd** | 5 s (`ROUND_END_TIME`) | Winner/loser banner; the loser's position is revealed with a marker. Then either the next round starts or the match ends. |

**Win condition:** first player to `scoreToWin` round-wins takes the match
(`scoreToWin` ∈ {3, 5, 10, 33}, chosen in the menu; the host's choice is used in
multiplayer). A stalemate awards nobody and re-hides.

**Shooting model:**
- Hip-fire spread is `0.06` rad (wild); scoped spread is `0.002` rad (near-true).
- A ray from the camera hits the enemy only if the *first* non-penetrable thing
  it strikes is the enemy mannequin. Trees (`penetrable`) are skipped — bullets
  pass through them.
- Bolt-action recycle is `BOLT_TIME = 2.6 s`; you cannot fire again until it clears.

**Breath / sway:** while scoped the view sways on layered sines. Holding your breath
freezes the sway completely but drains a reserve over `BREATH_HOLD = 1.7 s`; empty
it and the reticle jerks, then breathes hard (`postJerk`) for 2 s. Reserve refills
over `BREATH_RECOVER = 5 s`.

**Glints:** your scope only glints while you are scoped in and holding your aim
within about 4 degrees (`GLINT_CONE`) of the other player, at most every
`GLINT_EVERY = 2.4 s`. The bot follows the same rule. Firing produces a bright
muzzle flash that gives your position away.

**Poses** (`stand` / `crouch` / `prone`) set eye and head heights and movement
speed. Prone is a tiny silhouette but often can't reach the minimum exposure a
legal hiding spot needs. Every hide phase starts standing.

---

## 4. The world: coordinates, terrain, and the height field

### Coordinate system

Standard Three.js right-handed axes:

- **X** — horizontal, across the map. The map is split at **`x = 0`**. Player A
  owns the negative-X half (`sideSign = -1`); Player B owns positive-X
  (`sideSign = +1`). Each half is one continuous slope facing the middle.
- **Y** — up (elevation). Ground height at any point is `getHeight(x, z)`.
- **Z** — depth, running the long axis of the map.

Characters **face `-Z` at yaw 0** (the camera convention). `sideSign` maps a
player to their half and to the enemy half (`-sideSign`).

### The `MAP` constants (`world.js`)

```js
export const MAP = {
  halfWidth: 150,   // playable X extent per side
  halfDepth: 205,   // playable Z extent
  hideMinX: 35,     // hide zone: near (inner) wall of the upper plateau
  hideMaxX: 110,    // hide zone: far (outer) wall
  hideDepth: 120,   // hide zone half-extent along Z
};
```

The **hide zone** (where you spawn, move, and lock in during the hide phase) is
the box `|x| ∈ [hideMinX, hideMaxX]`, `z ∈ [-hideDepth, hideDepth]`, on your
side. During hide, your feet are clamped to it. The fence is drawn around
exactly this box.

### The height grid

`getHeight(x, z)` samples one triangulated grid: 2 m cells across the arena,
stretching to the horizon. The mesh, feet, bullets and sightlines all read it, so
what you see is exactly what blocks you. It is built in order from:

1. **Landform** (`terrain-gen.js`): a per-biome profile that climbs away from a
   meandering river, plus mountains outside the arena.
2. **Sculpting**: the level file's `heightOffsets`, if any.
3. **Levelled pads** under buildings, containers and other big rigid props.

`gen` picks the landform version. Levels without a `gen` field predate version 2
and keep the original smooth slope, so their props stay where they were placed.
**If you change a gen 2 profile, bump `GEN` and keep the old one**, or saved maps shift.

### Graphics tiers

*High* (desktop default) uses physically based materials with normal and roughness
maps derived from the painted textures (`reliefOf`), sky reflections, planar water
reflections, caustics, puddles and leaf translucency. `post.js` then adds ambient
occlusion, height mist, light shafts and bloom before ACES tone mapping. *Fast* (phone
default) keeps the matte materials and tone maps straight to the screen. If frame rate
drops, a match lowers resolution first, then reflections, then occlusion.

Two rules keep it fair: mist thins through a scope, and `addRim` is only for your own
rifle and the menu, never an opponent.

---

## 5. Props

Every map is a list of `{ type, x, z, rot, scale, v }`. Stock maps generate that
list in their `dress` function; authored maps read it from a file. `v` seeds the prop's look.

Each operative has a home map (`home` in the map's file), which the menu picks along
with them; against a bot, the home operative is who you meet there:

| Map | Home of | Setting |
|---|---|---|
| Highlands | Ghillie | Crofts and drystone walls either side of a loch |
| Canyon | Woodland | Forest camps under the fire lookouts |
| Quarry | Desert | Stone steps, palms and a buried temple |
| Rooftops | Urban | Old town around a piazza, with roofs to climb |
| Foundry | Overcast | Trains, furnace and gantries in the rain |
| Outpost | Arctic | Ice station, tents and an icebreaker |
| Neon City | Nighthawk | Downtown after midnight |
| High Steel | Ironworks | Cranes and half-built towers |
| Frontier | Cowboy | Main street, church and mine |

**Adding a map:** copy a file in `maps/`, list it in `index.js`, then render its backdrop
(`tools/grade-backdrops.py`). Tall things go at the back of a terrace and low ones at the
front, so a player lying down still sees out; keep `decor` things under about 0.35 m there.

`CATALOG` in `props-catalog.js` is the source of truth for types and flags:

| Flag | Meaning |
|---|---|
| `penetrable` | Trees and bushes: block sight, not bullets. |
| `decor` | Visual only. |
| `box` | Collides as its own oriented rectangle, so you can stand flush to a wall. |
| `mesh` | Boulders: collide and climb on the actual surface. |
| `align` / `sink` | Tilts with the slope / buried this many metres. |
| `foot` | Clearance the generator keeps around it. |
| `pad` | Half its real length and width, where `foot` is too round: the ground levelled under a building, or all of something long that needs support. |
| `slope` | Steepest ground the generator puts it on, as rise over run (made things: 0.27, about 15°). |
| `open` | You can walk in: every direct child of the group is its own solid (`unit`, `stairs`, `trim` in `prop-kit.js`). |
| `airy` | No collision, but it stops eyes and bullets, like the `trim` parts of an open structure. |

Nothing may hang in the air: `seat` in `world.js` lets things down until no corner does and
stretches walls and legs to the ground; `uneven` in `mapgen.js` skips spots too rough for that.

---

## 6. Collision, bullets, sightlines

- `trace(from, dir)`: first solid hit. Skips `penetrable` props.
- `losClear(a, b)`: marches the height grid, then tests props. Trees and bushes
  **do** block it, including one you are standing inside. Dense models use a
  simplified copy here.
- `resolveCollisions` / `supportHeight`: ledges up to 0.6 m can be walked onto.
- Grass is never cover. It is excluded from sightlines and flattened around both players.

---

## 7. Exposure: the "never truly hidden" rule

Twenty virtual eyes are spread over each hide zone. `exposureCount(pos, enemySide,
headHeight)` counts how many enemy eyes can see your head or chest, and the HUD
shows it as the cover meter.

That count drives the meter's "how good is this spot" reading. Whether a spot is
**legal** is a stricter, separate rule:

- `fairPair(a, b)`: each player sees at least one **whole** head, arm or leg of the
  other, tested against the models exactly as drawn (leaves included), above grass
  height, and for a few body angles. Part positions are in `body.js`.
- **First to lock in** needs `MIN_FAIR = 3` far-side lookouts that would make a fair pair.
- **Second to lock in** (friend matches) needs a fair pair with the first player's actual
  spot, and gets at least `REPLY_TIME` seconds. If both lock at once, the guest rechecks.
- **Out of time:** you are moved to the nearest legal spot.
- The bot obeys the same rule and prefers the sneakiest legal spot.
- On the stock maps roughly 75 to 95% of random spots are legal standing up and 55 to 90%
  lying down. Re-measure after changing landforms or density.

---

## 8. Enemies: the bot & the networked friend

There is exactly **one enemy** per match. It's either the local **bot** or a
remote **friend** whose aim/shots are streamed. There are no NPCs, waves, or
spawners — "spawn rules" for the enemy mean *where the single opponent hides*,
governed by the exposure rule above.

### The bot (`bot.js`)

A four-state brain, updated only during the snipe phase:

1. **hiding** → immediately becomes **scanning** when snipe starts.
2. **scanning** — sweeps the player's half, pausing on random points. **Detection**
   accumulates while the player is inside a ~28° cone (`cone = 0.5 rad`) of the
   bot's aim *and* has line-of-sight. Detection rate scales with:
   - **cone factor** — closer to center of aim = faster,
   - **distance factor** — nearer = faster (`clamp(1 - dist/750, .15, 1)`),
   - **exposure factor** — the more sample-eyes see you, the faster
     (`0.4 + 0.6 * min(exposure/5, 1)`),
   - **glint factor** — actively glinting ×2.2, merely scoped ×1.3.
   With no LOS, detection slowly decays.
3. **aiming** — once detection ≥ 1, locks onto the player with a wobble for
   `aimTime` seconds, then **fires**.
4. **fire** — hit chance = `acc[shotNumber] * distancePenalty`; each successive shot
   is more accurate (the `acc` array climbs). Then re-bolts (`3.4 s`) and re-aims.

A player's **missed shot** while the bot is scanning instantly flips it to aiming
(`onPlayerShot`) — the muzzle flash betrays you.

**Difficulty presets** (`DIFFICULTY`):

| | `rate` (detect speed) | `aimTime` | `acc` (per shot) | `scanPause` |
|---|---|---|---|---|
| easy | 0.55 | 2.6 s | 0.40 / 0.55 / 0.70 | 3.2 s |
| normal | 1.0 | 1.9 s | 0.55 / 0.70 / 0.85 | 2.4 s |
| hard | 1.6 | 1.3 s | 0.70 / 0.85 / 0.95 | 1.8 s |

The bot picks a pose per round: 40 % prone, 40 % crouch, 20 % stand. Its hide
delay before locking in is `5–14 s`. In `bot` mode, `ensureBotVisible()` runs at
countdown: if the bot's spot has no LOS from where the player locked in, it
silently relocates the bot to a spot the player *can* see (preferring distant,
low-exposure spots) — so the hunt is always winnable.

### The networked friend (`net.js`, `main.js`, `server.js`)

There's no server-side simulation. The server relays JSON between two peers; both
run the identical deterministic world. See the message protocol in §10. The host
picks `seed`, `mapId`, and `scoreToWin` and sends them in the `start` message so
the guest builds the same map.

---

## 9. Map editor and level files

Open `/editor/`. Maps auto-save in the browser; export the file or commit it to
`public/maps/` to keep it. The game menu does not list custom maps for now, though
the engine still plays them when a match carries a `level`.

```jsonc
{
  "format": "tms-level-v1",
  "gen": 2,                   // landform version; omit = original smooth slope
  "name": "Twin Pines",
  "mapId": "canyon",          // which map's ground, light and weather: any id in js/maps/
  "seed": 424242,             // drives the landform
  "arena": { "shape": "rectangle", "scale": 1, "base": "valley" }, // square, circle; 0.4-1; "flat"
  "heightOffsets": { "cols": 60, "rows": 82, "data": [] },         // optional sculpting
  "props": [ { "type": "pine", "x": -60, "z": 12, "rot": 1.2, "scale": 1, "v": 123 } ],
  "spawns": { "A": [ { "x": -80, "z": -60 } ], "B": [] }           // optional; A is x < 0
}
```

*Fill with a generated layout* runs `mapgen.js` on the current ground as a starting
point. Use 🔎 after sculpting: hollows can hide a player completely.

---

## 10. Reference tables

### Core timing & tuning constants (`game.js`)

| Constant | Value | Meaning |
|---|---|---|
| `HIDE_TIME` | 30 s | Hide phase length. |
| `COUNTDOWN` | 3 s | Freeze before snipe. |
| `SNIPE_TIME` | 150 s | Stalemate cap. |
| `ROUND_END_TIME` | 5 s | Post-round banner. |
| `BOLT_TIME` | 2.6 s | Bolt-action recycle. |
| `BASE_FOV` | 70 | Hip-fire field of view. |
| `ZOOM_FOVS` | 14 / 9 / 4.5 | Scope tiers → labeled 5× / 9× / 18×. |
| `BREATH_HOLD` | 1.7 s | Steady-aim reserve drain time. |
| `BREATH_RECOVER` | 5 s | Reserve refill time. |
| `MIN_FAIR` | 3 | Far-side lookouts that must have a fair view of a spot. |
| `REPLY_TIME` | 20 s | Minimum time to answer once a friend has locked in. |
| `POSE_SPEED` | stand 1 / crouch 0.6 / prone 0.35 | Move-speed multiplier. |

### Pose heights (`soldier.js`)

| Pose | eye (m) | head (m) |
|---|---|---|
| stand | 1.55 | 1.62 |
| crouch | 1.05 | 1.10 |
| prone | 0.45 | 0.40 |

### Guns (`GUNS`, cosmetic only — identical stats)

`shadow` (matte black), `longbow` (olive, suppressed, short barrel), `dune`
(desert tan), `timber` (walnut & blued steel), `arctic` (whiteout). Fields:
`body`, `stock`, `scope` colors, `barrelLen`, `suppressor`.

### Operative colors (`CHAR_COLORS`)

`ghost` `0xf0efe9` · `shade` `0x33343a` · `moss` `0x5d6b3a` · `clay` `0x9c5a3c` ·
`sky` `0x4f8fd6` · `sun` `0xd9a43b`. Color is tactical: MOSS blends into hillsides,
GHOST/SKY stand out. Loadout persists in `localStorage` and carries over
multiplayer.

### Determinism (`rng.js`)

Both peers call `buildWorld(seed, mapId, level)` and must get the same world. Anything
that affects play draws from the seeded `rand`, in a fixed order. Never use
`Math.random` there. Both players need the same version of the game.

### Multiplayer message protocol

**Control (server ↔ client), `net.js` / `server.js`:**
`create` → `created {code}`; `join {code}` → `paired` / `joinfail {reason}`;
`peerleft` on disconnect. The server relays any `{t:'msg', d}` to the other peer
untouched.

**In-game (peer ↔ peer), `game.js onNetMessage`:**

| `t` | Payload | Meaning |
|---|---|---|
| `start` | `seed, scoreToWin, map, level, gun, color` | Host → guest: build the same world & loadout. |
| `loadout` | `gun, color` | Cosmetic sync. |
| `pair` / `unlock` | `round` | Guest, after both locked at once: views are fine / I am moving. |
| `yield` | `round` | No spot can answer yours; you move instead. |
| `lock` | `round, x, y, z, yaw, pose, saw` | Where/how the sender locked in. |
| `aim` | `yaw, pitch` | Streamed aim (~8 Hz), smoothed on receive. |
| `draw` | `round` | Host: time ran out, nobody scores. |
| `fire` | `round, hit, dx, dy, dz` | Shot fired; `hit` decides if you died. |
| `glint` | — | Sender's scope glinted; shown if you have LOS. |
| `rematch` | — | Rematch request handshake. |

---

Author: **Post Wheelhouse**
Engine: Three.js r160 (vendored) · Node + `ws` · no build step.
