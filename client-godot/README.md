# client-godot: P2 Godot spike (Neighborhood walk, visitor mode)

Refs #1729, #1727. A findings spike, not a shipped client. Godot **4.7.2 stable** (`.godot-version`), **Compatibility** renderer (OpenGL 3). Everything is text: `project.godot`, `.tscn`, `.gd`, `.json` and the `.gd.uid` files Godot 4.4+ writes beside scripts. No binary assets; every mesh is a primitive built in code. The `.godot/` import cache is ignored.

## Run

```sh
G=/workspace/tools/godot   # not on PATH on the team box
timeout 300 xvfb-run -a /workspace/tools/godot --path client-godot --headless --import   # once, builds .godot/ (class names)
timeout 300 xvfb-run -a /workspace/tools/godot --path client-godot --headless -s tests/run_tests.gd
xvfb-run -a $G --path client-godot --rendering-driver opengl3 -- --nation=kindle
```

Always run `--import` first on a fresh checkout. Without `.godot/`, the `class_name` globals (`WalkLogic`, `WorldSource`, `PlaceData`, `Residents`) are unknown, so `world_source.gd` and `neighborhood_walk.gd` do not compile. `run_tests.gd` checks that every script loads and compiles and that those classes are registered, and that all 265 checks ran. It exits 2 on a load failure or missing class, 3 if checks were skipped, and 1 if a check failed.

User args after `--`: `--nation=<id>` (default `aurelle`), `--graphics=high|low`, `--text-scale=100|125|150`, `--shot=/abs.png [--shot-frames=12]`, `--bench=/abs.json [--bench-seconds=20]`. The same defaults live in `project.godot` under `[harimu]`.

Controls: W A S D or arrows walk, drag with the left mouse button to look, Esc leaves. Keys are InputMap actions (`walk_forward`, `walk_back`, `walk_left`, `walk_right`, `walk_back_out`), so they can be remapped.

Node checks (the JSON tables and test vectors against the TypeScript):

```sh
node --experimental-strip-types --test client-godot/tools/data-drift.test.mjs
node --experimental-strip-types client-godot/tools/sync-data.mjs      # rewrite data/*.json from lib/
node --experimental-strip-types client-godot/tools/gen-vectors.mjs    # rewrite tests/vectors.json from lib/
node --experimental-strip-types client-godot/tools/build-residents-fixture.mjs [--check]   # rewrite / verify fixtures/residents-visitor.json from lib/
```

They are outside the `tests/*.test.mjs` glob on purpose: the spike adds nothing to the web app or its CI.

## Layout

| Path | What |
|---|---|
| `scenes/neighborhood_walk.tscn` | Main scene: one Node3D with the walk script |
| `scripts/neighborhood_walk.gd` | Builds ground, 4 houses, landmark, crest pole, resident capsules, avatar, camera and HUD; input; shot and bench modes |
| `scripts/walk_logic.gd` | Port of `stepWalk`, `houseSlots`, `residentSpots` (lib/neighborhood-walk.ts) and `housePlot`, `plotReach`, `landmarkPieces` (lib/place-kits.ts) |
| `scripts/world_source.gd` | **The only data adapter.** Reads the fixture today; a P1 client replaces it |
| `scripts/place_data.gd` | Reads `data/*.json` |
| `scripts/residents.gd` | Reads `fixtures/residents-visitor.json`: the visitor residents of each capital |
| `data/*.json` | Kits, capital palettes and scene colours, crest colours copied from `lib/` by `tools/sync-data.mjs` |
| `fixtures/world-visitor.json` | Protocol messages built from one capture of `GET /api/world` |
| `fixtures/residents-visitor.json` | Visitor residents per capital, generated from `aiCoResidents` by `tools/build-residents-fixture.mjs` |
| `fixtures/raw/` | That capture, unchanged (Dec 16, 2026 16:51:55 UTC) |
| `tests/run_tests.gd`, `tests/vectors.json` | Headless tests; vectors come from the TypeScript, tolerance 1e-6 |

## Visitor mode

No sign-in and no `/api/city` (it needs a citizen, 401 signed out). On the web the walk's residents are `coResidents` from `GET /api/city`: up to 12 humans plus 3 AI. The AI part, `aiCoResidents(nationId, cityId, now)` in `lib/city-location.ts`, is deterministic: 3 of the nation's Notables (`nationNotables`), picked by a hash of city and Notable id, with a cosmetic working/idle status from the hour. So a visitor sees only those AI residents, and nobody is "you".

`tools/build-residents-fixture.mjs` runs that TypeScript for each nation's capital at the world fixture's clock (`snapshot.at`, 1797439914) and writes `fixtures/residents-visitor.json`. Only Aurelle, Kindle and Korund have active Notables, so only their capitals have residents (3 each, real Notable names). The other 7 nations, Meridian among them, have an empty AI cast and so no residents. The Wave 2 Notable roster (`lib/wave2-notable-roster.ts`) is marked inactive and is not read by `nationNotables`, so it is not used. No resident is invented.

In the scene each resident is the web capsule (`CapsuleGeometry(0.22, 0.45)`, here a CapsuleMesh of height 0.89) at y 0.7 on the `residentSpots` ring (radius 3.2, turned by -PI/2). AI residents use the nation's crest mark colour, humans the palette trim, as in `app/neighborhood-walk.tsx`. Residents stand still and are not blockers, as on the web. The house count follows the web's `houseSlots(Math.max(people.length, 4))`. Name tags and E-to-talk are later follow-ups, so the hint stays `W A S D walk · drag to look · Esc back`.

The runner now starts its tests on the first frame (`_process`), because the scene tests add the walk scene to the tree, and the root window is not in the tree during `_init`.

## Data: the fixture as protocol messages

`/api/world` advances the simulation on every request, so it was fetched **once** and is never polled. `tools/build-fixture.mjs` wraps the raw capture in the minimal message shape below. It follows the #1727 direction (realtime over a WebSocket to the city or region Durable Object, commands over HTTPS, typed JSON). It is a placeholder until SDE4's P1 spec lands, not that spec.

Every message:

```json
{ "type": "world.snapshot", "version": 1, "seq": 0, "at": 1797439914, "payload": { } }
```

- `type`: dotted message name. `version`: integer, per type. `seq`: order within one stream, the snapshot is 0. `at`: server time in Unix seconds (`simulation.clock.nowSeconds`).
- `world.snapshot` v1, payload `{ clock: { gameDay, nowSeconds, latestTick, cadenceSeconds, compression }, nations: [{ id, name, shortName, capital, population, populationBand, color, softColor, motto, government }] }`.
- `world.headline` v1, payload is one `/api/world` `worldEvents[]` row `{ id, kind, headline, detail, location, occurredAt }`.

File shape: `{ source: { request, capturedAt, raw, note }, snapshot: <message>, events: [<message>] }`.

`WorldSource` accepts a message only if it knows the `type` and the `version` is at most the one it supports (`KNOWN`). Anything else goes to `skipped` and is not guessed at. The scene uses only `snapshot()`, `nation(id)`, `events()` and `poll()`, so a socket client can replace the file without touching the scene.

## Known gaps

- Godot has no hemisphere light. The web's `HemisphereLight` is approximated by a flat ambient; walls read slightly flatter than on the web.
- three.js divides light by PI and Godot does not, so both web intensities are divided by PI here.
- `Vector2`/`Vector3` are 32-bit floats in standard Godot builds; the walk maths uses `float` (64-bit) and `PackedFloat64Array` to match the TypeScript to 1e-6.
- Screen-reader output for Godot UI is limited; the hint and the place panel are real text with a theme font size, not textures.
