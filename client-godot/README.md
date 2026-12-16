# client-godot: P2 Godot spike (Neighborhood walk, visitor mode)

Refs #1729, #1727. A findings spike, not a shipped client. Godot **4.7.2 stable** (`.godot-version`), **Compatibility** renderer (OpenGL 3). Everything is text: `project.godot`, `.tscn`, `.gd`, `.json` and the `.gd.uid` files Godot 4.4+ writes beside scripts. No binary assets; every mesh is a primitive built in code. The `.godot/` import cache is ignored.

## Run

```sh
G=/workspace/tools/godot   # not on PATH on the team box
timeout 300 xvfb-run -a /workspace/tools/godot --path client-godot --headless --import   # once, builds .godot/ (class names)
timeout 300 xvfb-run -a /workspace/tools/godot --path client-godot --headless -s tests/run_tests.gd
xvfb-run -a $G --path client-godot --rendering-driver opengl3 -- --nation=kindle
```

Always run `--import` first on a fresh checkout. Without `.godot/`, the `class_name` globals (`WalkLogic`, `WorldSource`, `PlaceData`, `Residents`) are unknown, so `world_source.gd` and `neighborhood_walk.gd` do not compile. `run_tests.gd` checks that every script loads and compiles and that those classes are registered, and that all 564 checks ran. It exits 2 on a load failure or missing class, 3 if checks were skipped, and 1 if a check failed or any `SCRIPT ERROR` was logged during the run (counted by `tests/error_counter.gd`, a `Logger`).

User args after `--`: `--offline` (skip the live read), `--nation=<id>` (default `aurelle`), `--graphics=high|low`, `--text-scale=100|125|150`, `--shot=/abs.png [--shot-frames=12]`, `--bench=/abs.json [--bench-seconds=20]`. The same defaults live in `project.godot` under `[harimu]`.

Controls: W A S D or arrows walk, drag with the left mouse button to look, Esc leaves. Keys are InputMap actions (`walk_forward`, `walk_back`, `walk_left`, `walk_right`, `walk_back_out`), so they can be remapped.

Node checks (the JSON tables and test vectors against the TypeScript):

```sh
node --experimental-strip-types --test client-godot/tools/data-drift.test.mjs
node --experimental-strip-types client-godot/tools/sync-data.mjs      # rewrite data/*.json from lib/
node --experimental-strip-types client-godot/tools/gen-vectors.mjs    # rewrite tests/vectors.json from lib/
node --experimental-strip-types client-godot/tools/build-residents-fixture.mjs [--check]   # rewrite / verify fixtures/residents-ai-sample.json from lib/
```

They are outside the `tests/*.test.mjs` glob on purpose: the spike adds nothing to the web app or its CI.

## Layout

| Path | What |
|---|---|
| `scenes/neighborhood_walk.tscn` | Main scene: one Node3D with the walk script |
| `scripts/neighborhood_walk.gd` | Builds ground, 4 houses, landmark, crest pole, resident capsules, avatar, camera and HUD; input; shot and bench modes. Draws the resident name tags (plate, outline) and the two-tone resident rim. E-to-talk and click-to-talk, the talk prompt and the talk card with the AI badge |
| `scripts/walk_logic.gd` | Port of `stepWalk`, `houseSlots`, `residentSpots` (lib/neighborhood-walk.ts) and `housePlot`, `plotReach`, `landmarkPieces` (lib/place-kits.ts). Name-tag helpers: short names and tag screen layout. Talk helpers: `nearest_resident`, `walk_talk_prompt`, `has_talkable_resident`, the card status line |
| `scripts/world_source.gd` | **The only data adapter.** Reads the fixture today; a P1 client replaces it |
| `scripts/place_data.gd` | Reads `data/*.json` |
| `scripts/residents.gd` | Reads a server resident list (GET /api/city `coResidents`); reads the test-only AI sample for tests |
| `data/*.json` | Kits, capital palettes and scene colours, crest colours copied from `lib/` by `tools/sync-data.mjs` |
| `fixtures/world-visitor.json` | Protocol messages built from one capture of `GET /api/world` |
| `fixtures/residents-ai-sample.json` | Test input only: AI residents per capital, generated from `aiCoResidents` by `tools/build-residents-fixture.mjs` |
| `fixtures/raw/` | That capture, unchanged (Dec 16, 2026 16:51:55 UTC) |
| `tests/run_tests.gd`, `tests/vectors.json` | Headless tests; vectors come from the TypeScript, tolerance 1e-6 |
| `tests/error_counter.gd` | Logger used by `run_tests.gd`; any SCRIPT ERROR fails the suite |
| `export_presets.cfg` | Release export presets `Linux` (x86_64) and `Web` (no threads); both leave out `tests/`, `tools/`, the residents AI sample and `fixtures/raw/` |
| `tools/check-export-pack.mjs`, `tools/check-export-pack.test.mjs` | Lists the files in an exported `.pck` and fails if an excluded file is in it or a required file is missing; a file that is not a Godot pack gets a one-line error and exit 1 |

## Residents

**ARC ruling on #1762 (Dec 16):** the Godot client shows residents only when the server returns them. There is no new public read, and the `/api/city` 401 stays as it is for visitors. Signed-out (visitor) is empty, the same as the web. Nations without active Notables stay empty, and the inactive Wave 2 roster is never used. The later talk card shows the stored working/idle status. The name-tags follow-up adds a contrast outline.

On the web the walk's residents are `coResidents` from `GET /api/city`: up to 12 humans plus 3 AI. `/api/city` needs a signed-in citizen (401 signed out). The Godot client cannot sign in yet, so it has no resident list and **the running walk shows no residents**. The scene takes a server list through `server_residents` (set before the node enters the tree), in the `coResidents` shape; `Residents.from_city_account(body)` reads it from a `/api/city` body. A later sign-in path can fill it.

`fixtures/residents-ai-sample.json` is **test input only**. `tools/build-residents-fixture.mjs` runs `aiCoResidents(nationId, capitalCityId, now)` in `lib/city-location.ts` for each nation's capital at the world fixture's clock (`snapshot.at`, 1797439914). That function picks 3 of the nation's Notables by a hash of city and Notable id, with a cosmetic working/idle status from the hour. Only Aurelle, Kindle and Korund have active Notables, so only their capitals have 3 sample residents (real Notable names). The other 7 nations, Meridian among them, have none. No resident is invented. The scene loads this file only with the test-only flag `--test-residents` (for screenshots), and only in debug builds; `--test-residents=false` turns it off. Tests inject it through `server_residents`.

```sh
# visitor: no residents
xvfb-run -a /workspace/tools/godot --path client-godot --rendering-driver opengl3 -- --offline --nation=aurelle
# test-only: the AI sample drawn as if the server had returned it
xvfb-run -a /workspace/tools/godot --path client-godot --rendering-driver opengl3 -- --offline --nation=aurelle --test-residents
```

In the scene each resident is the web capsule (`CapsuleGeometry(0.22, 0.45)`, here a CapsuleMesh of height 0.89) at y 0.7 on the `residentSpots` ring (radius 3.2, turned by -PI/2). AI residents use the nation's crest mark colour, humans the palette trim, as in `app/neighborhood-walk.tsx`. Residents stand still and are not blockers, as on the web. The house count follows the web's `houseSlots(Math.max(people.length, 4))`. E-to-talk is described below.

## Name tags

Ports the web walk's resident name tags (#1714, `lib/neighborhood-walk.ts`):

- **Text:** `<name> · AI citizen` or `<name> · Citizen`, plus ` (you)` for the signed-in citizen (`walk_tag_text`).
- **Placement:** the pill's bottom centre sits on the capsule top, y `TAG_Y` = 1.145. `walk_tag_positions` projects that point and hides tags behind the camera or outside the view. `walk_tag_hidden` hides the farther pill of an overlapping pair. Only the first 15 residents get tags, as on the web. There is no distance or facing cutoff, as on the web.
- **Style:** #f6ead3 text on a #0b1c24 pill, 2 px by 8 px padding, pill corners, 13 px times the text scale. Names longer than 240 px times the text scale wrap by hand at word breaks (the web's `max-width`).

Tags exist only for residents, so under the ARC ruling the visitor walk has no tags.

### Deliberate departures from the web (accessibility)

1. **Spawn overlap.** The first resident spot (0, -3.2) is 1.2 in front of the spawn (0, -2), so at spawn its tag sits on the walker's own capsule. A shown tag that overlaps the walker's projected capsule moves straight up until its bottom is 6 px above the walker's top.
2. **Tag outline (ARC ruling point 4).** Each pill has a 2 px #f6ead3 outline. On Aurelle's pale ground the dark plate reads at about 6.0:1. On Kindle's and Korund's dark ground the plate reads at only about 1.7:1 and 2.3:1, and the light outline reads at about 8.4:1 and 6.3:1. The outline and plate are 14.62:1 against each other, so the pill's edge is always at least 4.5:1 against what is behind it. Tag text on the plate is 14.62:1.
3. **Resident rim, two-tone.** Each resident capsule gets a dark #0b1c24 inner band (an inverted hull, a copy scaled 1.2, front faces culled, unshaded) and a light #f6ead3 outer band (the same, scaled 1.4). Aurelle's pale residents on pale stone read at about 1.1:1 without a rim. Measured on fresh 1280x800 screenshots:

   | Rim band | Aurelle | Kindle | Korund |
   |---|---|---|---|
   | Dark inner vs ground | 6.19–6.36 | 1.77–1.78 | 2.34–2.38 |
   | Light outer vs ground | 2.37–2.44 | 8.49–8.52 | 6.34–6.44 |
   | Dark inner vs body | 5.72 | 3.90 | 4.11 |
   | Light outer vs body | 2.64 | 3.87 | 3.67 |
   | Dark inner vs light outer | 15.08 | 15.08 | 15.08 |

   Against the ground, Aurelle uses the dark band (about 6.2:1) and Kindle and Korund the light band (about 8.5:1 and 6.4:1), all at least 3:1. Against the body, the dark band is at least 3.9:1 in every nation.

Measured on the 1280x800 screenshots with `--offline --nation=<n> --test-residents`.

The runner starts its tests on the first frame (`_process`), because the scene tests add the walk scene to the tree, and the root window is not in the tree during `_init`.


## E-to-talk

Ports the web walk's E-to-talk (`app/neighborhood-walk.tsx`, `lib/neighborhood-walk.ts`, `lib/neighborhood-talk.ts`):

- **Prompt.** While the walker is within 1.7 of a resident (`nearest_resident`, the web's `nearestResident`), the bottom hint reads `E · Talk to <name>` (`walk_talk_prompt`). Otherwise it reads `W A S D walk · drag to look · E talk · Esc back` when the scene has at least one talkable resident, and `W A S D walk · drag to look · Esc back` (no `E talk`) for visitors, empty lists and lists with only the viewer's own resident (UX decision after QA3 on #1766). The web hint ends in `Esc City`; the Godot hint keeps `Esc back`. The prompt uses the hint pill, #f6ead3 on #0b1c24, 14.62:1.
- **E key.** E talks to the nearest resident within 1.7. The web has no gamepad binding. Its mouse equivalent is a click on a resident capsule, which opens that resident's card at any distance; the Godot walk does the same with a ray against a picking body on each resident. A drag (more than 4 px of movement) still turns the view and does not talk.
- **Card.** Top right: the resident's name (` (you)` for the signed-in citizen), then `<AI citizen|Citizen> · <status>`, where the status is the stored working/idle status with its first letter capitalised (`Working`, `Idle`), as `residentStatusLabel` shows it (ARC ruling point 3). The web card sits in its side panel; the Godot walk has no side panel, so the card is a panel over the walk. The web's Notable controls and conversation box are not ported.
- **AI badge.** Per docs §11.10 ("Always labeled": every AI, leaders, AI citizens and Notables, carries an AI badge on name tags, profiles and elsewhere) and §23.2 ("AI is always visible: a consistent AI badge on every AI leader, AI citizen and Notable"); §11.8 covers Notables and does not mention the badge, an AI resident's card shows a separate `AI` badge beside the name, in the web's `.ai-badge` style: #cce9df on #234a48, 1 px #6c998d border, 3 px corners, 11 px times the text scale. Its tooltip and accessible name are `AI citizen`. Badge text contrast is 7.60:1. The `AI citizen · Working/Idle` line stays. The web walk's card has no separate badge, so this departs from the web for spec compliance.
- **Keyboard and focus.** Opening the card moves focus to its Close button, as the web focuses its Close button. Enter or Space on Close closes the card. Esc closes the card; with no card open, Esc leaves the walk as before. While the card is open the walk keys do nothing, as on the web, where focus has left the canvas.
- **Focus ring.** Close shows a 3 px #d0ad54 focus ring, the web's focus colour, 8.12:1 against the card.

Only residents from the server resident list can be talked to. A visitor has no residents, so the hint stays the walk hint and E opens nothing.

```sh
# test-only: prompt at spawn, and (--shot-talk) the card opened with E
xvfb-run -a /workspace/tools/godot --path client-godot --rendering-driver opengl3 -- --offline --nation=aurelle --test-residents
xvfb-run -a /workspace/tools/godot --path client-godot --rendering-driver opengl3 -- --offline --nation=aurelle --test-residents --shot-talk --shot=/tmp/talk.png
```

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
- feature missing, feature mapped to `false`, `features` sent as a list, no `features`, version header not `1`, version header missing, version 426, version timeout and version bad JSON: fixture, with no `/api/world` request;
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

## Export and build size

#1729 asks for a Godot **web export** and, if a Linux export template is available, a **Linux export**, reporting compressed and uncompressed size and comparing with the web client's walk chunk. `export_presets.cfg` has two release presets, both on the Compatibility renderer the project uses:

- **Linux**: x86_64, `.pck` beside the binary.
- **Web**: no threads, so it does not need cross-origin isolation headers.

Both presets exclude `tests/*`, `tools/*`, `fixtures/residents-ai-sample.json` (test input only) and `fixtures/raw/*` (the raw preview capture, read only by the tests). They keep `fixtures/world-visitor.json`, which the client reads in offline mode, and `data/*.json`.

```sh
# Templates: Godot 4.7.2 export templates in ~/.local/share/godot/export_templates/4.7.2.stable/
# (web_*.zip were already there; linux_release.x86_64 came from the official export_templates.tpz, kept outside the repo).
godot --headless --path client-godot --import
godot --headless --path client-godot --export-release Linux /tmp/harimu-export/linux/harimu-walk.x86_64
godot --headless --path client-godot --export-release Web /tmp/harimu-export/web/index.html
# or only the pack:
godot --headless --path client-godot --export-pack Linux /tmp/harimu-walk.pck
node client-godot/tools/check-export-pack.mjs /tmp/harimu-walk.pck
node --test client-godot/tools/check-export-pack.test.mjs
```

`tools/check-export-pack.mjs` lists the files in an exported `.pck` and fails if an excluded file is in it or if the world fixture, the data tables, the walk scene or a script is missing. Export output goes outside the repo and is never committed.

Measured Dec 16, 2026, Godot 4.7.2 release exports of this branch. Each per-file gzip -9 size is measured with gzip 1.13 as `gzip -9 -c <file> | wc -c`. The folder zip is Python's `zipfile` (`ZIP_DEFLATED`, `compresslevel=9`), because the box has no `zip` command.

| Export | File | Uncompressed | gzip -9 |
|---|---|---|---|
| Linux x86_64 | `harimu-walk.x86_64` (engine binary) | 73,519,416 B (73.5 MB) | 28,311,185 B |
| Linux x86_64 | `harimu-walk.pck` (game data) | 59,596 B | 44,165 B |
| Linux x86_64 | folder total / zip of folder | 73,579,012 B | 28,353,264 B (zip) |
| Web | `index.wasm` (engine) | 39,514,754 B (39.5 MB) | 10,084,297 B |
| Web | `index.pck` (game data) | 59,596 B | 44,159 B |
| Web | `index.js` | 279,815 B | 68,400 B |
| Web | folder total (9 files) / zip of folder | 39,908,976 B | 10,210,892 B (zip) |

The game data is small (about 60 KB). Almost all of the size is the engine.

**Compared with the web client:** the web walk is not a separate chunk. In a local production build of this branch, and on preview, the walk (`neighborhood-walk-hint`, `WebGLRenderer`) is inside the page chunk `page-*.js`, together with the rest of the game page: 1,343,141 B uncompressed, 373,414 B gzip -9. That chunk is not a like-for-like walk size, so it is only a rough reference. The Godot web export's game data (`index.pck`, 44,159 B gzip) is smaller than that chunk, but the web export also needs the engine `index.wasm` (about 10.1 MB gzip).
