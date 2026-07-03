# too-many-snipers

**Too Many Snipers** — a 1v1 sniper duel: each player owns half the map, gets ~30 seconds
to find a hiding spot with a sightline, then first to land the shot wins the round.
First to 3 kills wins the match.

This repo currently contains the **map editor**, a phone-friendly 3D low-poly editor
for building the game's maps, plus the `maps/` library of map files the game will load.

## Map editor

Static web app in [`docs/`](docs/) — no build step, works offline once loaded, designed
for one-thumb use on a phone.

**Open it:** once GitHub Pages is enabled it lives at
`https://aaronpwh33ler.github.io/too-many-snipers/`
(first merge to `main` runs the deploy workflow, which enables Pages automatically; if
the run fails the first time, check *Settings → Pages → Source: GitHub Actions*, then
re-run the workflow).

**Run it locally:**

```bash
python3 -m http.server 8123 --directory docs
# open http://localhost:8123
```

### Features

- **Terrain**: square / rectangle / circle base, sculpted with touch brushes —
  Raise, Lower, Smooth, Flatten — on a low-poly mesh. Elevation drives the color ramp:
  deep dirt → dirt → sand → grass → rock → snow, with translucent water at level 0
  (dig below 0 and the hole floods).
- **Sides & spawns**: the map splits into a red and a blue half with a translucent
  purple divider wall (toggle the overlay with the 🟪 button). Red and blue spawn
  flags drag around in Props mode and are clamped to their own side.
- **Props**: pines, round trees, rocks, crates, shipping containers, barrels, and
  sniper platforms. Tap to place, drag to move (they stick to the terrain), sliders to
  rotate/scale, plus copy and delete. Props re-snap to the ground while you sculpt
  under them.
- **Camera**: Camera tool = one finger orbits, two fingers pan/zoom. In any edit tool,
  one finger edits and two fingers still pan/zoom (mouse: right-drag orbits).
- **Undo/redo** for sculpting and prop edits.
- **Saving**: auto-saves to the browser every edit (map library with thumbnails in the
  ☰ menu), plus Export/Share as `.json`, Import, and an optional **Commit to GitHub**
  that writes the map to this repo's `maps/` folder (needs a fine-grained personal
  access token with *Contents: read & write* on this repo only).

## Map file format (`tms-map` v1)

Maps are single JSON files (see [`maps/ridgewater-valley.json`](maps/ridgewater-valley.json)):

```jsonc
{
  "format": "tms-map",
  "version": 1,
  "id": "m_abc123",
  "name": "Ridgewater Valley",
  "terrain": {
    "shape": "square",        // square | rectangle | circle
    "size": 140,               // editor size setting, meters
    "width": 140, "depth": 140,
    "cols": 96, "rows": 96,    // grid cells; heights has (cols+1)*(rows+1) entries
    "heights": [2, 2.13, ...]  // row-major by z, meters; water level is 0
  },
  "water": { "level": 0 },
  "divider": { "axis": "x", "offset": 0 },  // wall plane x=offset; red owns the negative side
  "spawns": { "red": { "x": -48, "z": 0 }, "blue": { "x": 48, "z": 0 } },
  "props": [
    { "type": "pine", "variant": 1, "x": -31.2, "z": 14.5, "rotY": 1.57, "scale": 1.1 }
  ]
}
```

- World XZ origin is the map center; height at `(x, z)` is a bilinear sample of the
  grid (`heights[iz * (cols + 1) + ix]`).
- Prop `type` is one of `pine, tree, rock, crate, container, barrel, platform`;
  `variant` picks a color/shape look; prop Y = terrain height at its XZ.
- `divider.axis` `"x"` means the wall is the plane `x = offset` (east/west halves);
  `"z"` means `z = offset` (north/south halves). Red always owns the negative side.

The game (developed separately, being pushed to this repo) should treat this format
as the map contract; the editor is the source of truth for it.
