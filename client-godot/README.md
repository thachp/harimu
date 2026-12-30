# client-godot: P2 Godot spike (Neighborhood walk, visitor mode)

Refs #1729, #1727. A findings spike, not a shipped client. Godot **4.7.2 stable** (`.godot-version`), **Compatibility** renderer (OpenGL 3). Everything is text: `project.godot`, `.tscn`, `.gd`, `.json` and the `.gd.uid` files Godot 4.4+ writes beside scripts. No binary assets; every mesh is a primitive built in code. The `.godot/` import cache is ignored.

## Run

```sh
G=/workspace/tools/godot   # not on PATH on the team box
timeout 300 xvfb-run -a /workspace/tools/godot --path client-godot --headless --import   # once, builds .godot/ (class names)
timeout 300 xvfb-run -a /workspace/tools/godot --path client-godot --headless -s tests/run_tests.gd
xvfb-run -a $G --path client-godot --rendering-driver opengl3 -- --nation=kindle
```

Always run `--import` first on a fresh checkout. Without `.godot/`, the `class_name` globals (`WalkLogic`, `WorldSource`, `PlaceData`, `Residents`, `WorldFeed`, `HeadlineTicker`) are unknown, so `world_source.gd` and `neighborhood_walk.gd` do not compile. `run_tests.gd` loads `world_feed.gd` and `headline_ticker.gd` at runtime, like the stubs, so a fresh checkout without `--import` reaches that check and exits 2 instead of failing to parse (QA3 blocker on #1773). `run_tests.gd` checks that every script loads and compiles and that those classes are registered, and that all 1286 checks ran. It exits 2 on a load failure or missing class, 3 if checks were skipped, and 1 if a check failed or any `SCRIPT ERROR` was logged during the run (counted by `tests/error_counter.gd`, a `Logger`).

User args after `--`: `--offline` (skip the live read), `--nation=<id>` (default `aurelle`), `--graphics=high|low`, `--text-scale=100|125|150`, `--shot=/abs.png [--shot-frames=12]`, `--bench=/abs.json [--bench-seconds=20]`. Test-only, debug builds: `--test-residents`, `--test-headlines`, `--shot-talk`. The same defaults live in `project.godot` under `[harimu]`.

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
| `scripts/walk_logic.gd` | Port of `stepWalk`, `houseSlots`, `residentSpots` (lib/neighborhood-walk.ts) and `housePlot`, `plotReach`, `landmarkPieces` (lib/place-kits.ts). Name-tag helpers: tag text (`<name> · AI citizen` / `Citizen`, plus ` (you)`), tag screen positions and hiding overlapping tags. Talk helpers: `nearest_resident`, `walk_talk_prompt`, `has_talkable_resident`, the card status line |
| `scripts/world_source.gd` | **The only data adapter.** Reads the fixture today; a P1 client replaces it. Keeps the version read's header and features for the realtime gate |
| `scripts/world_feed.gd` | Realtime world feed (off by default): gate, `/api/realtime` WebSocket, seq rules, reconnect and the HTTPS `/api/world/snapshot` fallback |
| `scripts/city_summary.gd` | City summary card data: gate, fixture, live `GET /api/cities/summary` read |
| `fixtures/city-summaries.json` | The 10 capital summaries captured from preview `GET /api/cities/summary` (Dec 17, 2026 02:05 UTC) |
| `scripts/world_overview.gd` | World Overview overlay data: gate, fixture, live `GET /api/world/snapshot` read |
| `fixtures/world-snapshot.json` | Copy of `fixtures/raw/preview-api-world-snapshot-2026-12-16T2258Z.json`, packed for the overlay |
| `scripts/headline_ticker.gd` | Headline ticker queue: order, repeats, reading time, hand wrap |
| `scripts/place_data.gd` | Reads `data/*.json` |
| `scripts/residents.gd` | Reads a server resident list (GET /api/city `coResidents`); reads the test-only AI sample for tests |
| `data/*.json` | Kits, capital palettes and scene colours, crest colours copied from `lib/` by `tools/sync-data.mjs` |
| `fixtures/world-visitor.json` | Protocol messages built from one capture of `GET /api/world` |
| `fixtures/residents-ai-sample.json` | Test input only: AI residents per capital, generated from `aiCoResidents` by `tools/build-residents-fixture.mjs` |
| `fixtures/raw/` | That capture, unchanged (Dec 16, 2026 16:51:55 UTC), and one capture of `GET /api/world/snapshot` (Dec 16, 2026 22:58 UTC) for the realtime fallback tests |
| `tests/run_tests.gd`, `tests/vectors.json` | Headless tests; vectors come from the TypeScript, tolerance 1e-6 |
| `tests/error_counter.gd` | Logger used by `run_tests.gd`; any SCRIPT ERROR fails the suite |
| `tests/stub_socket.gd` | Stub `WebSocketPeer` for the realtime feed tests |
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
- (QA3 nits on #1759) truthy non-boolean feature values (`"true"`, `1`, `{}`) and `features` as a string, a number or null: fixture, with no `/api/world` request and no SCRIPT ERROR, because `has_pure_read` checks the value type before comparing; lowercase `harimu-protocol: 1` header names are accepted (header names are case-insensitive), `harimu-protocol: 2` is not;
- after the gate: world timeout, missing or wrong world header, 426, 503, bad JSON and wrong shape: fixture;
- the §7.2 names: fixture adapted on load, §7.2 messages loaded as they are, and the skip reasons.

The scene uses only `load_live(host)`, `snapshot()`, `nation(id)`, `events()`, `poll()`, `is_offline()` and `status_text()`, so a socket client can replace the file without touching the scene.

## Realtime world feed (off by default)

Refs #1729, #1727. `scripts/world_feed.gd` (`WorldFeed`) optionally connects to the server's realtime world topic. Researched from the server code on dev (`lib/realtime-world.ts`, `lib/world-realtime-do.ts`, `worker/world-realtime.ts`, `worker/entry.ts`, `lib/protocol-header.ts`, `lib/protocol-envelope.ts`, `tests/realtime-world-1727.test.mjs`, `tests/world-realtime-do-1727.test.mjs`) and harimu-docs `client-protocol-spec` §7.2.

**Gate.** Realtime starts only after the scene's version read, and only when all three hold:
1. `world/live` is `true` (default `false`), and the scene is not `--offline`, `--shot` or `--bench`;
2. the `GET /api/version` response carries `Harimu-Protocol: 1` (header names compared case-insensitively, as for the world read);
3. its `features` map has `"realtimeWorld": true`, the same map-bool rule as `"world-read-pure"` (`WorldSource.has_feature`; a list, a string, `"true"`, `1` or a missing key do not count).

The key matches the server: since #1769 (dev `7dc09e94`), `PROTOCOL_CAPABILITIES` in `lib/protocol-header.ts` lists `realtimeWorld: 'HARIMU_REALTIME_WORLD_ENABLED'`, and `protocolFeatures()` adds `realtimeWorld` with the boolean `true` only when that flag is on; with the flag off the key is absent (never `false`). So the client's `"realtimeWorld": true` check matches the server's key and value type.

`realtimeWorld` does not need `world-read-pure`: with only `realtimeWorld`, the socket opens and `/api/world` stays on the fixture. With the gate closed there is no socket and no request.

**Protocol (as built on dev).**
- One WebSocket to `GET /api/realtime` (`wss://` for an `https://` base URL), behind the server flag `HARIMU_REALTIME_WORLD_ENABLED` (GRAY 137; off, the path is a 404). The client offers subprotocol `harimu.v1` (the server echoes it when offered and does not require it) and sends `Harimu-Protocol: 1`. Topic `world` is public: no session, no Origin check.
- On connect the server sends `hello` (no topic): `{protocol:{min,max}, cityKey:null, topics:["world"], heartbeatMs:20000, staleMs:60000}`.
- The client sends `{"v":1,"type":"subscribe","topics":["world"]}`. The server answers `world.snapshot` (topic `world`, seq 1, the `GET /api/world/snapshot` shape `{asOf, gameDay, nations[], map, wars[], treaties[], priceIndex, news[]}`) and then one `world.headline` per news item (seq 2..n, `{kind, headline, detail, location, occurredAt}`). A later news row is not pushed; the server has no live fan-out yet.
- Keepalive: the text `ping` every `heartbeatMs` (20 s). The runtime answers the text `pong` without waking the Durable Object. The server closes a socket idle for 5 minutes with code 4000 `idle`.
- Envelope `{v, type, topic, seq, at, data}`. Frames that are not envelopes, an unknown `type`, `v` above 1, or a world type on another topic are skipped (#1750 skip-unknown).

**Delivery (§7.2: at most once, in order per topic).**
- `world.snapshot` is recognised by its type and resets the topic's baseline to its seq.
- A `world.headline` before the snapshot is dropped.
- A headline whose seq is not above the last one is a duplicate and is dropped.
- A gap (seq more than one above the last) sends `{"v":1,"type":"resync","topic":"world"}` and re-reads `GET /api/world/snapshot` over HTTPS. The headline after the gap is kept and becomes the new baseline; the missing items come from the snapshot's `news[]`. A server `resync` on topic `world` does the same.

**Reconnect and fallback.**
- A lost or refused socket waits with jittered backoff (75 to 100 percent of 1, 2, 4, 8, 16, then 30 s) and reconnects. A socket stuck connecting for 10 s counts as a failure. A socket that delivered a snapshot resets the failure count.
- After 3 failures in a row, the client reads `GET /api/world/snapshot` (with `Harimu-Protocol: 1`; accepted only with a 200, a `Harimu-Protocol: 1` response header and an `asOf` plus a `news[]` array), and re-reads it every 60 s while the socket stays down. It keeps trying the socket; a new socket snapshot turns the fallback off.
- When the walk scene leaves the tree (`_exit_tree`), it calls `feed.stop()`: the socket closes with 1000, reconnects and the HTTPS fallback stop, and a late HTTPS reply is ignored.
- The feed keeps only the last 64 socket headlines in `headlines`, and the ticker remembers only the last 64 seen headlines for repeat checks.
- `step()` runs once a frame and only polls `WebSocketPeer` and `HTTPRequest`. It never waits, so the walk never blocks, whether realtime is off, refused or failing.

**Headline ticker (UX).** `scripts/headline_ticker.gd` (`HeadlineTicker`) queues `world.headline` items and the scene shows them on a plate under the place panel, top left:
- Placement: clear of the bottom walk hint and the top-right talk card at text scales 100, 125 and 150 (checked in tests), on its own canvas layer above the name tags.
- Plate `#0b1c24` with the 2 px `#f6ead3` tag outline. Headline and detail `#f6ead3` on the plate, **14.62:1**. Meta line (`World news · <kind> · <location> · <time>`) `#d0ad54` on the plate, **8.12:1**. The text sits on an opaque plate, so it reads the same on every nation's sky, ground and road; the plate edge (dark plate or light outline) is at least **3.94:1** against all 10 nations' sky, stone and road colours and the measured Aurelle, Kindle and Korund grounds.
- Each headline shows once, in arrival order, for 3 s plus 60 ms per character (6 to 14 s), then a 0.6 s pause. Repeats (same kind, headline, location and time, for example after a re-subscribe or an HTTPS re-read) are not shown again. At most 12 wait; when full, the oldest waiting one is dropped.
- Text scale: fonts and the 340 px width follow `--text-scale` (510 px at 150).
- Motion: a 0.2 s fade-in, no movement. The project has no reduced-motion setting, so the motion stays this small.
- Wrapping: by hand between words (`HeadlineTicker.wrap_text`); labels never auto-wrap, and a word is never split.
- Screen readers: the plate is a polite live region.

```sh
# test-only, debug builds: the fixture's captured headlines in the ticker (for screenshots)
xvfb-run -a /workspace/tools/godot --path client-godot --rendering-driver opengl3 -- --offline --nation=kindle --test-headlines
```

**Tests** (stub transports, no network): `tests/stub_socket.gd` stands in for `WebSocketPeer` and `tests/stub_http.gd` for `HTTPRequest`. They cover every gate combination, including the version read; snapshot then headlines in order; duplicates; a headline before the snapshot; a gap with resync and the HTTPS re-read; skip-unknown; the heartbeat; lost sockets, reconnect with backoff, connect timeout, the HTTPS fallback after 3 failures and its 60 s refresh, recovery; refused fallbacks; a real `WebSocketPeer` to a closed local port never blocking a step; the ticker queue, timing, repeats, overflow and wrapping; and the ticker in the scene (placement, text scale, live region, contrast). Breaking the gate, duplicate, gap, before-snapshot, fallback, backoff, repeat or placement logic on purpose makes the suite fail.

**Preview (Dec 16, 2026, about 3 PM PT).** `https://preview.harimu.com/api/version` (build `cbefbbad`, #1745) lists `worldSnapshot`, `mapOverlays`, `mvpJobTypes`, `worldAges`, `faithFestivalHud`, `worldAtlasReads` and `realtimePresence`, but not `realtimeWorld`. `GET /api/realtime` returns 404 and a WebSocket upgrade gets no 101 (that build predates #1760 and #1768). `GET /api/world/snapshot` returns 200 with `Harimu-Protocol: 1`; it was captured once in `fixtures/raw/preview-api-world-snapshot-2026-12-16T2258Z.json` (test input only). So with `world/live=true` on today's preview, the realtime gate stays closed.

**Server side.**
- `realtimeWorld` is now on dev (#1769, `7dc09e94`): `/api/version` lists `"realtimeWorld": true` when `HARIMU_REALTIME_WORLD_ENABLED` is on. The gate can open once the server is deployed with that flag and the realtime flag on.
- The server ignores a client `resync` (it handles `subscribe` and `ping`), so the client re-reads over HTTPS as §7.2 says. Resync handling will be assigned under #1727.
- Live headline fan-out is merged to dev (#1772, `6df6e6e5`): after a subscribe, the scheduled world tick pushes new `world.headline` rows to subscribers, with the topic seq continuing upward. The client already handles these as ordinary in-order headlines. Before that, headlines were only the snapshot's news, sent once per subscribe.
- Preview gets #1760, #1768 and #1769 on the next cut.

## City presence panel (dormant, off by default)

Refs #1729, #1727. ARC rulings 7790574720 (#1729) and 7788690170 (#1770).

`WorldFeed` can also follow the capital's city topic on the **same** `/api/realtime` socket. The topic is `city:<bare lowercase slug>` of the capital's name (`city:forgehaven`), never `nationId:cityId`. On open, after the world subscribe, the client sends `{"v":1,"type":"subscribe","topics":["city:<slug>"]}`. The server answers `city.presence` (topic `city:<slug>`, seq 1) with `data` `{cityId, presenceKey, count, members:[{name,nationId}], truncated}`, and pushes updates at seq 2, 3, ... A repeated or older seq is dropped; a gap keeps the newest roster, since a roster is full state. At most 50 members are kept.

**Gate.** All must hold: `world/live=true`, not offline/shot/bench, the version response's `Harimu-Protocol: 1`, a signed-in session, and `features.realtimeCity === true` (strict bool). `realtimePresence` is not used. The Godot client has no sign-in, so it is signed out and **presence stays off**: no city subscribe is sent, and the panel stays hidden. Presence also needs the world feed's socket, which opens only when its own `realtimeWorld` gate is open.

**Refusals.** An `error` with reason `unauthorized` or `forbidden` stops following the city quietly: the panel hides, nothing is retried, and after a reconnect the city is not subscribed again. The world feed is unaffected. A lost socket clears the roster.

**Panel.** Bottom left, above the walk hint, on the ticker's layer. Its position does not change when a headline shows, so it stays clear of the resident name tags (QA3 nit on #1776). Same plate `#0b1c24` with the `#f6ead3` outline; text `#f6ead3`, 14.62:1. It shows `In the city now · <count>`, up to 6 names, then `+N more` (or `and more` when `truncated`). Hidden when there is no roster. Labels are hand-wrapped and never auto-wrap. Tests check it stays clear of the ticker, walk hint, talk card, place panel and the resident name tags at text scales 100, 125 and 150 in Kindle, Aurelle and Korund, with a headline showing.

Test-only, debug builds: `--test-presence` shows the panel with the capital's AI residents from `fixtures/residents-ai-sample.json` (real Notable names), because no presence capture exists.

## Nation updates panel (dormant, off by default)

Refs #1729, #1727. `WorldFeed` can also follow the current nation's topic on the **same** `/api/realtime` socket: `nation:<bare lowercase nation slug>` (`nation:aurelle`), one of the 10 public nation ids. The server (#1785) answers `nation.snapshot` (seq 1) with `data` `{asOf, gameDay, nation, wars, treaties}`, where `wars` and `treaties` are those involving the nation, and re-sends it on resync at the next seq. This is nation state, not a presence roster: there are no members, count or `truncated`. A repeated or older seq is dropped. A `nation:<slug>` unsubscribe is supported (it sends nothing back), so a nation switch sends `unsubscribe` for the old nation, then `subscribe` for the new one, clears the panel and ignores late snapshots for the old nation. Unknown slugs are never subscribed.

**Gate.** Same as city presence, plus `features.realtimeNation === true` (strict bool). The Godot client is signed out, so the panel stays off and hidden.

**Refusals.** `unauthorized` or `forbidden` hides the panel quietly, with no retry and no nation re-subscribe after a reconnect; the world feed is unaffected.

**Panel.** Bottom left, above the city presence panel (or the walk hint when that is hidden). Plate `#0b1c24`, text `#f6ead3`, 14.62:1. It shows `<nation> · day <n>`, `Wars: N · Treaties: M`, up to 3 wars and up to 3 treaties. `visible` is `nation_active and not overview_open`: it hides while World Overview is open, and updates or clears that arrive while it is open show on close. Tests check zero overlap with the city presence panel, ticker, place panel, summary card, talk card, World (M) button, hint and name tags at 100, 125 and 150% in Kindle, Aurelle and Korund.

Test-only, debug builds: `--test-nation` shows the panel with the nation's entry from `fixtures/world-snapshot.json`.

## City summary card and capital switcher

Refs #1729, #1727. ARC ruling 7792379703. Bottom right, above the walk hint: city name, nation and role, the nation's population from the world snapshot, shown as "<nation name> population <n>", tier and districts. `GET /api/cities/summary` returns no population. Live read only when `world/live=true`, not offline/shot/bench, `Harimu-Protocol: 1`, and `features.citySummary === true`; otherwise, and on any failed read, the fixture. **Previous** and **Next** buttons switch capitals (Tab, Enter or Space; 3px `#f6ead3` focus ring). A switch rebuilds the world and residents, returns to spawn, sets `harimu/walk/nation`, reloads the summary and, if presence is active, clears the old roster and subscribes to the new `city:<slug>`; late `city.presence` for the old city is ignored. No city `unsubscribe` is sent, because dev (#1774) answers a city unsubscribe with `Unknown topic.`

## World Overview overlay

Refs #1729, #1727. M or the top-right **World (M)** button opens a centred overlay: the 10 nations with their capitals as buttons, active wars (attacker vs defender, status) and treaties in force (kind, nations) from `GET /api/world/snapshot`. No wars shows "No active wars"; no wars and no treaties shows "No active wars or treaties". Picking a capital switches the walk through the capital switcher and closes the overlay. Esc closes the overlay first; M closes it too. Buttons use the 3px `#f6ead3` focus ring. The World button sits left of the talk card's column. While the overlay is open, the summary card, presence panel, talk card, ticker and name tags are hidden, and the place panel and hint are hidden only if the overlay would cover them; closing it (Esc, M, the button or picking a capital) restores them. Offline fixture: `fixtures/world-snapshot.json`. A live read happens only when `world/live=true`, not offline/shot/bench, `Harimu-Protocol: 1`, and `features.worldSnapshot === true`, after the version read.

**World Intel tab.** The overlay has four tabs, **Overview**, **World Intel**, **Armies & Congregations** and **Territory & Jobs**. The active tab is marked `✓` with a thicker border; Tab moves focus, Enter or Space or a click switches, and Left/Right arrows move between tabs. Buttons use the 3px `#f6ead3` focus ring. Reopening the overlay starts on Overview. Esc and M close the overlay from either tab. World Intel shows unrest by nation (`<nation> · <band> · unrest <n>`, and `<nation> · not published` for withheld nations such as Korund) and resource totals (`<resource> · <squares>`) in two columns. Data comes from `GET /api/world/unrest` and `GET /api/world/resources`, public reads with no query parameters, behind `HARIMU_MAP_OVERLAYS_ENABLED` (`features.mapOverlays`). They are read once after the version read, only when `world/live=true`, not offline/shot/bench, `Harimu-Protocol: 1`, and `features.mapOverlays === true`, and each read is independent. There is no checked-in fixture: offline shows "Unrest unavailable offline" and "Resources unavailable offline"; flag off, non-200, bad JSON or a wrong shape shows "Unrest unavailable" or "Resources unavailable" for that part only.

**Citizen profile.** Dormant and hidden by default: the read needs world/live=true, not offline/shot/bench, Harimu-Protocol: 1 and a signed-in session, as in #1789. The Godot client has no session, so it sends nothing. When the gate is open, P or **Profile (P)** opens a read-only panel with the profile fields from one GET /api/citizen; Esc, P or **Close** closes it. The World Overview hides it and restores it on close. The panel sizes itself to its content and hides any resident name tags underneath it, restoring them when it closes. Enrollment shows as a plain date (2026-01-15).

## Settings and connection status drawer

Refs #1729, #1727. **O** or the top-right **Settings (O)** button (left of **World (M)**) opens a compact drawer under the buttons, right-aligned. It is closed by default. O again, the button, or Esc closes it; Esc then does not leave the walk (Esc closes World Overview, then the talk card, then Settings). O is not bound to WASD, E, M or Esc. O and the button do nothing while World Overview or the talk card is open.

**Connection status** comes from the `GET /api/version` read the live loader already makes (`WorldSource.version_body`): `Online · live` when that read answered with a `sha`, otherwise `Offline · fixture`. It shows `Protocol: <n>` from the `Harimu-Protocol` response header (or the body's `protocol.max`) and `Server: <sha>` (first 8 characters), or `—` offline. Capability pills list the keys among `worldSnapshot`, `citySummary`, `realtimeWorld`, `realtimeCity`, `realtimeNation` and `realtimeErrorTopic` whose value is the boolean `true`; `"true"` or `1` does not count. `None` shows when none are enabled. Test-only, debug builds: `--test-settings` fills the drawer with the preview's `/api/version` values.

**Text size.** `100%`, `125%` and `150%` buttons; the active one is marked `✓` with a thicker border. Choosing one rescales every HUD font (place panel, ticker, talk card, name tags, presence, nation updates, summary, World Overview, hint, buttons and the drawer), re-wraps the panel text and re-runs the layout, and sets `harimu/accessibility/text_scale`. The chosen size is saved locally with `ConfigFile` as `[accessibility] text_scale` in `user://settings.cfg` and restored on the next launch; a missing, corrupt or invalid value starts at 100%. `--text-scale` overrides the saved size for that launch only. Tests, `--shot` and `--bench` neither read nor write this file.

**Controls.** A read-only list beside the Settings content shows the keyboard controls from the same `CONTROLS` table that drives the input handlers. The citizen profile key appears only when that panel is enabled. E appears only when there is at least one resident other than the viewer, and the list updates when residents change. While Settings is open, resident name tags underneath the drawer are hidden; closing it restores them.

**Hide/restore (#1787).** `visible = settings_open and not overview_open and not talk_open`. Status updates that arrive while the drawer is hidden update its text and keep it hidden. Palette `#f6ead3` on `#0b1c24` (14.62:1); buttons use the 3px `#f6ead3` focus ring.

**Error frames by topic (#1791).** With `realtimeErrorTopic` on, the server adds the requested topic as a top-level `topic` on topic-scoped `/api/realtime` error frames (`data` stays `{error, reason?, status?}`). An `unauthorized` or `forbidden` error whose `topic` is the followed `city:<slug>` refuses and clears only city presence; one whose `topic` is the followed `nation:<slug>` refuses and clears only nation updates. An error for a `city:` or `nation:` slug that is no longer followed is ignored. With no `topic`, an empty or non-string `topic`, or another topic such as `world`, the old behaviour stays: both city and nation are refused. The world feed is never affected, and a refused topic is not re-subscribed after a reconnect. A nation switch after a refusal clears the refusal and subscribes to the new nation.

## Known gaps

- Godot has no hemisphere light. The web's `HemisphereLight` is approximated by a flat ambient; walls read slightly flatter than on the web.
- three.js divides light by PI and Godot does not, so both web intensities are divided by PI here.
- `Vector2`/`Vector3` are 32-bit floats in standard Godot builds; the walk maths uses `float` (64-bit) and `PackedFloat64Array` to match the TypeScript to 1e-6.
- Screen-reader output for Godot UI is limited; the hint and the place panel are real text with a theme font size, not textures.

## HTTP errors and refetch waits

Refs #1729, #1727. scripts/http_errors.gd parses the §8.1 error envelope (error, code, reason, requestId, retryAfter), legacy JSON and non-JSON bodies. A missing or invalid retryAfter falls back to the Retry-After header. For 429 and 503, a refetch of the same URL waits for that delay; other 5xx responses, and 429/503 without a valid delay, use exponential backoff from 1 second, capped at 30 seconds. The version, world, overview, intel, army, land, city summary and realtime fallback snapshot reads use it. A refetch before the wait ends sends nothing and keeps the current data; no automatic retry timer is added.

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

Measured Dec 30, 2026, Godot 4.7.2 release exports of this branch. Each per-file gzip -9 size is measured with gzip 1.13 as `gzip -9 -c <file> | wc -c`. The folder zip is Python's `zipfile` (`ZIP_DEFLATED`, `compresslevel=9`), because the box has no `zip` command: every file in the export folder, sorted by name, stored under its bare name. `gzip -c` also stores the file name in its header, so measure the files under these names.

| Export | File | Uncompressed | gzip -9 |
|---|---|---|---|
| Linux x86_64 | `harimu-walk.x86_64` (engine binary) | 73,519,416 B (73.5 MB) | 28,311,185 B |
| Linux x86_64 | `harimu-walk.pck` (game data) | 135,836 B | 111,574 B |
| Linux x86_64 | folder total / zip of folder | 73,655,252 B | 28,420,725 B (zip) |
| Web | `index.wasm` (engine) | 39,514,754 B (39.5 MB) | 10,084,297 B |
| Web | `index.pck` (game data) | 135,836 B | 111,568 B |
| Web | `index.js` | 279,815 B | 68,400 B |
| Web | folder total (9 files) / zip of folder | 39,985,217 B | 10,278,354 B (zip) |

The game data is small (about 75 KB; the realtime feed and ticker scripts added about 15 KB). Almost all of the size is the engine.

**Compared with the web client:** the web walk is not a separate chunk. In a local production build of this branch, and on preview, the walk (`neighborhood-walk-hint`, `WebGLRenderer`) is inside the page chunk `page-*.js`, together with the rest of the game page: 1,343,141 B uncompressed, 373,414 B gzip -9. That chunk is not a like-for-like walk size, so it is only a rough reference. The Godot web export's game data (`index.pck`, 65,076 B gzip) is smaller than that chunk, but the web export also needs the engine `index.wasm` (about 10.1 MB gzip).
