# client-godot: P2 Godot spike (Neighborhood walk, visitor mode)

Refs #1729, #1727. A findings spike, not a shipped client. Godot **4.7.2 stable** (`.godot-version`), **Compatibility** renderer (OpenGL 3). Everything is text: `project.godot`, `.tscn`, `.gd`, `.json` and the `.gd.uid` files Godot 4.4+ writes beside scripts. No binary assets; every mesh is a primitive built in code. The `.godot/` import cache is ignored.

## Run

```sh
G=/workspace/tools/godot   # not on PATH on the team box
timeout 300 xvfb-run -a /workspace/tools/godot --path client-godot --headless --import   # once, builds .godot/ (class names)
timeout 300 xvfb-run -a /workspace/tools/godot --path client-godot --headless -s tests/run_tests.gd
xvfb-run -a $G --path client-godot --rendering-driver opengl3 -- --nation=kindle
```

Always run `--import` first on a fresh checkout. Without `.godot/`, the `class_name` globals (`WalkLogic`, `WorldSource`, `PlaceData`) are unknown, so `world_source.gd` and `neighborhood_walk.gd` do not compile. `run_tests.gd` checks that every script loads and compiles and that those classes are registered, and that all 310 checks ran. It exits 2 on a load failure or missing class, 3 if checks were skipped, and 1 if a check failed.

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

## Data: protocol messages (harimu-docs#42 §7.2)

Architect's ruling on #1750: the envelope follows harimu-docs#42 §7.2, `{ v, type, topic, seq, at, data }`. Inside the client every message has that shape:

```json
{ "v": 1, "type": "world.snapshot", "topic": "world", "seq": 1, "at": 1797439914, "data": { } }
```

- `v`: protocol major version (§6). There is no per-type schema version: changes inside a type are additive, and a breaking change gets a new `type` name or bumps `v`.
- `type`: dotted event name.
- `topic`: the subscription the message belongs to. §7.2 defines the `world` topic ("World clock tick, global changes"), so world data uses `topic: "world"`. `topic` is optional in §7.2 and in #1750.
- `seq`: sequence number per topic. It starts at 1, and the snapshot is `seq` 1; headlines follow from 2 (Architect ruling on #1727, [issuecomment-7780007164](https://github.com/thachp/harimu/issues/1727#issuecomment-7780007164)). A client recognizes the snapshot by its `type`, not by its seq.
- `at`: server time, Unix seconds (`simulation.clock.nowSeconds`).
- `data`: the payload for `type` at version `v`.

**Type names.** **`world.snapshot`** (the full state sent first) and **`world.headline`** (a single news item), both on topic `world`, are approved by Architect's ruling on #1727 ([issuecomment-7780007164](https://github.com/thachp/harimu/issues/1727#issuecomment-7780007164)). Adding types is additive under §7.2, so `v` stays 1.
- `world.snapshot` `data`: `{ clock: { gameDay, nowSeconds, latestTick, cadenceSeconds, compression }, nations: [{ id, name, shortName, capital, population, populationBand, color, softColor, motto, government }] }`.
- `world.headline` `data`: one `/api/world` `worldEvents[]` row `{ id, kind, headline, detail, location, occurredAt }`.

**Skip rule** (#1750 `decodeEnvelope`, the skip-unknown rule): a message whose `type` is unknown, or whose `v` is above the supported major (1), is skipped and kept in `skipped` with a reason (`unknown_type`, `newer_major`). A message that is not an envelope is skipped as `malformed`. Unknown extra fields are ignored (§6).

**Fixture.** `/api/world` advanced the simulation on every request when it was captured, so it was fetched **once** and is never polled. The checked-in `fixtures/world-visitor.json` is still in the spike's placeholder shape from #1747, `{ type, version, seq, at, payload }`, so #1747's files stay untouched. `WorldSource.to_envelope()` adapts it on load: `version` becomes `v`, `payload` becomes `data`, `topic` becomes `world`, and `seq` moves up by one (the placeholder numbered the snapshot 0). A fixture already in the §7.2 shape loads as it is.

File shape: `{ source: { request, capturedAt, raw, note }, snapshot: <message>, events: [<message>] }`.

## Live read and offline fallback

**`world/live` is `false` by default** (Architect's production-safety ruling). With it off, the scene makes no requests and shows the fixture with the "offline snapshot" indicator.

When live is on, on scene load:
1. `GET <base_url>/api/version` with `Harimu-Protocol: 1`.
2. `GET <base_url>/api/world` with `Harimu-Protocol: 1` **only if** the version response is 200, carries a `Harimu-Protocol: 1` header, and its `features` map contains `"world-read-pure": true` (#1749; a list, a missing key or `false` does not count).
3. Otherwise no world read: the fixture stays, with the "offline snapshot" indicator.

There is no polling loop, and at most one `/api/world` request per scene load. `--offline`, `--shot` and `--bench` never read live.

Settings in `project.godot` under `[harimu]`:

| Setting | Default |
|---|---|
| `world/base_url` | `https://preview.harimu.com` |
| `world/timeout_seconds` | `8.0` |
| `world/live` | `false` |

After the gate passes, the client falls back to the fixture on any of these for `/api/world`:
- a connection error or timeout;
- any status other than 200, including the 426 `protocol_unsupported` refusal;
- a missing `Harimu-Protocol` response header, or one other than `1` (a missing header is no longer accepted once live is enabled);
- bad JSON, or JSON without `nations[]` and `simulation.clock`.

A live body is mapped into §7.2 envelopes: one `world.snapshot` and one `world.headline` per `worldEvents[]` row, on topic `world`. The test compares the result with the adapted fixture built from the same capture.

The place panel's third line shows the source:
- `Visitor · live` after a live read;
- `Visitor · offline snapshot <date>` otherwise. This uses the same `#f6ead3` on `#0b1c24` as the hint (14.62:1) and follows the text scale.


`tests/stub_http.gd` is a stub transport, so the headless tests make no network request. They cover:
- the default `world/live=false` makes no requests at all;
- feature present (`features` as the server's map from #1749): version first, then one live world read, both with `Harimu-Protocol: 1`; a second `load_live` sends nothing;
- feature missing, feature mapped to `false`, `features` sent as a list, no `features`, version header not `1`, version header missing, version 426, version timeout and version bad JSON: fixture, with no `/api/world`;
- (QA3 nits on #1759) truthy non-boolean feature values (`"true"`, `1`, `{}`) and `features` as a string, a number or null: fixture, with no `/api/world` request and no SCRIPT ERROR, because `has_pure_read` checks the value type before comparing; lowercase `harimu-protocol: 1` header names are accepted (header names are case-insensitive), `harimu-protocol: 2` is not;
- after the gate: world timeout, missing or wrong world header, 426, 503, bad JSON and wrong shape: fixture;
- the §7.2 names: fixture adapted on load, §7.2 messages loaded as they are, and the skip reasons.

The scene uses only `load_live(host)`, `snapshot()`, `nation(id)`, `events()`, `poll()`, `is_offline()` and `status_text()`, so a socket client can replace the file without touching the scene.

## Known gaps

- Godot has no hemisphere light. The web's `HemisphereLight` is approximated by a flat ambient; walls read slightly flatter than on the web.
- three.js divides light by PI and Godot does not, so both web intensities are divided by PI here.
- `Vector2`/`Vector3` are 32-bit floats in standard Godot builds; the walk maths uses `float` (64-bit) and `PackedFloat64Array` to match the TypeScript to 1e-6.
- Screen-reader output for Godot UI is limited; the hint and the place panel are real text with a theme font size, not textures.
