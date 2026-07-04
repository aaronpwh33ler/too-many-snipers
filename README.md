# Too Many Snipers

A low-poly, web-based 1v1 sniper duel built on Three.js. Each round you get 30
seconds to find a hiding spot on your half of a big map — then everyone freezes,
and it becomes a patient hunt through the scope. First accurate shot wins the
round. First to 3 rounds (configurable up to 33) wins the match.

Play against a bot, or host a room and play a friend over WebSocket.

---

> ## 🛠 The map editor lives at [`public/editor/`](public/editor/) — open `/editor/` in the browser.
>
> Stock battlefields are generated *procedurally and deterministically* from an
> integer **`seed`** and a **`mapId`** (`canyon` / `foundry` / `rooftops` /
> `quarry`) inside [`public/js/world.js`](public/js/world.js). Give two machines
> the same `(seed, mapId)` and they build byte-identical worlds — that is how
> multiplayer stays in sync without streaming any geometry.
>
> On top of that, the game now also loads **authored levels** — the "Option 2"
> path proposed in [§9](#9-building-a-map-editor) is implemented:
>
> - **`tms-level-v1` files** pick the terrain via `mapId` + `seed` and pin every
>   prop (`type, x, z, rot, scale, v`) plus optional per-side spawn points.
>   `buildWorld(seed, mapId, level)` builds them; prop builders live in
>   [`public/js/props-catalog.js`](public/js/props-catalog.js).
> - **The editor** (`/editor/`, phone-friendly) authors those files against the
>   real engine: same terrain, same prop builders, same exposure rule (its 🔎
>   check marks any hiding pocket with `exposureCount < 2`, which the game would
>   refuse to let a player lock into anyway).
> - **Playing them:** maps saved in the editor appear under **CUSTOM MAPS** in
>   the game menu on the same device/browser; files committed to
>   [`public/maps/`](public/maps/) are listed there too (via `/api/maps` when
>   running the Node server). In multiplayer the host sends the level JSON in
>   the `start` message, so both peers build the identical authored world.

---

## Table of contents

1. [Run it](#1-run-it)
2. [Project layout](#2-project-layout)
3. [Game loop & rules](#3-game-loop--rules)
4. [The world: coordinates, terrain, and the height field](#4-the-world-coordinates-terrain-and-the-height-field)
5. [Props: the only real "level content"](#5-props-the-only-real-level-content)
6. [Colliders, bullets, sightlines & climbing](#6-colliders-bullets-sightlines--climbing)
7. [Exposure & line-of-sight — the "never truly hidden" rule](#7-exposure--line-of-sight--the-never-truly-hidden-rule)
8. [Enemies: the bot & the networked friend](#8-enemies-the-bot--the-networked-friend)
9. [Building a map editor](#9-building-a-map-editor)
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

`VS Bot` works even without `npm install`; multiplayer needs the `ws` package.
The **map editor** is at `http://localhost:8080/editor/` (also linked from the
menu). A GitHub Pages workflow deploys `public/` on every push to `main`, so
the game (VS Bot) and the editor are also playable from a phone at
`https://aaronpwh33ler.github.io/too-many-snipers/` — maps built there appear
in that browser's CUSTOM MAPS list instantly.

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
| `public/js/world.js` | **The map.** Seeded procedural terrain, all prop builders & scatter, the collider arrays, and the exposure / line-of-sight system. *This is the file a map editor integrates with.* |
| `public/js/soldier.js` | Low-poly character mannequin + rifle models. Pose height reference table. Gun & color catalogs. |
| `public/js/bot.js` | The AI opponent: scan → detect → aim → fire, with difficulty presets. |
| `public/js/props-catalog.js` | Every prop builder (`makePine`, `makeContainer`, …) parameterized by a PRNG, plus the `CATALOG` table (block radius, penetrable/decor flags). Shared by the game and the editor. |
| `public/js/rng.js` | `mulberry32` seeded PRNG + value-noise `fbm`. The source of all determinism. |
| `public/editor/` | **The map editor.** Phone-friendly Three.js app that authors `tms-level-v1` files against the real engine (same terrain, props, exposure rule). Auto-saves to localStorage, exports/imports JSON, and can commit maps to `public/maps/` via the GitHub API. |
| `public/maps/` | Authored levels that ship with the game (listed in the menu via `/api/maps`). |
| `public/js/net.js` | Thin WebSocket client wrapper. |
| `public/js/audio.js` | All SFX synthesized at runtime via WebAudio — no audio assets. |
| `public/lib/three.module.js` | Three.js r160, vendored. |

---

## 3. Game loop & rules

A **match** is a series of **rounds**; each round has four phases. State lives in
`Game` (`game.js`); phase timers count down in `update(dt)`.

| Phase | Duration | What happens |
|---|---|---|
| **hide** | 30 s (`HIDE_TIME`) | Both players move freely inside their own half, choose a pose, and **lock in** (`E`). A translucent "storm" wall marks the hide zone; a red HUD arrow points at the enemy. The enemy is **invisible** — both hide simultaneously. You cannot lock in from a spot that's too well hidden (see §7). |
| **countdown** | 3 s (`COUNTDOWN`) | Both locked. Positions & poses frozen. Beeps. Against the bot, the engine guarantees its spot is visible from where *you* locked in. |
| **snipe** | up to 150 s (`SNIPE_TIME`) | The hunt. Right-click to scope, scroll to change zoom, hold Shift to steady breath, left-click to fire (bolt-action, ~2.6 s recycle). First accurate hit ends the round. If the timer expires with no hit → **stalemate**, no points. |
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

**Breath / sway:** while scoped the view sways on layered sines. Holding Shift
freezes the sway completely but drains a reserve over `BREATH_HOLD = 1.7 s`; empty
it and the reticle jerks, then breathes hard (`postJerk`) for 2 s. Reserve refills
over `BREATH_RECOVER = 5 s`.

**Glints:** every few seconds each player's scope emits a glint — a flash visible
to anyone with line-of-sight. Being in a forced-exposed (illegal) spot doubles
your glint frequency. Firing produces a bright muzzle flash that gives your
position away.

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
side. During hide, your feet are clamped to it. The storm wall is drawn around
exactly this box.

### The height field is a pure function

`buildWorld(seed, mapId)` closes over a deterministic `getHeight(x, z)`. It is a
**monotonic, concave-up slope** on each side — always downhill toward the middle,
mathematically incapable of dips or hollows, so *terrain can never hide a player*.
Only props conceal. Key shaping terms:

- A center **meander**: the middle strip S-curves (`sin(z * 0.0075)`) and expands
  beyond the playable area so the map never visibly "ends."
- A steep **ravine wall**: full wall height packed into a ~95 m run
  (`pow(t, cfg.pw)` with `t = clamp((axc - 10) / 95, 0, 1)`).
- A shallow **channel carve** at the very center, low-amplitude **fbm roughness**,
  and **rim/end lift** so the far edges rise out of view.

Per-map shape/atmosphere lives in `CFG[mapId]` — `base`, `amp` (wall height),
`pw` (slope power), `carve`, `rough`, `wallNoise`, plus `waterY`, `waterColor`,
`skyTop`, `skyHorizon`, `fogFar`. See §10.

> **Editor implication:** terrain is *not* per-vertex editable in the current
> design — it's a formula of `(seed, mapId)`. An editor changes the map by
> **placing props over the generated slope**, and can pick the slope's flavor by
> choosing `mapId` and rolling `seed`. To get freely sculpted terrain you'd have
> to replace `getHeight` with a sampled heightmap (see §9, "Going further").

---

## 5. Props: the only real "level content"

Everything that actually *shapes a fight* — cover, concealment, climbable high
ground — is a **prop**. Props are built by small factory functions and dropped in
by `addProp`. Understanding this function is the core of understanding the level
format.

```js
addProp(mesh, x, z, blockRadius, penetrable = false, decor = false)
```

- `mesh` — a Three.js `Group`/`Mesh` from one of the `make*()` builders.
- `x, z` — horizontal placement. **Ground Y is assigned automatically**:
  `mesh.position.y = getHeight(x, z)`. The editor never sets Y; it follows terrain.
- Rotation about Y is randomized (`rand() * 2π`).
- `blockRadius` — radius of the 2D movement-blocker circle (0 = no blocker).
- `penetrable` — `true` for trees: blocks **sightlines but not bullets**, and is
  **not climbable**.
- `decor` — `true` for tiny dressing (tufts, pebbles): **no colliders at all**,
  no line-of-sight effect. Purely visual.

### Prop catalog

Every prop type, its rough footprint, whether it stops bullets, and the
`blockRadius` used in the stock scatter. "Solid" = stops bullets **and**
sightlines and is climbable; "Penetrable" = trees (sightline only); "Decor" =
visual only.

| `type` | Builder | Class | Footprint (approx) | Notes |
|---|---|---|---|---|
| `pine` | `makePine` | **Penetrable** | h 5–10, cone tiers | Evergreen. Concealment, not cover. `blockRadius ≈ 1.0`. |
| `deadTree` | `makeDeadTree` | **Penetrable** | h 3.5–6 | Bare trunk + branch. `blockRadius ≈ 0.5`. |
| `cityTree` | `makeCityTree` | **Penetrable** | h ~3, leafy blob | `blockRadius ≈ 0.6`. |
| `rock` | `makeRock` | Solid | r 0.9–3.0, squashed | Climbable boulder. `blockRadius = r * 0.9`. |
| `ruin` | `makeRuin` | Solid | wall len 4–9, h 1.5–2.6 | L-shaped low wall. `blockRadius = len/2`. |
| `container` | `makeContainer` | Solid | 6 × 2.6 × 2.4, sometimes stacked | Shipping container. `blockRadius ≈ 3.2`. Stackable → high ground. |
| `warehouse` | `makeWarehouse` | Solid | 10–16 × 5–7.5 × 8–13 | Big box building. `blockRadius = max(w,d)/2`. |
| `tank` | `makeTank` | Solid | r 2–3.2, h 3.5–5.5 | Cylindrical storage tank. `blockRadius = r`. |
| `smokestack` | `makeSmokestack` | Solid | r ~1, h 16–24 | Tall chimney. `blockRadius ≈ 1.5`. |
| `crates` | `makeCrates` | Solid | 2–4 boxes, ~1–1.5 each | Wooden crate cluster. Climbable. `blockRadius ≈ 1.4`. |
| `pipes` | `makePipes` | Solid | 3 pipes, len 6 | Pipe run. `blockRadius ≈ 1.2`. |
| `building` | `makeBuilding` | Solid | 6–12 × 7–17 × 6–12 | City block. `blockRadius = max(w,d)/2`. |
| `car` | `makeCar` | Solid | 1.9 × 1.2 × 4.2 | Climbable. `blockRadius ≈ 1.6`. |
| `shed` | `makeShed` | Solid | 3.6 × 2.6 × 3 | `blockRadius ≈ 1.8`. |
| `platform` | `makePlatform` | Solid | deck 3.5–5.5 wide, h 2.2–4 | Timber lookout deck; standable top. `blockRadius = w/2`. |
| `orePile` | `makeOrePile` | Solid | cone r 1.8–3.4 | `blockRadius = r * 0.9`. |
| `timberStack` | `makeTimberStack` | Solid | pyramid of logs, len 4.5 | `blockRadius ≈ 1.8`. |
| `barrel` | `makeBarrel` | Solid | r 0.4, h ~1 | Small drum. `blockRadius ≈ 0.5`. |
| `hay` | `makeHay` | Solid | 1.4 × 0.95 × 0.95 | Climbable bale. `blockRadius ≈ 0.8`. |
| `spool` | `makeSpool` | Solid | r 0.75, h ~1 | Cable spool. `blockRadius ≈ 0.8`. |
| `pallet` | `makePallet` | Solid | 1.5 × 1.5 | Sometimes boxed. `blockRadius ≈ 0.8`. |
| `fence` | `makeFence` | Solid | len ~3, h ~1.2 | Rail fence. `blockRadius ≈ 1.4`. |
| `planter` | `makePlanter` | Solid | 1.4 × 0.7, bush on top | `blockRadius ≈ 0.8`. |
| `bench` | `makeBench` | Solid | 1.8 wide | `blockRadius ≈ 0.9`. |
| `tuft` | `makeTuft` | **Decor** | grass blades | Visual only. |
| `pebble` | `makePebble` | **Decor** | r 0.2–0.5 | Visual only. |

> Colors, exact sub-dimensions, and stack chances are randomized per instance
> from `rand()`. If your editor authors explicit levels, treat each `type` as a
> "spawn this builder here"; the per-instance variety can either be re-derived
> from `seed` + placement order, or you can extend the schema to pin it (see §9).

### Where props are scattered

`scatterSide(sideSign)` runs once per side and calls `addProp` in fixed counts per
`mapId`. Placement helpers define the **legal placement bands**:

```js
pz()     = (rand()*2 - 1) * (hideDepth + 15)              // z: roughly the hide-zone depth, a bit beyond
upperX() = sideSign * (hideMinX+4 .. hideMaxX-4)          // the upper plateau (dense cover, the hide zone)
slopeX() = sideSign * (16 .. ~hideMinX-6)                 // the lower slope toward the middle (sparse cover)
```

A handful of props also dot the **middle strip** (`mx = ±20`,
`mz = ±(halfDepth-20)`) — never enough to hide behind. Per-map scatter counts are
in §10.

---

## 6. Colliders, bullets, sightlines & climbing

`buildWorld` returns three collections that the game queries every frame. A map
editor's output must ultimately populate these the same way `addProp` does.

| Array | Contents | Used for |
|---|---|---|
| `colliders` | terrain mesh + **every non-decor prop mesh** | **Bullet** raycasts (`game.fire`). |
| `propColliders` | **non-decor prop meshes only** | **Sightline** raycasts (`losClear`) — cheaper than testing terrain. |
| `circles` | `{ x, z, r, top }` for each non-decor prop with `blockRadius > 0` | 2D **movement** blocking + **climbing**. |

**Bullet rule.** `game.fire()` raycasts against `colliders` and takes the first
hit whose `object.userData.penetrable` is falsy. Trees are penetrable → skipped →
bullets pass through. Everything else stops the round. A hit counts as an enemy
kill only if `object.userData.soldierRoot === enemy.group`.

**Sightline rule.** `losClear(from, to)` does two things: (1) marches the analytic
height field every ~4 m and fails if terrain rises above the ray (terrain
occlusion), then (2) raycasts `propColliders` — so **trees DO block line of sight**
and glints even though they don't stop bullets. That asymmetry (concealment vs.
cover) is a core mechanic your editor should surface.

**Movement & climbing.** Each solid prop contributes a circle `{x, z, r, top}`
where `top` = the mesh's max Y (a standable surface). Trees get `top = -Infinity`
(you can't stand on a canopy).
- `resolveCollisions(p, radius, feetY)` pushes the player out of any circle whose
  `top` is more than ~0.6 m above their feet (so you can walk onto anything at or
  below step height).
- `supportHeight(x, z, feetY)` returns the highest reachable surface underfoot —
  terrain, or a prop top you're standing over and below step height. This is what
  lets you **hop crates → onto a container → gain high ground.**

**Spawns.** `randomPointOnSide(sideSign)` returns a valid stand point inside the
hide zone, shoved clear of prop circles (two passes), snapped to ground height.
It's used for player spawns and (with legality filtering) bot spots.

---

## 7. Exposure & line-of-sight — the "never truly hidden" rule

The defining constraint of the game — and a hard constraint any authored map must
satisfy — is that **no legal hiding spot is perfectly safe.**

The world precomputes a grid of **virtual "eyes"** on each side:
`samplePoints(sideSign)` = 4 × 5 = **20 sample points** spread across that side's
hide zone (`fx ∈ {0.12, 0.35, 0.6, 0.85}` across `[hideMinX, hideMaxX]`,
`fz ∈ {-0.8, -0.4, 0, 0.4, 0.8}` across `hideDepth`), each raised 1.8 m (eye
height).

```js
exposureCount(pos, enemySideSign, headHeight)
```

counts how many of the **enemy side's** sample eyes have a clear `losClear` line
to the target's **head or chest**. This integer is the "exposure" you see in the
HUD.

- **`MIN_EXPOSURE = 2`** (`game.js`): you cannot lock in unless at least 2 enemy
  eyes can see a sliver of you. Try, and you get "TOO HIDDEN." If the 30 s timer
  runs out in an illegal spot you're force-locked and **glint twice as often** as
  punishment (`forcedExposed`).
- The **bot** applies the same rule when picking its spot (`bot.pickSpot`): it
  samples 36 candidates, discards any with exposure < 2, and prefers the sneakiest
  legal one.
- Going **prone** genuinely lowers your `headHeight` (see `POSE_HEIGHTS`), which
  lowers exposure — the trade-off between a small silhouette and staying legal.

> **Editor implication:** every region you intend as a hiding spot must yield
> `exposureCount ≥ 2` from the enemy side for at least one pose. A good editor
> **live-computes and visualizes exposure** as the user places cover, so they
> can't accidentally build a map where a corner is un-findable (which would let a
> player lock into an unwinnable-to-attack spot). The functions you need
> (`exposureCount`, `losClear`, the sample grid) are all exported from
> `buildWorld`'s return object.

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

## 9. Building a map editor

You now have everything the game knows about a "level." Here's how to turn that
into an editor. Pick the approach that matches how much control you want.

### Option 1 — Seed browser (no game changes)

Because a map is a pure function of `(seed, mapId)`, the simplest "editor" just
helps a user *find* a map they like:

- Render `buildWorld(seed, mapId).group` in a Three.js preview (reuse
  `main.js`'s preview renderer as a template).
- Provide a **"roll seed"** button, a **map dropdown**, and an overhead/orbit
  camera. Optionally overlay the exposure sample grid.
- **Export** the chosen `{ seed, mapId }`. That pair *is* the shareable "level."
  Anyone who launches the game with the same values gets the same battlefield —
  you can even deep-link it (`?seed=...&map=...`) with a few lines in `main.js`.

Limitation: you cannot *place* or *remove* anything. You're curating randomness.

### Option 2 — Authored levels (✅ implemented — this is what `/editor/` produces)

The level file format shipped as proposed, with one addition: a per-prop
**variant seed `v`** that pins the prop's randomized look (color, tier count,
stacking…), so editing one prop never re-rolls its neighbors and both
multiplayer peers build identical geometry.

**Level schema** (`tms-level-v1`, see [`public/maps/twin-pines.json`](public/maps/twin-pines.json)):

```jsonc
{
  "format": "tms-level-v1",
  "version": 1,
  "id": "lvl_abc123",         // editor bookkeeping — ignored by the game
  "name": "Twin Pines",       // shown in the CUSTOM MAPS menu
  "mapId": "canyon",          // selects CFG: slope shape + palette + sky + water + fog
  "seed": 424242,             // drives the terrain height field & noise
  // OPTIONAL — arena footprint. Omit for the stock full-size rectangle.
  // base: "valley" (stock ravine, default) or "flat" (blank sculpting
  // canvas at grass level with boundary rims — dig to reach water).
  "arena": { "shape": "circle", "scale": 0.6, "base": "flat" },
  // OPTIONAL — sculpted terrain: a coarse height-delta grid (~5 m cells)
  // over the playable area, painted with the editor's ⛰️ Terrain tool.
  // getHeight() adds it, so sightlines/exposure/movement all respect it.
  "heightOffsets": { "cols": 60, "rows": 82, "data": [0, 0.25, "…"] },
  "props": [
    // Ground Y is derived from getHeight(x,z) at load — never authored.
    // rot = Y rotation (radians), scale = uniform, v = uint32 variant seed.
    { "type": "pine", "x": -60.5, "z": 12, "rot": 1.2, "scale": 1, "v": 913882211 }
    // ...one entry per placed prop, built in file order
  ],
  // OPTIONAL — omit (or leave empty) to keep the stock random-but-legal spawns.
  "spawns": {
    "A": [ { "x": -95, "z": -70 }, { "x": -95, "z": 70 } ],
    "B": [ { "x":  95, "z":  70 }, { "x":  95, "z": -70 } ]
  }
}
```

Field notes for the editor author:

- **`type`** must be one of the catalog keys in §5. Expose exactly those in the
  editor's palette. Mark **penetrable** types (`pine`, `deadTree`, `cityTree`)
  distinctly in the UI — they block sightlines but not bullets — and **decor**
  types (`tuft`, `pebble`) as non-functional dressing.
- **`x`, `z`** are world units. Constrain the editor's placement surface to the
  playable area and, for meaningful cover, to the bands `upperX`/`slopeX` (§5).
  Placing on your own half means `sign(x) === sideSign`.
- **`rot`** — Y rotation in radians (optional; default random or 0). The stock game
  randomizes it; pin it if you want reproducibility.
- **`scale` / `stacked`** — optional per-type extras (e.g. container stacking,
  rock size). Add fields as needed; keep unknowns ignorable.
- **`spawns`** — optional explicit spawn points per side. If present, the game
  should pick from your list (snapping to ground and shoving out of prop circles
  via `resolveCollisions`) instead of `randomPointOnSide`.

**How it's wired** (matches the sketch that used to live here):
`buildWorld(seed, mapId, level)` branches to a data-driven loop over
`level.props` — catalog lookup in `props-catalog.js`, per-prop
`mulberry32(p.v)` for the look, `addProp(..., rot)` with the authored rotation
(the `rot` parameter was added so the legacy scatter still consumes `rand()`
exactly as before — verified byte-identical across all four maps).
`spawnPointOnSide(sideSign)` prefers `level.spawns` and falls back to
`randomPointOnSide`. `main.js` resolves the menu choice (localStorage library
or `public/maps/` via `/api/maps`) and threads `level` through `Game` into
`buildWorld`; the multiplayer host includes it in the `start` message.

The original integration sketch, for reference:

```js
export function buildWorld(seed, mapId = 'canyon', level = null) {
  // ...terrain, sky, water are UNCHANGED (still a function of seed+mapId)...

  if (level && level.props) {
    // Data-driven: build exactly what the file lists.
    const BUILDERS = {
      pine:      { fn: makePine,      penetrable: true,  block: 1.0 },
      container: { fn: makeContainer, penetrable: false, block: 3.2 },
      rock:      { fn: () => makeRock().g, penetrable: false, block: 1.8 },
      crates:    { fn: makeCrates,    penetrable: false, block: 1.4 },
      // ...one row per catalog type, mirroring the blockRadius column in §5...
      tuft:      { fn: makeTuft,      decor: true,  block: 0 },
    };
    for (const p of level.props) {
      const b = BUILDERS[p.type];
      if (!b) continue;                       // ignore unknown types
      const mesh = b.fn();
      if (p.rot != null) { mesh.rotation.y = p.rot; mesh.matrixAutoUpdate = false; }
      addProp(mesh, p.x, p.z, b.block, !!b.penetrable, !!b.decor);
    }
  } else {
    scatterSide(-1);                          // legacy random scatter, unchanged
    scatterSide(1);
  }

  // ...exposure sampling, losClear, randomPointOnSide, return — UNCHANGED...
}
```

Then thread `level` through: `main.js` loads/receives the file and passes it into
`new Game({ ...opts, level })`, and `game.js` forwards it into
`buildWorld(opts.seed, opts.map, opts.level)`. For multiplayer, send the level in
the host's `start` message (it's just JSON) so both peers build it identically —
or keep sending `seed` and have both sides load the same named level file.

> ⚠️ **Note on `addProp`'s current signature.** As written, `addProp` randomizes
> `mesh.rotation.y` internally and reads `rand()`. If you want authored rotations
> to stick, either set rotation *after* `addProp` returns, or add a small
> `rot`/`skipRandomRotation` parameter. This is the only real code change the data
> path needs beyond the branch above — call it out in your PR.

**The three invariants an editor MUST enforce** (or the map breaks the game):

1. **Legality / findability.** Every intended hiding area must have
   `exposureCount(pos, enemySide, headHeight) ≥ MIN_EXPOSURE` (2) for at least one
   pose. Compute this live as cover is placed and warn on un-findable pockets. The
   game will *refuse to let a player lock in* otherwise.
2. **Winnability / symmetry.** The two halves are independent — nothing forces
   them to mirror. But wildly unequal cover makes an unfair duel. Offer a "mirror
   to other side" action, and consider validating rough parity of cover density.
3. **Don't wall off the middle.** Terrain guarantees downhill-to-center sightlines;
   don't stack so much solid cover that the two sides can never see each other, or
   every round becomes a stalemate. Keep the middle strip sparse (the stock game
   allows only a handful of props there).

Also respect the **collider semantics** (§6) in the UI: show which props stop
bullets vs. only sightlines, and which are climbable (solid, `top` above terrain),
so the level designer can reason about high ground.

### Going further — editable terrain (✅ implemented)

Authored levels can sculpt the ground: `getHeight` = the analytic base formula
plus a bilinear sample of the level's `heightOffsets` grid, exactly the
offset-heightmap approach sketched here originally. Arena `shape`/`scale` also
reshape the base formula (smaller sampled footprint + square/circle boundary
rims), and all playable extents moved onto the per-world `world.map` object.
One consequence to respect: sculpted hollows CAN hide players now, which the
stock formula made impossible — the lock-in rule (`exposureCount ≥ 2`) still
catches campers in them, but a mostly-invisible pocket is bad map design, so
the editor's 🔎 check flags them and map authors should fix what it finds.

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
| `MIN_EXPOSURE` | 2 | Sample-eyes that must see you to lock in. |
| `POSE_SPEED` | stand 1 / crouch 0.6 / prone 0.35 | Move-speed multiplier. |

### Pose heights (`soldier.js`)

| Pose | eye (m) | head (m) |
|---|---|---|
| stand | 1.55 | 1.62 |
| crouch | 1.05 | 1.10 |
| prone | 0.45 | 0.40 |

### Per-map config (`CFG` in `world.js`)

| mapId | base | amp | pw | carve | rough | wallNoise | waterY | waterColor | skyTop | skyHorizon | fogFar | Dressing |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `canyon` | −15 | 85 | 1.5 | 4 | 1.1 | 0.08 | −13 | `0x4b9dd9` | `0x6fa8e8` | `0xf5dcb4` | 980 | pines, rocks, ruins, hay, fences |
| `foundry` | −10 | 54 | 1.3 | 3.5 | 0.45 | 0.04 | −10.5 | `0x5a7a68` | `0x93aabb` | `0xf0d9be` | 880 | containers, warehouses, tanks, stacks, pipes, barrels |
| `rooftops` | −9 | 50 | 1.25 | 3 | 0.4 | 0.05 | −9 | `0x6d8391` | `0x7fb0dd` | `0xf7ddc0` | 950 | buildings, cars, ruins, city trees, planters, benches |
| `quarry` | −16 | 80 | 1.7 | 3 | 0.9 | 0.06 | −10 | `0x36c9be` | `0xc9a468` | `0xf5d4a2` | 900 | platforms, ore piles, timber, sheds, rocks, pines |

### Stock scatter counts (per side, `scatterSide`)

- **canyon:** 48 pine + 24 rock + 9 ruin + 6 deadTree + 6 hay + 5 fence + 30 tuft + 12 pebble on the plateau; 18 pine + 11 rock + 12 tuft on the slope.
- **foundry:** 24 container + 5 warehouse + 4 tank + 2 smokestack + 13 crates + 7 pipes + 6 deadTree + 14 barrel + 10 pallet + 4 spool + 8 fence + 12 tuft on the plateau; 6 container + 7 crates + 5 barrel + 4 deadTree on the slope.
- **rooftops:** 15 building + 15 car + 9 ruin + 16 cityTree + 3 shed + 9 planter + 7 bench + 8 fence + 5 barrel + 18 tuft on the plateau; 7 car + 8 cityTree + 4 ruin on the slope.
- **quarry:** 9 platform + 11 orePile + 9 timber + 4 shed + 15 rock + 9 pine + 9 barrel + 5 spool + 6 pallet + 5 hay + 14 pebble on the plateau; 9 rock + 4 orePile + 3 platform on the slope.
- **middle strip (all maps):** ~8 small props (`mapId`-specific: pipes / cars / rocks).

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

- `mulberry32(seed)` — the PRNG. All map randomness flows from it, **in call
  order**. Reproducing a map means reproducing the exact sequence of `rand()`
  calls, which is why prop counts and order are fixed.
- `makeNoise(rand)` — a seeded value-noise `fbm` used by the height field and
  terrain coloring.
- Both peers call `buildWorld(seed, mapId)` with the same args → identical worlds.
  An authored level should either travel as JSON to both peers or be a named file
  both load.

### Multiplayer message protocol

**Control (server ↔ client), `net.js` / `server.js`:**
`create` → `created {code}`; `join {code}` → `paired` / `joinfail {reason}`;
`peerleft` on disconnect. The server relays any `{t:'msg', d}` to the other peer
untouched.

**In-game (peer ↔ peer), `game.js onNetMessage`:**

| `t` | Payload | Meaning |
|---|---|---|
| `start` | `seed, scoreToWin, map, gun, color` | Host → guest: build the same world & loadout. |
| `loadout` | `gun, color` | Cosmetic sync. |
| `lock` | `x, z, pose` | Where/how the sender locked in. |
| `aim` | `yaw, pitch` | Streamed aim (~8 Hz), smoothed on receive. |
| `fire` | `hit, dx, dy, dz` | Shot fired; `hit` decides if you died. |
| `glint` | — | Sender's scope glinted; shown if you have LOS. |
| `rematch` | — | Rematch request handshake. |

---

Author: **Post Wheelhouse**
Engine: Three.js r160 (vendored) · Node + `ws` · no build step.
