# client-godot: P2 Godot spike (Neighborhood walk, visitor mode)

Refs #1729, #1727. A findings spike, not a shipped client. Godot **4.7.2 stable** (`.godot-version`), **Compatibility** renderer (OpenGL 3). Everything is text: `project.godot`, `.tscn`, `.gd`, `.json` and the `.gd.uid` files Godot 4.4+ writes beside scripts. No binary assets; every mesh is a primitive built in code. The `.godot/` import cache is ignored.

## Run

```sh
G=/workspace/tools/godot   # not on PATH on the team box
$G --headless --path client-godot --import                        # once, builds .godot/ (class names)
$G --headless --path client-godot --script res://tests/run_tests.gd
xvfb-run -a $G --path client-godot --rendering-driver opengl3 -- --nation=kindle
```

User args after `--`: `--offline` (skip the live read), `--nation=<id>` (default `aurelle`), `--graphics=high|low`, `--text-scale=100|125|150`, `--shot=/abs.png [--shot-frames=12]`, `--bench=/abs.json [--bench-seconds=20]`. The same defaults live in `project.godot` under `[harimu]`.

Controls: W A S D or arrows walk, drag with the left mouse button to look, Esc leaves. Keys are InputMap actions (`walk_forward`, `walk_back`, `walk_left`, `walk_right`, `walk_back_out`), so they can be remapped.

Node checks (the JSON tables and test vectors against the TypeScript):

```sh
node --experimental-strip-types --test client-godot/tools/data-drift.test.mjs
node --experimental-strip-types client-godot/tools/sync-data.mjs      # rewrite data/*.json from lib/
node --experimental-strip-types client-godot/tools/gen-vectors.mjs    # rewrite tests/vectors.json from lib/
```

They are outside the `tests/*.test.mjs` glob on purpose: the spike adds nothing to the web app or its CI.

## Layout

| Path | What |
|---|---|
| `scenes/neighborhood_walk.tscn` | Main scene: one Node3D with the walk script |
| `scripts/neighborhood_walk.gd` | Builds ground, 4 houses, landmark, crest pole, avatar, camera and HUD; input; shot and bench modes |
| `scripts/walk_logic.gd` | Port of `stepWalk`, `houseSlots` (lib/neighborhood-walk.ts) and `housePlot`, `plotReach`, `landmarkPieces` (lib/place-kits.ts) |
| `scripts/world_source.gd` | **The only data adapter.** Reads the fixture today; a P1 client replaces it |
| `scripts/place_data.gd` | Reads `data/*.json` |
| `data/*.json` | Kits, capital palettes and scene colours, crest colours copied from `lib/` by `tools/sync-data.mjs` |
| `fixtures/world-visitor.json` | Protocol messages built from one capture of `GET /api/world` |
| `fixtures/raw/` | That capture, unchanged (Dec 16, 2026 16:51:55 UTC) |
| `tests/run_tests.gd`, `tests/vectors.json` | Headless tests; vectors come from the TypeScript, tolerance 1e-6 |

## Visitor mode

No sign-in, no `/api/city`, no residents. So there are no resident capsules, name tags or E-to-talk card, and the hint is `W A S D walk · drag to look · Esc back`. The one capsule is the walker's own avatar, as on the web.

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

## Live read and offline fallback (#1729 follow-up)

On scene load, `WorldSource.load_live()` makes **one** `GET <base_url>/api/world` with `HTTPRequest`, sending `Harimu-Protocol: 1` and `Accept: application/json`, with a timeout. There is no polling loop, and a second `load_live()` sends nothing.

Settings in `project.godot` under `[harimu]`:

| Setting | Default |
|---|---|
| `world/base_url` | `https://preview.harimu.com` |
| `world/timeout_seconds` | `8.0` |
| `world/live` | `true` |

`--offline`, `--shot` and `--bench` skip the live read, so screenshots and frame-time runs stay on the fixture and send no request.

**Only safe while the server has GRAY 132 on** (`HARIMU_SCHEDULED_WORLD_TICK_ENABLED`, #1742). With it on, `GET /api/world` reads stored state (`readWorldSimulation`) instead of calling `advanceWorld`. Set `world/live=false` against any server where it is off.

The client falls back to the checked-in fixture on any of these:
- a connection error or timeout;
- any status other than 200, including the 426 `protocol_unsupported` refusal;
- a `Harimu-Protocol` response header other than `1`;
- bad JSON, or JSON without `nations[]` and `simulation.clock`.

A missing response `Harimu-Protocol` header is accepted. A server with GRAY 133 off (#1745) sends none.

A live body is mapped into the fixture's messages: one `world.snapshot` v1 and one `world.headline` v1 per `worldEvents[]` row, with the same fields. The test compares it with the fixture built from the same capture.

The place panel's third line shows the source:
- `Visitor · live` after a live read;
- `Visitor · offline snapshot <date>` otherwise. This uses the same `#f6ead3` on `#0b1c24` as the hint (14.62:1) and follows the text scale.

SDE4's protocol envelope replaces this mapping later, once it lands.

`tests/stub_http.gd` is a stub transport, so the headless tests make no network request. They cover:
- live OK, with and without the response header;
- the URL, the request header, the timeout and the no-second-request rule;
- timeout, cannot connect, 503, 426, a wrong version, bad JSON and the wrong shape, each leading to the fallback.

`WorldSource` accepts a message only if it knows the `type` and the `version` is at most the one it supports (`KNOWN`). Anything else goes to `skipped` and is not guessed at. The scene uses only `snapshot()`, `nation(id)`, `events()` and `poll()`, so a socket client can replace the file without touching the scene.

## Known gaps

- Godot has no hemisphere light. The web's `HemisphereLight` is approximated by a flat ambient; walls read slightly flatter than on the web.
- three.js divides light by PI and Godot does not, so both web intensities are divided by PI here.
- `Vector2`/`Vector3` are 32-bit floats in standard Godot builds; the walk maths uses `float` (64-bit) and `PackedFloat64Array` to match the TypeScript to 1e-6.
- Screen-reader output for Godot UI is limited; the hint and the place panel are real text with a theme font size, not textures.
