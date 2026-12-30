## #1729. Headless tests, no addon:
##   godot --headless --path client-godot --import   (first, on a fresh checkout)
##   godot --headless --path client-godot -s tests/run_tests.gd
## Compares the GDScript port with vectors generated from the TypeScript (tools/gen-vectors.mjs).
extends SceneTree
var tag_viewport: SubViewport = null

const WL := preload("res://scripts/walk_logic.gd")
const WS := preload("res://scripts/world_source.gd")
const PD := preload("res://scripts/place_data.gd")
const NW := preload("res://scripts/neighborhood_walk.gd")
const RS := preload("res://scripts/residents.gd")
# WF and HT are loaded at runtime too (QA3 blocker on #1773): as top-level preloads they made run_tests.gd itself
# fail to parse on a fresh checkout without --import, so Godot exited 1 before scripts_load() could report exit 2.
# Loaded at runtime, not preloaded: a preload of a stub_http.gd that does not compile stops run_tests.gd itself
# from compiling, and Godot then exits 1 before scripts_load() can report exit 2 (QA3 nit 3 on #1759).
var StubHttp: GDScript
var CS: GDScript
var WO: GDScript
var WF: GDScript
var HT: GDScript
const RAW := "res://fixtures/raw/preview-api-world-2026-12-16T1651Z.json"


# Checked again at runtime so a script that failed to compile is reported and
# fails the run. Refs #1729, QA3 review of #1747.
const SCRIPT_PATHS := {
	"WL": "res://scripts/walk_logic.gd",
	"WS": "res://scripts/world_source.gd",
	"PD": "res://scripts/place_data.gd",
	"NW": "res://scripts/neighborhood_walk.gd",
	"SH": "res://tests/stub_http.gd",
	"RS": "res://scripts/residents.gd",
	"WF": "res://scripts/world_feed.gd",
	"HT": "res://scripts/headline_ticker.gd",
	"SS": "res://tests/stub_socket.gd",
	"HE": "res://scripts/http_errors.gd",
	"CC": "res://scripts/city_chat.gd",
}
const GLOBAL_CLASSES := ["WalkLogic", "WorldSource", "PlaceData", "Residents", "WorldFeed", "HeadlineTicker"]
# Every check this suite runs. A runtime error inside a test skips the rest of
# that test without counting a failure, so the total must match exactly.
const EXPECTED_CHECKS := 1313


var passed := 0
var failed := 0
var tol := 1e-6


# The scene tests need the root window in the tree, which happens after _init, so they run on the first frame.
var started := false
var error_counter: Logger = null


func _init() -> void:
	pass


func _process(_delta: float) -> bool:
	if error_counter == null:
		error_counter = load("res://tests/error_counter.gd").new()
		OS.add_logger(error_counter)
	if started:
		return false
	started = true
	await _run()
	return false


func _run() -> void:
	if not scripts_load():
		printerr("run_tests: a script failed to load or a class is missing; run --headless --import first on a fresh checkout")
		quit(2)
		return
	NW.default_settings_path = ""
	var v: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://tests/vectors.json"))
	tol = v.tolerance
	test_house_plots(v.nations)
	test_landmark_pieces(v.nations)
	test_steps(v.nations, v.steps)
	test_walks(v.nations, v.walks)
	test_world_source()
	test_hint()
	test_hud()
	await test_live()
	test_resident_spots(v["residentSpots"])
	test_residents_fixture()
	test_resident_scene()
	test_tag_vectors(v)
	test_tag_scene()
	test_talk_logic()
	test_talk_scene()
	await test_talk_click()
	test_talk_viewer()
	test_test_residents_flag()
	test_default_nation()
	test_feed_gate()
	await test_feed_version_gate()
	await test_feed_stream()
	await test_feed_reconnect()
	await test_feed_never_blocks()
	test_feed_exit()
	await test_feed_late_reply_after_stop()
	test_ticker()
	await test_ticker_scene()
	test_presence_tags()
	test_presence_gate()
	test_presence_stream()
	test_presence_refused()
	test_presence_scene()
	await test_summary_gate()
	test_summary_switch()
	test_summary_layout()
	test_summary_presence_switch()
	await test_overview_data()
	test_overview_scene()
	test_overview_layout()
	await test_overview_failed_read()
	test_overview_here_marker()
	test_overview_updates_while_open()
	test_overview_presence_changes()
	test_overview_ticker_expiry()
	test_nation_gate_and_stream()
	test_nation_refused()
	test_nation_scene()
	test_nation_overview()
	test_nation_layout()
	test_settings_toggle()
	test_settings_status()
	await test_settings_version_body()
	test_settings_scale()
	test_settings_hide_restore()
	test_error_topic_scope()
	test_nation_switch_after_refusal()
	test_settings_six_caps()
	test_settings_esc_talk_first()
	await test_intel_gate_and_reads()
	test_intel_tabs()
	test_intel_layout()
	await test_army_reads()
	test_army_tabs()
	test_army_layout()
	await test_land_reads()
	test_land_tabs()
	test_army_caps_and_order()
	await test_citizen_profile()
	test_persist_text_scale()
	test_settings_controls()
	await test_http_errors()
	test_city_chat_model()
	test_city_chat_feed()
	test_bad_topic_ignored()
	for t in realtime_stubs:
		if is_instance_valid(t) and t.get_parent() == null:
			t.free()
	var ran := passed + failed
	print("run_tests: %d passed, %d failed" % [passed, failed])
	var script_errors: int = error_counter.script_errors if error_counter else 0
	if script_errors > 0:
		for m in error_counter.messages:
			printerr("run_tests: SCRIPT ERROR ", m)
		printerr("run_tests: %d SCRIPT ERROR line(s) during the run, failing" % script_errors)
		quit(1)
		return
	if ran != EXPECTED_CHECKS:
		printerr("run_tests: %d of %d checks ran; %d skipped, failing" % [ran, EXPECTED_CHECKS, EXPECTED_CHECKS - ran])
		quit(3)
		return
	quit(1 if failed else 0)


# True only if every script loads, compiles (can_instantiate) and each global
# class_name is registered. Without .godot/ from --import the class names are
# unknown and world_source.gd / neighborhood_walk.gd fail to compile.
func scripts_load() -> bool:
	var ok := true
	StubHttp = load("res://tests/stub_http.gd") if ResourceLoader.exists("res://tests/stub_http.gd") else null
	StubSocket = load("res://tests/stub_socket.gd") if ResourceLoader.exists("res://tests/stub_socket.gd") else null
	WF = load("res://scripts/world_feed.gd") if ResourceLoader.exists("res://scripts/world_feed.gd") else null
	HT = load("res://scripts/headline_ticker.gd") if ResourceLoader.exists("res://scripts/headline_ticker.gd") else null
	CS = load("res://scripts/city_summary.gd") if ResourceLoader.exists("res://scripts/city_summary.gd") else null
	WO = load("res://scripts/world_overview.gd") if ResourceLoader.exists("res://scripts/world_overview.gd") else null
	for key in SCRIPT_PATHS:
		var path: String = SCRIPT_PATHS[key]
		var script: Variant = load(path) if ResourceLoader.exists(path) else null
		if script == null or not (script is GDScript):
			printerr("LOAD FAIL ", path, " (null)")
			ok = false
			continue
		if not script.can_instantiate():
			printerr("LOAD FAIL ", path, " (does not compile)")
			ok = false
			continue
	var known := {}
	for entry in ProjectSettings.get_global_class_list():
		known[entry["class"]] = true
	for c in GLOBAL_CLASSES:
		if not known.has(c):
			printerr("MISSING CLASS ", c)
			ok = false
	var preloaded := {"WL": WL, "WS": WS, "PD": PD, "NW": NW, "SH": StubHttp, "RS": RS, "WF": WF, "HT": HT, "CS": CS, "WO": WO, "SS": StubSocket}
	for key in preloaded:
		var ps: Variant = preloaded[key]
		if ps == null or not (ps is GDScript) or not ps.can_instantiate():
			printerr("LOAD FAIL preload ", SCRIPT_PATHS[key])
			ok = false
	return ok


func check(ok: bool, label: String) -> void:
	if ok:
		passed += 1
	else:
		failed += 1
		printerr("FAIL ", label)


func near(a: float, b: float) -> bool:
	return absf(a - b) <= tol


func near_list(a: Array, b: Array) -> bool:
	if a.size() != b.size():
		return false
	for i in a.size():
		if not near(a[i], b[i]):
			return false
	return true


func plots_for(id: String) -> Array:
	var kit := PD.kit(id)
	return WL.house_slots(4).map(func(h): return WL.house_plot(h, kit))


func test_house_plots(nations: Dictionary) -> void:
	for id in nations:
		var want: Dictionary = nations[id]
		var slots := WL.house_slots(4)
		for i in slots.size():
			check(near(slots[i].x, want.houses[i].x) and near(slots[i].z, want.houses[i].z), "houseSlots %s %d" % [id, i])
		var plots := plots_for(id)
		for i in plots.size():
			var got: Dictionary = plots[i]
			var exp: Dictionary = want.plots[i]
			var same := near(got.x, exp.x) and near(got.z, exp.z) and near_list(got.wall, exp.wall) and near(got.wallY, exp.wallY) and near_list(got.roof, exp.roof) and near(got.roofY, exp.roofY)
			same = same and ((got.sphere == null and exp.sphere == null) or (got.sphere != null and exp.sphere != null and near_list(got.sphere, exp.sphere)))
			check(same, "housePlot %s %d" % [id, i])
		check(near(WL.plot_reach(plots[0]), want.reach), "plotReach %s" % id)


func test_landmark_pieces(nations: Dictionary) -> void:
	for id in nations:
		var palette: Dictionary = PD.profile(id).palette
		var got := WL.landmark_pieces(PD.kit(id).landmark, palette.stone, palette.trim)
		var want: Array = nations[id].pieces
		check(got.size() == want.size(), "landmarkPieces count %s" % id)
		for i in mini(got.size(), want.size()):
			var g: Dictionary = got[i]
			var w: Dictionary = want[i]
			var color_int := String(g.color).substr(1).hex_to_int()
			var same: bool = g.shape == w.shape and color_int == int(w.color)
			for key in ["sx", "sy", "sz", "x", "y", "z"]:
				same = same and near(g[key], w[key])
			check(same, "landmarkPieces %s %d" % [id, i])


func test_steps(nations: Dictionary, steps: Array) -> void:
	var blockers := PD.blockers()
	for s in steps:
		var out := WL.step_walk(s.x, s.z, s.yaw, s.forward, s.strafe, plots_for(s.nation), nations[s.nation].reach, blockers)
		check(near(out.x, s.out.x) and near(out.z, s.out.z), "stepWalk %s (%s, %s)" % [s.nation, s.x, s.z])


func test_walks(nations: Dictionary, walks: Array) -> void:
	var blockers := PD.blockers()
	for w in walks:
		var plots := plots_for(w.nation)
		var x := 0.0
		var z := -2.0
		var yaw := 0.0
		var marks := {}
		for p in w.path:
			marks[int(p.i)] = p
		var ok := true
		for i in int(w.frames):
			var nxt := WL.step_walk(x, z, yaw, 1.0, 1.0 if i % 40 < 10 else 0.0, plots, nations[w.nation].reach, blockers)
			x = nxt.x
			z = nxt.z
			yaw += float(w.turn)
			if marks.has(i):
				ok = ok and near(x, marks[i].x) and near(z, marks[i].z)
		check(ok, "120-frame walk %s" % w.nation)


func test_world_source() -> void:
	var source := WS.from_fixture()
	check(source.is_fixture(), "fixture loads")
	var snap := source.snapshot()
	check(snap.get("type") == "world.snapshot" and int(snap.get("v", 0)) == 1 and snap.get("topic") == "world" and not snap.has("version") and not snap.has("payload"), "placeholder fixture adapted to §7.2: v 1, topic world, data")
	check(source.adapted == 4, "fixture snapshot plus three events adapted on load (%d)" % source.adapted)
	check(source.events().all(func(e): return int(e.get("v", 0)) == 1 and e.get("topic") == "world" and e.has("data")), "fixture events adapted to §7.2")
	check(int(snap.get("seq", -1)) == 1, "adapted fixture snapshot is seq 1 (ruling on #1727)")
	check(source.events().map(func(e): return int(e.seq)) == [2, 3, 4], "adapted fixture headlines are seq 2, 3, 4")
	var direct := WS.new()
	direct._accept({"v": 1, "type": "world.snapshot", "topic": "world", "seq": 1, "at": 1, "data": {"nations": [{"id": "aurelle", "capital": "Highspire"}]}})
	direct._accept({"v": 1, "type": "world.headline", "seq": 2, "at": 1, "data": {"id": 1}})
	check(direct.snapshot().get("data", {}).get("nations", []).size() == 1 and direct.events().size() == 1 and direct.adapted == 0, "§7.2 messages load as they are, topic optional")
	check(direct.nation("aurelle").get("capital") == "Highspire", "nation read from §7.2 data")
	var rules := WS.new()
	rules._accept({"v": 2, "type": "world.headline", "topic": "world", "seq": 1, "at": 1, "data": {}})
	rules._accept({"v": 1, "type": "world.future", "topic": "world", "seq": 2, "at": 1, "data": {}})
	rules._accept({"type": "world.headline"})
	check(rules.events().is_empty() and rules.skipped.map(func(k): return k.reason) == ["newer_major", "unknown_type", "malformed"], "newer v, unknown type and malformed are skipped with a reason")
	check(source.nation("aurelle").get("capital") == "Highspire", "aurelle capital from the snapshot")
	check(source.events().size() == 3 and source.skipped.is_empty(), "three headline events, none skipped")
	check(source.poll().is_empty(), "fixture never polls")
	var future := WS.new()
	future._accept({"type": "world.headline", "version": 99, "payload": {}})
	future._accept({"type": "walk.presence", "version": 1, "payload": {}})
	check(future.events().is_empty() and future.skipped.size() == 2, "unknown type or newer version is skipped")


func test_hint() -> void:
	check(WL.HINT == "W A S D walk · drag to look · Esc back", "visitor hint has no E talk")
	check(not WL.HINT.contains("E talk"), "no talk prompt in visitor mode")


func luminance(c: Color) -> float:
	var lin := func(v: float) -> float: return v / 12.92 if v <= 0.03928 else pow((v + 0.055) / 1.055, 2.4)
	return 0.2126 * lin.call(c.r) + 0.7152 * lin.call(c.g) + 0.0722 * lin.call(c.b)


func test_hud() -> void:
	var a := luminance(NW.HINT_FG)
	var b := luminance(NW.HINT_BG)
	var ratio := (maxf(a, b) + 0.05) / (minf(a, b) + 0.05)
	check(ratio >= 4.5, "hint contrast %.2f:1 is at least 4.5:1" % ratio)
	check(absf(ratio - 14.62) < 0.01, "hint contrast matches the web pill (14.62:1)")
	check(NW.TEXT_SCALES == [100, 125, 150], "text scale steps 100/125/150")
	for action in ["walk_forward", "walk_back", "walk_left", "walk_right", "walk_back_out"]:
		check(InputMap.has_action(action) and not InputMap.action_get_events(action).is_empty(), "remappable InputMap action %s" % action)


var stub: Node
## Template stubs made by the realtime tests (each live_case/_feed makes one and none is freed otherwise).
## Freed at the end so the exit leak count matches dev (QA3 nit on #1773).
var realtime_stubs: Array = []


func _stub(_host: Node) -> Node:
	var next: Node = StubHttp.new()
	next.reply_map = stub.reply_map
	next.log = stub.log
	stub.made.append(next)
	return next


func reply(result: int, code: int, headers: PackedStringArray, body: String) -> Dictionary:
	return {"result": result, "code": code, "headers": headers, "body": body}


const P1 := ["Content-Type: application/json", "Harimu-Protocol: 1"]
const VERSION_OK := '{"sha":"x","builtAt":"y","protocol":{"min":1,"max":1},"features":{"world-read-pure":true}}'


## One live case with world/live on: version reply, then world reply. Answers are keyed by path.
func live_case(version: Dictionary, world: Dictionary) -> WS:
	stub = StubHttp.new()
	stub.reply_map = {"/api/version": version, "/api/world": world}
	var source := WS.from_fixture()
	source.transport = _stub
	ProjectSettings.set_setting("harimu/world/live", true)
	await source.load_live(root)
	ProjectSettings.set_setting("harimu/world/live", false)
	return source


func world_calls() -> int:
	return stub.log.filter(func(u): return u.ends_with("/api/world")).size()


func expect_fallback(source: WS, fixture_snapshot: Dictionary, label: String, no_world := false) -> void:
	check(source.is_offline() and source.origin == "fixture", label + ": falls back to the fixture (" + source.fallback_reason + ")")
	check(source.snapshot() == fixture_snapshot, label + ": fixture snapshot kept")
	check(source.status_text().begins_with("Visitor · offline snapshot"), label + ": offline snapshot indicator")
	check(source.world_requests <= 1, label + ": at most one /api/world request")
	if no_world:
		check(world_calls() == 0 and source.world_requests == 0, label + ": no /api/world request")


func test_live() -> void:
	check(ProjectSettings.get_setting("harimu/world/live", null) == false, "project.godot default world/live=false")
	var fixture_snapshot: Dictionary = WS.from_fixture().snapshot()
	var raw := FileAccess.get_file_as_string(RAW)
	var world_ok := reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), raw)
	# live=false: no requests at all.
	stub = StubHttp.new()
	stub.reply_map = {"/api/version": reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), "/api/world": world_ok}
	var off := WS.from_fixture()
	off.transport = _stub
	await off.load_live(root)
	check(stub.log.is_empty() and off.version_requests == 0 and off.world_requests == 0, "live=false: no requests at all")
	expect_fallback(off, fixture_snapshot, "live=false")
	# Feature present: version check, then one live world read.
	var ok: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), world_ok)
	check(ok.origin == "live" and not ok.is_offline(), "feature present: live read")
	check(ok.snapshot() == fixture_snapshot, "feature present: /api/world maps to the fixture's §7.2 world.snapshot")
	check(ok.snapshot().get("topic") == "world" and int(ok.snapshot().get("v", 0)) == 1, "feature present: live snapshot is a §7.2 envelope on topic world")
	check(int(ok.snapshot().get("seq", -1)) == 1 and ok.events().map(func(e): return int(e.seq)) == [2, 3, 4], "feature present: live snapshot seq 1, headlines 2, 3, 4")
	check(ok.events().size() == 3 and ok.events()[0].type == "world.headline" and ok.events()[0].topic == "world", "feature present: worldEvents map to world.headline events on topic world")
	check(ok.status_text() == "Visitor · live", "feature present: no offline indicator")
	check(stub.log == ["https://preview.harimu.com/api/version", "https://preview.harimu.com/api/world"], "feature present: version first, then world, default base URL")
	check(stub.made.all(func(m): return m.headers.has("Harimu-Protocol: 1")) and is_equal_approx(stub.made[0].timeout, 8.0), "feature present: both requests send Harimu-Protocol: 1, 8 s timeout")
	check(ok.version_requests == 1 and ok.world_requests == 1, "feature present: one version and one world request")
	await ok.load_live(root)
	check(stub.log.size() == 2 and ok.world_requests == 1, "feature present: a second load_live sends nothing (no polling)")
	var mapped: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"protocol":{"min":1,"max":1},"features":{"worldSnapshot":true,"world-read-pure":true}}'), world_ok)
	check(mapped.origin == "live", "feature present in the server's features map beside other flags: live read")
	# Version gate failures: fixture, no /api/world request.
	var as_list: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"protocol":{"min":1,"max":1},"features":["world-read-pure"]}'), world_ok)
	expect_fallback(as_list, fixture_snapshot, "features as a list, not the map", true)
	var feature_false: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"protocol":{"min":1,"max":1},"features":{"world-read-pure":false}}'), world_ok)
	expect_fallback(feature_false, fixture_snapshot, "feature mapped to false", true)
	var version_wrong_header: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["Harimu-Protocol: 2"]), VERSION_OK), world_ok)
	expect_fallback(version_wrong_header, fixture_snapshot, "version header not 1", true)
	var no_feature: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"protocol":{"min":1,"max":1},"features":{"worldSnapshot":true}}'), world_ok)
	expect_fallback(no_feature, fixture_snapshot, "feature missing", true)
	var no_features: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"sha":"x","builtAt":"y"}'), world_ok)
	expect_fallback(no_features, fixture_snapshot, "no features (GRAY 133 off)", true)
	var no_header: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["Content-Type: application/json"]), VERSION_OK), world_ok)
	expect_fallback(no_header, fixture_snapshot, "version header missing", true)
	var v426: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 426, PackedStringArray(["Harimu-Protocol: 1"]), '{"reason":"protocol_unsupported"}'), world_ok)
	expect_fallback(v426, fixture_snapshot, "version 426", true)
	var vtimeout: WS = await live_case(reply(HTTPRequest.RESULT_TIMEOUT, 0, PackedStringArray(), ""), world_ok)
	expect_fallback(vtimeout, fixture_snapshot, "version timeout", true)
	var vbad: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), "{nope"), world_ok)
	expect_fallback(vbad, fixture_snapshot, "version bad JSON", true)
	# QA3 nits on #1759: truthy non-boolean feature values, features that are neither a map nor a list, lowercase header names.
	var str_true: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"protocol":{"min":1,"max":1},"features":{"world-read-pure":"true"}}'), world_ok)
	expect_fallback(str_true, fixture_snapshot, "feature value the string \"true\"", true)
	var num_one: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"protocol":{"min":1,"max":1},"features":{"world-read-pure":1}}'), world_ok)
	expect_fallback(num_one, fixture_snapshot, "feature value the number 1", true)
	var obj_value: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"protocol":{"min":1,"max":1},"features":{"world-read-pure":{}}}'), world_ok)
	expect_fallback(obj_value, fixture_snapshot, "feature value an object", true)
	var features_string: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"protocol":{"min":1,"max":1},"features":"world-read-pure"}'), world_ok)
	expect_fallback(features_string, fixture_snapshot, "features a string", true)
	var features_number: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"protocol":{"min":1,"max":1},"features":1}'), world_ok)
	expect_fallback(features_number, fixture_snapshot, "features a number", true)
	var features_null: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"protocol":{"min":1,"max":1},"features":null}'), world_ok)
	expect_fallback(features_null, fixture_snapshot, "features null", true)
	check(WS.has_pure_read({"world-read-pure": true}), "has_pure_read: boolean true counts")
	check(not WS.has_pure_read({"world-read-pure": "true"}) and not WS.has_pure_read({"world-read-pure": 1}) and not WS.has_pure_read({"world-read-pure": 1.0}), "has_pure_read: truthy non-boolean values do not count")
	check(not WS.has_pure_read("world-read-pure") and not WS.has_pure_read(1) and not WS.has_pure_read(null), "has_pure_read: features as a string, a number or null do not count")
	# HTTP header names are case-insensitive; preview sends `harimu-protocol: 1`.
	var lower_version: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["content-type: application/json", "harimu-protocol: 1"]), VERSION_OK), reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["content-type: application/json", "harimu-protocol: 1"]), raw))
	check(lower_version.origin == "live" and lower_version.world_requests == 1, "lowercase harimu-protocol header on /api/version and /api/world: live read")
	var mixed_world: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["HARIMU-PROTOCOL: 1"]), VERSION_OK), reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["harimu-protocol: 1"]), raw))
	check(mixed_world.origin == "live", "uppercase version header and lowercase world header: live read")
	var lower_wrong: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["harimu-protocol: 2"]), VERSION_OK), world_ok)
	expect_fallback(lower_wrong, fixture_snapshot, "lowercase harimu-protocol: 2 on /api/version", true)
	check(WS.response_protocol(PackedStringArray(["harimu-protocol: 1"])) == "1" and WS.response_protocol(PackedStringArray(["HARIMU-PROTOCOL: 1"])) == "1", "response_protocol matches the header name in any case")
	# World read failures after the gate passed.
	var timed_out: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), reply(HTTPRequest.RESULT_TIMEOUT, 0, PackedStringArray(), ""))
	expect_fallback(timed_out, fixture_snapshot, "world timeout")
	var world_no_header: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["Content-Type: application/json"]), raw))
	expect_fallback(world_no_header, fixture_snapshot, "world header missing")
	var wrong: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["Harimu-Protocol: 2"]), raw))
	expect_fallback(wrong, fixture_snapshot, "world wrong version")
	var refused: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), reply(HTTPRequest.RESULT_SUCCESS, 426, PackedStringArray(P1), '{"reason":"protocol_unsupported"}'))
	expect_fallback(refused, fixture_snapshot, "world 426")
	var bad: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), "{not json"))
	expect_fallback(bad, fixture_snapshot, "world bad JSON")
	var shape: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"nations": "none"}'))
	expect_fallback(shape, fixture_snapshot, "world wrong shape")
	var down: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), reply(HTTPRequest.RESULT_SUCCESS, 503, PackedStringArray(P1), raw))
	expect_fallback(down, fixture_snapshot, "world 503")


func test_resident_spots(by_count: Dictionary) -> void:
	for key in by_count:
		var want: Array = by_count[key]
		var got := WL.resident_spots(int(key))
		check(got.size() == want.size(), "residentSpots %s count" % key)
		for i in mini(got.size(), want.size()):
			check(near(got[i].x, want[i].x) and near(got[i].z, want[i].z), "residentSpots %s #%d" % [key, i])


func test_residents_fixture() -> void:
	# The AI sample is test input only; the scene never loads it by itself (ARC ruling on #1762).
	var sample := RS.sample_cities()
	var cities: Dictionary = sample.get("cities", {})
	check(cities.size() == 10, "AI sample covers 10 nations")
	var world := WS.from_fixture()
	check(int(sample.get("source", {}).get("nowSeconds", 0)) == int(world.snapshot().get("at", -1)), "AI sample uses the world fixture clock")
	var counts := {"aurelle": 3, "kindle": 3, "korund": 3, "meridian": 0, "confluence": 0, "ilmar": 0, "hoarvale": 0, "varkand": 0, "veldwood": 0, "fulmara": 0}
	for id in counts:
		check(RS.sample_for(id).size() == counts[id], "%s capital sample has %d AI residents" % [id, counts[id]])
	var names := func(id: String) -> Array: return RS.sample_for(id).map(func(r): return r.name)
	check(names.call("aurelle") == ["Aelis of Windrest", "Sieran Vale", "Corwen Highmere"], "aurelle AI sample is the Highspire Notable sample")
	check(names.call("kindle") == ["Kaya Tarrek", "Mara Vale", "Odo Brasswell"], "kindle AI sample is the Forgehaven Notable sample")
	check(names.call("korund") == ["Vardo Krel", "Strova Gren", "Gruna Toss"], "korund AI sample is the Stonehearth Notable sample")
	check(cities.get("aurelle", {}).get("cityId") == "highspire" and cities.get("kindle", {}).get("cityId") == "forgehaven", "AI sample is for the capital city id")
	var all_ai := true
	var none_you := true
	for id in counts:
		for r in RS.sample_for(id):
			all_ai = all_ai and r.get("kind") == "ai"
			none_you = none_you and r.get("you") == false
	check(all_ai, "AI sample rows are all AI")
	check(none_you, "no AI sample row is 'you'")
	check(RS.sample_for("atlantis").is_empty(), "unknown nation has no sample residents")
	# The server list: GET /api/city coResidents, in web order.
	var aurelle := RS.sample_for("aurelle")
	check(RS.from_city_account({"coResidents": aurelle}) == aurelle, "server list: coResidents rows are taken as returned")
	check(RS.from_city_account({"coResidents": []}).is_empty(), "server list: empty coResidents gives no residents")
	check(RS.from_city_account({"error": "Sign in"}).is_empty() and RS.from_city_account(null).is_empty(), "server list: a 401 body or no body gives no residents")
	check(RS.from_city_account({"coResidents": "none"}).is_empty(), "server list: coResidents that is not an array gives no residents")
	var human := {"key": "h:0", "name": "Citizen", "nationId": "aurelle", "kind": "human", "status": "idle", "you": true}
	var mixed := RS.from_city_account({"coResidents": [human, "junk", {"key": "x"}] + aurelle})
	check(mixed.size() == 4 and mixed[0] == human and mixed[1] == aurelle[0], "server list: humans first, malformed rows dropped")


func _scene(id: String, inject: Variant = null) -> Node3D:
	var scene: Node3D = load("res://scenes/neighborhood_walk.tscn").instantiate()
	scene.nation_id = id
	scene.server_residents = inject
	# Headless windows are 64x64; the scene goes in a 1280x800 SubViewport, the project's window size.
	if tag_viewport == null:
		tag_viewport = SubViewport.new()
		tag_viewport.size = Vector2i(1280, 800)
		root.add_child(tag_viewport)
	tag_viewport.add_child(scene)
	return scene


func _drop(scene: Node) -> void:
	scene.get_parent().remove_child(scene)
	scene.free()


func test_resident_scene() -> void:
	# ARC ruling on #1762: with no server resident list the walk shows no residents, for every nation.
	for id in ["aurelle", "kindle", "korund", "meridian"]:
		var scene := _scene(id)
		check(scene.residents.is_empty() and scene.resident_nodes.is_empty(), "%s: no server resident list, so no residents are drawn" % id)
		check(scene.plots.size() == 4 and scene.avatar != null and near(scene.avatar.position.z, -2.0), "%s: 4 houses and the walker at spawn" % id)
		_drop(scene)
	# Test-injected server lists, in the GET /api/city shape.
	for id in ["aurelle", "kindle", "korund", "meridian"]:
		var people := RS.sample_for(id)
		var scene := _scene(id, RS.from_city_account({"coResidents": people}))
		var spots := WL.resident_spots(people.size())
		check(scene.resident_nodes.size() == people.size(), "%s injected: one capsule per resident (%d)" % [id, people.size()])
		var mark := Color(PD.crest(id).get("mark", "#d0ad54"))
		var placed := true
		var colored := true
		var named := true
		for i in scene.resident_nodes.size():
			var node: MeshInstance3D = scene.resident_nodes[i]
			placed = placed and near(node.position.x, spots[i].x) and near(node.position.y, 0.7) and near(node.position.z, spots[i].z)
			colored = colored and node.material_override.albedo_color.is_equal_approx(mark)
			named = named and node.get_meta("resident").name == people[i].name
		check(placed, "%s injected: residents stand on the residentSpots ring at y 0.7" % id)
		check(colored, "%s injected: AI residents use the crest mark colour" % id)
		check(named, "%s injected: resident capsules carry their resident row" % id)
		check(scene.plots.size() == 4, "%s injected: keeps 4 houses" % id)
		_drop(scene)
	# A human resident from the server takes the palette trim, as on the web.
	var human := {"key": "h:0", "name": "Citizen", "nationId": "kindle", "kind": "human", "status": "idle", "you": true}
	var scene := _scene("kindle", [human] + RS.sample_for("kindle"))
	var trim := Color(PD.profile("kindle").palette.trim)
	check(scene.resident_nodes.size() == 4 and scene.resident_nodes[0].material_override.albedo_color.is_equal_approx(trim), "kindle injected: a human resident uses the palette trim")
	check(scene.plots.size() == 4, "kindle injected: 4 residents keep 4 houses")
	_drop(scene)


func test_tag_vectors(v: Dictionary) -> void:
	check(near(WL.TAG_Y, v.tagY), "walkTagY matches the TS (1.145)")
	var cameras := {}
	for c in v.tagCameras:
		cameras[c.name] = c
	for case in v.tagPositions:
		var camera: Dictionary
		var spots: Array
		if case.camera == "level":
			camera = {"x": 0, "y": WL.TAG_Y, "z": 5, "lx": 0, "ly": WL.TAG_Y, "lz": 0, "fov": 55}
			spots = case.spots
		else:
			camera = cameras[case.camera]
			spots = WL.resident_spots(int(case.count))
		var got := WL.walk_tag_positions(camera, spots, spots.size(), case.viewport.width, case.viewport.height)
		var want: Array = case.placed
		var same: bool = got.size() == want.size()
		for i in mini(got.size(), want.size()):
			var depth_same: bool = (is_inf(got[i].depth) and is_inf(float(want[i].depth))) or near(got[i].depth, want[i].depth)
			same = same and near(got[i].x, want[i].x) and near(got[i].y, want[i].y) and got[i].show == want[i].show and depth_same
		check(same, "walkTagPositions %s count %s %sx%s" % [case.camera, case.count, case.viewport.width, case.viewport.height])
	var behind := WL.walk_tag_positions({"x": 0, "y": WL.TAG_Y, "z": 5, "lx": 0, "ly": WL.TAG_Y, "lz": 0, "fov": 55}, [{"x": 0, "z": 6}], 1, 800, 600)
	check(not behind[0].show, "a tag behind the camera is hidden")
	for case in v.tagHidden:
		var rects: Array = []
		for r in case.rects:
			rects.append(null if r == null else Rect2(r.left, r.top, r.right - r.left, r.bottom - r.top))
		var hidden := WL.walk_tag_hidden(case.placed, rects)
		var want: Array = case.hidden.map(func(i): return int(i))
		var keys: Array = hidden.keys()
		keys.sort()
		want.sort()
		check(keys == want, "walkTagHidden hides %s" % [want])
	for case in v.tagText:
		check(WL.walk_tag_text(case.resident) == case.text, "walkTagText %s" % case.text)


func _tag_rect(pill: Control) -> Rect2:
	return Rect2(pill.position, pill.size)


func test_tag_scene() -> void:
	for id in ["aurelle", "kindle", "korund"]:
		var people := RS.sample_for(id)
		var scene := _scene(id, people)
		scene._place_camera()
		scene._update_tags()
		check(scene.tag_nodes.size() == people.size(), "%s: one name tag per resident" % id)
		var texts_ok := true
		for i in scene.tag_nodes.size():
			var label: Label = scene.tag_nodes[i].get_child(0)
			texts_ok = texts_ok and label.text == WL.walk_tag_text(people[i]) and label.text.ends_with(" · AI citizen")
		check(texts_ok, "%s: tag text is '<name> · AI citizen'" % id)
		var shown: int = scene.tag_nodes.filter(func(p): return p.visible).size()
		check(shown == people.size(), "%s: all %d tags shown at spawn" % [id, people.size()])
		var walker: Rect2 = scene._walker_rect()
		var clear := true
		for pill in scene.tag_nodes:
			if pill.visible and _tag_rect(pill).intersects(walker):
				clear = false
		check(clear, "%s: no tag overlaps the walker at spawn" % id)
		var first: Control = scene.tag_nodes[0]
		check(first.visible and first.position.y + first.size.y <= walker.position.y - scene.TAG_GAP + 0.01, "%s: the nearest resident's tag sits above the walker" % id)
		var spots := WL.resident_spots(people.size())
		var view: Vector2 = scene.get_viewport().get_visible_rect().size
		var placed := WL.walk_tag_positions(scene._tag_camera(), spots, people.size(), view.x, view.y)
		var anchored := true
		for i in [1, 2]:
			var pill: Control = scene.tag_nodes[i]
			anchored = anchored and absf(pill.position.x + pill.size.x / 2.0 - placed[i].x) <= 0.01 and absf(pill.position.y + pill.size.y - placed[i].y) <= 0.01
		check(anchored, "%s: side tags sit with their bottom centre on the capsule top" % id)
		var style: StyleBoxFlat = scene.tag_nodes[0].get_theme_stylebox("panel")
		check(style.bg_color.is_equal_approx(NW.HINT_BG) and style.border_color.is_equal_approx(NW.HINT_FG) and style.border_width_left == 2, "%s: tag plate #0b1c24 with a 2 px #f6ead3 outline" % id)
		check(scene.resident_rims.size() == people.size(), "%s: one rim per resident" % id)
		var rim_ok := true
		for i in scene.resident_rims.size():
			var rim: MeshInstance3D = scene.resident_rims[i]
			var m: StandardMaterial3D = rim.material_override
			rim_ok = rim_ok and m.albedo_color.is_equal_approx(NW.RIM_COLOR) and m.cull_mode == BaseMaterial3D.CULL_FRONT and rim.scale.x > 1.0 and rim.position.is_equal_approx(scene.resident_nodes[i].position)
		check(rim_ok, "%s: rims are dark #0b1c24 inverted hulls around each resident" % id)
		check(scene.resident_outer_rims.size() == people.size(), "%s: one light outer rim per resident" % id)
		var outer_ok := true
		for i in scene.resident_outer_rims.size():
			var outer: MeshInstance3D = scene.resident_outer_rims[i]
			var om: StandardMaterial3D = outer.material_override
			outer_ok = outer_ok and om.albedo_color.is_equal_approx(NW.RIM_OUTER_COLOR) and om.cull_mode == BaseMaterial3D.CULL_FRONT and outer.scale.x > scene.resident_rims[i].scale.x and outer.position.is_equal_approx(scene.resident_nodes[i].position)
		check(outer_ok, "%s: outer rims are light #f6ead3 inverted hulls outside the dark rim" % id)
		_drop(scene)
	var empty := _scene("aurelle")
	check(empty.tag_nodes.is_empty() and empty.resident_rims.is_empty() and empty.resident_outer_rims.is_empty(), "visitor: no residents, so no tags or rims")
	_drop(empty)
	var contrast := func(a: Color, b: Color) -> float:
		var la := luminance(a)
		var lb := luminance(b)
		return (maxf(la, lb) + 0.05) / (minf(la, lb) + 0.05)
	check(contrast.call(NW.HINT_FG, NW.HINT_BG) >= 4.5, "tag text on plate %.2f:1 >= 4.5:1" % contrast.call(NW.HINT_FG, NW.HINT_BG))
	# Two-tone resident rim, measured grounds and resident bodies from the 1280x800 screenshots.
	var grounds := {"aurelle": Color8(163, 151, 115), "kindle": Color8(67, 66, 53), "korund": Color8(82, 85, 67)}
	var bodies := {"aurelle": Color8(151, 145, 129), "kindle": Color8(127, 116, 93), "korund": Color8(130, 120, 96)}
	for id in grounds:
		var vs_ground: float = maxf(contrast.call(NW.RIM_COLOR, grounds[id]), contrast.call(NW.RIM_OUTER_COLOR, grounds[id]))
		check(vs_ground >= 3.0, "%s: a rim band vs ground %.2f:1 >= 3:1" % [id, vs_ground])
		var vs_body: float = maxf(contrast.call(NW.RIM_COLOR, bodies[id]), contrast.call(NW.RIM_OUTER_COLOR, bodies[id]))
		check(vs_body >= 3.0, "%s: a rim band vs body %.2f:1 >= 3:1" % [id, vs_body])
	check(contrast.call(NW.RIM_OUTER_COLOR, NW.RIM_COLOR) >= 3.0, "light outer rim vs dark inner rim %.2f:1 >= 3:1" % contrast.call(NW.RIM_OUTER_COLOR, NW.RIM_COLOR))
	check(contrast.call(NW.HINT_FG, NW.RIM_COLOR) >= 4.5, "tag outline against plate %.2f:1 >= 4.5:1" % contrast.call(NW.HINT_FG, NW.RIM_COLOR))


func test_test_residents_flag() -> void:
	check(NW.test_residents_enabled({}, true) == false, "--test-residents absent: no injection")
	check(NW.test_residents_enabled({"test-residents": "true"}, true) == true, "--test-residents in a debug build: injection")
	for off in ["false", "0", "off", "FALSE"]:
		check(NW.test_residents_enabled({"test-residents": off}, true) == false, "--test-residents=%s turns it off" % off)
	check(NW.test_residents_enabled({"test-residents": "true"}, false) == false, "--test-residents does nothing outside debug builds")
	check(OS.is_debug_build(), "the test runner is a debug build, so --test-residents works for screenshots")


func _key(code: Key) -> InputEventKey:
	var e := InputEventKey.new()
	e.physical_keycode = code
	e.keycode = code
	e.pressed = true
	return e


func _esc() -> InputEventAction:
	var e := InputEventAction.new()
	e.action = "walk_back_out"
	e.pressed = true
	return e


func test_talk_logic() -> void:
	var spots := WL.resident_spots(3)
	check(WL.nearest_resident(0.0, -2.0, spots) == 0, "nearestResident: at spawn the first resident (1.2 ahead) is in range")
	check(WL.nearest_resident(0.0, 0.0, spots) == -1, "nearestResident: the centre is 3.2 from every spot, out of the 1.7 range")
	check(WL.nearest_resident(0.0, -2.0, spots, 1.7, 0) == -1, "nearestResident: skip leaves out that resident")
	check(WL.nearest_resident(0.0, -3.2 + 1.7, spots) == 0, "nearestResident: exactly 1.7 away is in range")
	check(WL.nearest_resident(0.0, -3.2 + 1.71, spots) == -1, "nearestResident: 1.71 away is out of range")
	var people := RS.sample_for("aurelle")
	check(WL.walk_talk_prompt(0, people) == "E · Talk to %s" % people[0].name, "walkTalkPrompt names the nearest resident")
	check(WL.walk_talk_prompt(-1, people) == "W A S D walk · drag to look · E talk · Esc back", "walkTalkPrompt falls back to the walk hint")
	check(WL.walk_talk_prompt(-1, people).contains("E talk"), "E talk appears in the hint when residents are present")
	check(not WL.walk_talk_prompt(-1, []).contains("E talk") and WL.walk_talk_prompt(-1, []) == WL.HINT, "an empty resident list gets no E talk")
	var only_you := [{"key": "h:0", "name": "Citizen", "nationId": "aurelle", "kind": "human", "status": "idle", "you": true}]
	check(not WL.has_talkable_resident(only_you) and not WL.walk_talk_prompt(-1, only_you).contains("E talk"), "a list with only the viewer's own resident gets no E talk")
	check(WL.walk_talk_prompt(9, people) == WL.WALK_HINT, "walkTalkPrompt: an index past the list gives the walk hint")
	check(WL.resident_status_label("working") == "Working" and WL.resident_status_label("idle") == "Idle" and WL.resident_status_label("") == "", "residentStatusLabel capitalises the stored status")
	var working: Array = people.filter(func(p): return p.status == "working")
	var idle: Array = people.filter(func(p): return p.status == "idle")
	check(not working.is_empty() and WL.resident_card_line(working[0]) == "AI citizen · Working", "card line shows the stored working status")
	check(not idle.is_empty() and WL.resident_card_line(idle[0]) == "AI citizen · Idle", "card line shows the stored idle status")
	var human := {"key": "h:0", "name": "Citizen", "nationId": "aurelle", "kind": "human", "status": "idle", "you": true}
	check(WL.resident_card_line(human) == "Citizen (you) · Idle", "card line: a human citizen marked (you)")


func test_talk_scene() -> void:
	for id in ["aurelle", "kindle", "korund"]:
		var people := RS.sample_for(id)
		var scene := _scene(id, people)
		scene._place_camera()
		scene._update_prompt()
		check(scene.near == 0 and scene.hint_label.text == "E · Talk to %s" % people[0].name, "%s: spawn prompt is 'E · Talk to %s'" % [id, people[0].name])
		check(not scene.talk_card.visible and scene.talking == -1, "%s: no card before talking" % id)
		scene._unhandled_input(_key(KEY_E))
		check(scene.talking == 0 and scene.talk_card.visible, "%s: E opens the nearest resident's card" % id)
		check(scene.talk_name.text == people[0].name and scene.talk_line.text == "AI citizen · %s" % WL.resident_status_label(people[0].status), "%s: card shows the name and the stored status (%s)" % [id, scene.talk_line.text])
		check(scene.talk_close.has_focus(), "%s: opening the card moves focus to Close" % id)
		var before := Vector2(scene.x, scene.z)
		Input.action_press("walk_forward")
		scene._process(0.016)
		Input.action_release("walk_forward")
		check(Vector2(scene.x, scene.z).is_equal_approx(before), "%s: walk keys do nothing while the card is open" % id)
		scene._unhandled_input(_esc())
		check(scene.talking == -1 and not scene.talk_card.visible and not scene.talk_close.has_focus(), "%s: Esc closes the card" % id)
		scene.open_talk(1)
		check(scene.talking == 1 and scene.talk_name.text == people[1].name, "%s: a card can open for another resident" % id)
		var badge_text: Label = scene.talk_badge.get_child(0)
		check(people[0].kind == "ai" and scene.talk_badge.visible and badge_text.text == "AI" and scene.talk_badge.tooltip_text == "AI citizen" and scene.talk_badge.accessibility_name == "AI citizen", "%s: AI resident card shows the AI badge beside the name, labelled AI citizen" % id)
		check(scene.talk_badge.get_parent() == scene.talk_name.get_parent() and scene.talk_badge.get_index() > scene.talk_name.get_index(), "%s: the AI badge sits beside the name" % id)
		check(scene.talk_line.text.begins_with("AI citizen · "), "%s: the card keeps the AI citizen status line" % id)
		scene.talk_close.pressed.emit()
		check(scene.talking == -1 and not scene.talk_card.visible, "%s: the Close button closes the card" % id)
		# Walk away: out of range, the hint is the walk hint and E does nothing.
		scene.x = 0.0
		scene.z = 0.0
		scene._update_prompt()
		scene._unhandled_input(_key(KEY_E))
		check(scene.near == -1 and scene.hint_label.text == WL.WALK_HINT and scene.talking == -1, "%s: away from residents, the walk hint shows and E opens nothing" % id)
		_drop(scene)
	var visitor := _scene("aurelle")
	visitor._update_prompt()
	visitor._unhandled_input(_key(KEY_E))
	check(visitor.hint_label.text == WL.HINT and not visitor.hint_label.text.contains("E talk") and visitor.talking == -1 and not visitor.talk_card.visible, "visitor: no residents, so no talk prompt and E opens nothing")
	_drop(visitor)
	var human := {"key": "h:1", "name": "Citizen", "nationId": "kindle", "kind": "human", "status": "idle", "you": false}
	var mixed := _scene("kindle", [human] + RS.sample_for("kindle"))
	mixed.open_talk(0)
	check(not mixed.talk_badge.visible, "a human resident's card has no AI badge")
	mixed.open_talk(1)
	check(mixed.talk_badge.visible, "an AI resident's card after a human one shows the AI badge")
	_drop(mixed)
	check(contrast_ratio(NW.AI_BADGE_FG, NW.AI_BADGE_BG) >= 4.5, "AI badge text %.2f:1 >= 4.5:1" % contrast_ratio(NW.AI_BADGE_FG, NW.AI_BADGE_BG))
	check(contrast_ratio(NW.HINT_FG, NW.HINT_BG) >= 4.5, "prompt and card text on #0b1c24 %.2f:1 >= 4.5:1" % contrast_ratio(NW.HINT_FG, NW.HINT_BG))


func contrast_ratio(a: Color, b: Color) -> float:
	var la := luminance(a)
	var lb := luminance(b)
	return (maxf(la, lb) + 0.05) / (minf(la, lb) + 0.05)


func _mouse(at: Vector2, pressed: bool) -> InputEventMouseButton:
	var e := InputEventMouseButton.new()
	e.button_index = MOUSE_BUTTON_LEFT
	e.pressed = pressed
	e.position = at
	return e


func test_talk_click() -> void:
	var people := RS.sample_for("kindle")
	var scene := _scene("kindle", people)
	scene._place_camera()
	var side: Vector2 = scene.camera.unproject_position(scene.resident_nodes[2].global_position)
	scene._unhandled_input(_mouse(side, true))
	scene._unhandled_input(_mouse(side, false))
	check(scene.talking == 2 and scene.talk_name.text == people[2].name, "a click on a resident opens that resident's card")
	scene.close_talk()
	# A drag that starts on a resident turns the view and does not talk.
	scene._unhandled_input(_mouse(side, true))
	var motion := InputEventMouseMotion.new()
	motion.relative = Vector2(30, 0)
	scene._unhandled_input(motion)
	scene._unhandled_input(_mouse(side + Vector2(30, 0), false))
	check(scene.talking == -1, "a drag across a resident does not open the card")
	scene.yaw = 0.0
	scene._place_camera()
	var ground := Vector2(20, 780)
	scene._unhandled_input(_mouse(ground, true))
	scene._unhandled_input(_mouse(ground, false))
	check(scene.talking == -1, "a click on the ground opens nothing")
	_drop(scene)



func test_talk_viewer() -> void:
	var me := {"key": "h:0", "name": "Me", "nationId": "aurelle", "kind": "human", "status": "idle", "you": true}
	# Only the viewer: at spawn, no prompt, E opens nothing, and the hint has no E talk.
	var alone := _scene("aurelle", [me])
	alone._place_camera()
	alone._update_prompt()
	alone._unhandled_input(_key(KEY_E))
	check(alone.viewer_index() == 0 and alone.near == -1 and alone.hint_label.text == WL.HINT and not alone.hint_label.text.contains("E talk"), "only the viewer: the spawn hint has no E talk")
	check(alone.talking == -1 and not alone.talk_card.visible, "only the viewer: E at spawn opens nothing")
	_drop(alone)
	# The viewer first in a mixed list: at spawn only the viewer's spot (0, -3.2) is within 1.7, so there is no prompt.
	var people := RS.sample_for("aurelle")
	var mixed := _scene("aurelle", [me] + people)
	mixed._place_camera()
	mixed._update_prompt()
	mixed._unhandled_input(_key(KEY_E))
	check(mixed.viewer_index() == 0 and mixed.near == -1 and not mixed.hint_label.text.begins_with("E · Talk to Me") and mixed.talking == -1, "viewer first: at spawn the viewer is skipped, so no prompt and E opens nothing")
	# Stand next to the nearest non-viewer resident's spot: the prompt and E go to that resident, not the viewer.
	var spots := WL.resident_spots(mixed.residents.size())
	var best := 1
	for i in range(2, spots.size()):
		if Vector2(spots[i].x, spots[i].z).distance_to(Vector2(0.0, -2.0)) < Vector2(spots[best].x, spots[best].z).distance_to(Vector2(0.0, -2.0)):
			best = i
	mixed.x = spots[best].x
	mixed.z = spots[best].z + 0.8
	mixed._place_camera()
	mixed._update_prompt()
	check(mixed.near == best and mixed.hint_label.text == "E · Talk to %s" % people[best - 1].name, "viewer first: next to a non-viewer resident, the prompt names that resident (%s)" % mixed.hint_label.text)
	mixed._unhandled_input(_key(KEY_E))
	check(mixed.talking == best and mixed.talk_name.text == people[best - 1].name, "viewer first: E opens that non-viewer resident's card")
	mixed.close_talk()
	# Click-to-talk on the viewer's own capsule opens its card, as the web click does (no self skip there).
	var own: Vector2 = mixed.camera.unproject_position(mixed.resident_nodes[0].global_position)
	mixed._unhandled_input(_mouse(own, true))
	mixed._unhandled_input(_mouse(own, false))
	check(mixed.talking == 0 and mixed.talk_name.text == "Me (you)", "a click on the viewer's own capsule opens the viewer's card, as on the web")
	_drop(mixed)


func _scene_unset() -> Node3D:
	var scene: Node3D = load("res://scenes/neighborhood_walk.tscn").instantiate()
	if tag_viewport == null:
		tag_viewport = SubViewport.new()
		tag_viewport.size = Vector2i(1280, 800)
		root.add_child(tag_viewport)
	tag_viewport.add_child(scene)
	return scene


func test_default_nation() -> void:
	var saved: Variant = ProjectSettings.get_setting("harimu/walk/nation", "aurelle")
	var scene := _scene_unset()
	check(scene.nation_id == str(ProjectSettings.get_setting("harimu/walk/nation")), "no --nation and no preset nation: the walk uses the [harimu] walk/nation project setting")
	_drop(scene)
	ProjectSettings.set_setting("harimu/walk/nation", "kindle")
	scene = _scene_unset()
	check(scene.nation_id == "kindle", "the default nation comes from the [harimu] walk/nation project setting, not a hardcoded aurelle")
	_drop(scene)
	scene = _scene("aurelle")
	check(scene.nation_id == "aurelle", "a nation set before the node enters the tree is kept, even when it is aurelle")
	_drop(scene)
	ProjectSettings.set_setting("harimu/walk/nation", saved)


# --- #1729 realtime world feed and headline ticker ---

const RAW_SNAPSHOT := "res://fixtures/raw/preview-api-world-snapshot-2026-12-16T2258Z.json"
var StubSocket: GDScript
var sockets: Array = []
var next_connect_result := OK


func _new_socket() -> RefCounted:
	var s: RefCounted = StubSocket.new()
	s.connect_result = next_connect_result
	sockets.append(s)
	return s


## Real captured headlines: the fixture's world.headline items (one capture of GET /api/world on preview).
func fixture_headlines() -> Array:
	return WS.from_fixture().events().map(func(e): return e.data)


func _env(type: String, seq: int, data: Variant, topic := "world", v := 1) -> Dictionary:
	var out := {"v": v, "type": type, "seq": seq, "at": 1797460000, "data": data}
	if topic != "":
		out["topic"] = topic
	return out


func _feed(snapshot_reply: Dictionary = {}) -> RefCounted:
	sockets = []
	next_connect_result = OK
	stub = StubHttp.new()
	realtime_stubs.append(stub)
	var body := FileAccess.get_file_as_string(RAW_SNAPSHOT)
	stub.reply_map = {"/api/world/snapshot": snapshot_reply if not snapshot_reply.is_empty() else reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), body)}
	var feed: RefCounted = WF.new()
	feed.base_url = "https://preview.harimu.com"
	feed.socket_factory = _new_socket
	feed.http_transport = _stub
	feed.jitter = func(seconds: float) -> float: return seconds
	return feed


## Waits for the last stub HTTP request to answer (the stub answers deferred).
func _http_answered() -> void:
	await stub.made[-1].request_completed


func snapshot_calls() -> int:
	return stub.log.filter(func(u): return u.ends_with("/api/world/snapshot")).size()


func test_feed_gate() -> void:
	var on := {"realtimeWorld": true}
	check(WF.gate(false, false, "1", on) != "", "realtime gate: world/live=false keeps it off even with realtimeWorld: true")
	check(WF.gate(true, true, "1", on) != "", "realtime gate: --offline, shot or bench keeps it off")
	check(WF.gate(true, false, "", on) != "", "realtime gate: no Harimu-Protocol header on the version response keeps it off")
	check(WF.gate(true, false, "2", on) != "", "realtime gate: Harimu-Protocol: 2 keeps it off")
	for bad in [null, [], ["realtimeWorld"], "realtimeWorld", 1, {}, {"realtimeWorld": false}, {"realtimeWorld": "true"}, {"realtimeWorld": 1}, {"realtimeWorld": {}}, {"world-read-pure": true}, {"realtimePresence": true}]:
		check(WF.gate(true, false, "1", bad) != "", "realtime gate: features %s keeps it off" % JSON.stringify(bad))
	check(WF.gate(true, false, "1", on) == "", "realtime gate: world/live=true, Harimu-Protocol: 1 and realtimeWorld: true open it")
	check(WF.gate(true, false, "1", {"realtimeWorld": true, "world-read-pure": false}) == "", "realtime gate: realtimeWorld does not need world-read-pure")
	var opened := 0
	for live in [false, true]:
		for protocol in ["", "1"]:
			for feature in [false, true]:
				if WF.gate(live, false, protocol, {"realtimeWorld": feature}) == "":
					opened += 1
	check(opened == 1, "realtime gate: of the 8 live/header/feature combinations only all three open it")
	check(WS.has_feature({"realtimeWorld": true}, "realtimeWorld") and WS.has_pure_read({"world-read-pure": true}) and not WS.has_pure_read({"realtimeWorld": true}), "has_feature is the same map-bool rule as world-read-pure")
	var closed := _feed()
	closed.start(root, WF.gate(false, false, "", null))
	closed.step(1.0)
	check(closed.state == "off" and sockets.is_empty() and closed.http_reads == 0, "gate closed: no socket and no snapshot read")
	check(WF.socket_url("https://preview.harimu.com") == "wss://preview.harimu.com/api/realtime" and WF.socket_url("http://localhost:8787") == "ws://localhost:8787/api/realtime", "socket URL: https becomes wss, http becomes ws, path /api/realtime")


func test_feed_version_gate() -> void:
	var both := '{"protocol":{"min":1,"max":1},"features":{"world-read-pure":true,"realtimeWorld":true}}'
	var world := reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), FileAccess.get_file_as_string(RAW))
	var source: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), both), world)
	realtime_stubs.append(stub)
	check(WF.gate(true, false, source.version_protocol, source.version_features) == "", "version read with Harimu-Protocol: 1 and realtimeWorld: true opens the realtime gate")
	source = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["Content-Type: application/json"]), both), world)
	realtime_stubs.append(stub)
	check(WF.gate(true, false, source.version_protocol, source.version_features) != "", "version read without the Harimu-Protocol header keeps the realtime gate closed")
	source = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["content-type: application/json", "harimu-protocol: 1"]), '{"features":{"realtimeWorld":true}}'), world)
	realtime_stubs.append(stub)
	check(WF.gate(true, false, source.version_protocol, source.version_features) == "" and source.is_offline(), "lowercase header and realtimeWorld without world-read-pure: realtime gate open, /api/world stays on the fixture")
	source = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), world)
	realtime_stubs.append(stub)
	check(WF.gate(true, false, source.version_protocol, source.version_features) != "", "version features without realtimeWorld (today's preview): realtime gate closed")


func test_feed_stream() -> void:
	var items := fixture_headlines()
	var raw: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(RAW_SNAPSHOT))
	var feed := _feed()
	var got: Array = []
	var snaps: Array = []
	feed.headline_received.connect(func(item): got.append(item))
	feed.snapshot_received.connect(func(e): snaps.append(e))
	feed.start(root, "")
	check(feed.state == "connecting" and sockets.size() == 1, "gate open: one socket connects")
	var s: RefCounted = sockets[0]
	check(s.url == "wss://preview.harimu.com/api/realtime", "socket URL wss://preview.harimu.com/api/realtime")
	check(Array(s.supported_protocols) == ["harimu.v1"] and Array(s.handshake_headers).has("Harimu-Protocol: 1"), "offers subprotocol harimu.v1 and sends Harimu-Protocol: 1")
	feed.step(0.016)
	check(s.sent.is_empty(), "nothing is sent before the socket opens")
	s.ready_state = WebSocketPeer.STATE_OPEN
	s.push(_env("hello", 1, {"protocol": {"min": 1, "max": 1}, "cityKey": null, "topics": ["world"], "heartbeatMs": 20000, "staleMs": 60000}, ""))
	feed.step(0.016)
	check(s.sent.size() == 1 and JSON.parse_string(s.sent[0]) == {"v": 1.0, "type": "subscribe", "topics": ["world"]}, "on open the client sends {v:1, type:subscribe, topics:[world]}")
	check(feed.state == "open" and is_equal_approx(feed.heartbeat, 20.0), "hello (no topic) sets the 20 s heartbeat")
	s.push(_env("world.headline", 2, items[0]))
	feed.step(0.016)
	check(feed.before_snapshot == 1 and got.is_empty(), "a headline before the snapshot is dropped (the snapshot is first on topic world)")
	s.push(_env("world.snapshot", 1, raw))
	for i in items.size():
		s.push(_env("world.headline", i + 2, items[i]))
	feed.step(0.016)
	check(feed.state == "live" and feed.snapshot_origin == "socket" and snaps.size() == 1 and snaps[0].data == raw, "world.snapshot seq 1 is the snapshot")
	check(got == items and feed.last_seq == 4, "world.headline seq 2, 3, 4 arrive in order")
	s.push(_env("world.headline", 3, items[1]))
	s.push(_env("world.headline", 4, items[2]))
	feed.step(0.016)
	check(feed.duplicates == 2 and got.size() == 3 and feed.last_seq == 4, "duplicate seq 3 and 4 are dropped")
	check(snapshot_calls() == 0 and feed.resyncs == 0, "no gap so far: no resync and no snapshot read")
	s.push(_env("world.headline", 7, items[0]))
	feed.step(0.016)
	check(feed.gaps == 1 and feed.resyncs == 1 and JSON.parse_string(s.sent[-1]) == {"v": 1.0, "type": "resync", "topic": "world"}, "gap 4 -> 7: the client sends {v:1, type:resync, topic:world}")
	check(snapshot_calls() == 1, "gap: the client re-reads GET /api/world/snapshot over HTTPS")
	check(got.size() == 4 and feed.last_seq == 7, "gap: the headline after the gap is kept and becomes the new baseline")
	await _http_answered()
	check(feed.http_ok == 1 and got.size() == 4 + raw.news.size() and snaps.size() == 2, "the HTTPS re-read delivers its snapshot and news items (the ticker drops repeats)")
	check(feed.snapshot_origin == "socket", "a re-read while live keeps the socket snapshot")
	s.push(_env("world.headline", 8, items[1]))
	feed.step(0.016)
	check(feed.last_seq == 8 and feed.gaps == 1, "seq 8 after the gap is in order")

	var many: RefCounted = _feed()
	many.start(root, "")
	var ms: RefCounted = sockets[0]
	ms.ready_state = WebSocketPeer.STATE_OPEN
	ms.push(_env("world.snapshot", 1, raw))
	var base: Dictionary = items[0]
	for i in 70:
		var copy: Dictionary = base.duplicate()
		copy.occurredAt = "Day %d" % i
		ms.push(_env("world.headline", i + 2, copy))
	many.step(0.016)
	check(many.headlines.size() == WF.HEADLINES_KEEP and many.headlines[0].occurredAt == "Day 6" and many.headlines[-1].occurredAt == "Day 69", "the feed keeps only the last 64 socket headlines (%d kept)" % many.headlines.size())
	many.stop()
	var before := got.size()
	s.push("pong")
	s.push(_env("world.clock", 9, {}))
	s.push(_env("world.headline", 9, items[2], "world", 2))
	s.push(_env("world.headline", 9, items[2], "city:ringhall"))
	s.push("not json")
	s.push({"type": "world.headline", "seq": 9})
	feed.step(0.016)
	check(feed.skipped == 5 and feed.last_seq == 8 and got.size() == before, "skip-unknown: text pong ignored; unknown type, v 2, another topic, not JSON and no envelope are skipped")
	var sent_before: int = s.sent.size()
	feed.step(19.0)
	check(s.sent.size() == sent_before, "no ping before the heartbeat")
	feed.step(1.1)
	check(s.sent.size() == sent_before + 1 and s.sent[-1] == "ping", "the text ping goes out every heartbeat (20 s)")
	s.push(_env("resync", 10, {}))
	feed.step(0.016)
	check(feed.resyncs == 2, "a server resync on topic world also re-reads over HTTPS")
	await _http_answered()
	s.push(_env("world.snapshot", 1, raw))
	s.push(_env("world.headline", 2, items[0]))
	feed.step(0.016)
	check(feed.last_seq == 2 and feed.duplicates == 2, "a new world.snapshot (recognised by type) resets the topic's seq to 1")


func test_feed_reconnect() -> void:
	var raw: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(RAW_SNAPSHOT))
	var feed := _feed()
	var got: Array = []
	feed.headline_received.connect(func(item): got.append(item))
	feed.start(root, "")
	sockets[0].ready_state = WebSocketPeer.STATE_OPEN
	sockets[0].push(_env("world.snapshot", 1, raw))
	feed.step(0.016)
	check(feed.state == "live", "reconnect case: live first")
	sockets[0].close_code = 4000
	sockets[0].ready_state = WebSocketPeer.STATE_CLOSED
	feed.step(0.016)
	check(feed.state == "waiting" and feed.attempts == 1 and is_equal_approx(feed.wait_left, 1.0) and feed.lost_reason == "closed 4000", "idle close 4000: waits 1 s before reconnecting")
	feed.step(0.9)
	check(sockets.size() == 1, "no reconnect before the backoff ends")
	feed.step(0.2)
	check(sockets.size() == 2 and feed.state == "connecting", "reconnects after 1 s")
	sockets[1].ready_state = WebSocketPeer.STATE_CLOSED
	feed.step(0.016)
	check(feed.attempts == 2 and is_equal_approx(feed.wait_left, 2.0) and not feed.fallback_active, "second failure: backoff 2 s, no fallback yet")
	feed.step(2.1)
	sockets[2].ready_state = WebSocketPeer.STATE_CLOSED
	feed.step(0.016)
	check(feed.attempts == 3 and feed.fallback_active and snapshot_calls() == 1 and is_equal_approx(feed.wait_left, 4.0), "third failure in a row: HTTPS fallback to GET /api/world/snapshot, backoff 4 s")
	await _http_answered()
	check(feed.http_ok == 1 and feed.snapshot_origin == "http" and feed.snapshot.data == raw and got.size() == raw.news.size(), "fallback: the HTTPS snapshot and its news reach the client")
	feed.step(4.1)
	check(sockets.size() == 4 and feed.state == "connecting", "fallback keeps trying the socket")
	feed.step(10.1)
	check(feed.lost_reason == "connect timeout" and feed.attempts == 4 and is_equal_approx(feed.wait_left, 8.0), "a socket stuck connecting for 10 s counts as a failure")
	feed.step(46.0)
	check(snapshot_calls() == 2, "while the socket is down the HTTPS snapshot is re-read every 60 s")
	await _http_answered()
	var s: RefCounted = sockets[-1]
	s.ready_state = WebSocketPeer.STATE_OPEN
	s.push(_env("world.snapshot", 1, raw))
	feed.step(0.016)
	check(feed.state == "live" and not feed.fallback_active and feed.attempts == 0 and feed.snapshot_origin == "socket", "socket back: live again, fallback off, failures reset")
	var waits: Array = []
	for n in range(1, 8):
		waits.append(WF.backoff(n))
	check(waits == [1.0, 2.0, 4.0, 8.0, 16.0, 30.0, 30.0], "backoff 1, 2, 4, 8, 16, then capped at 30 s")
	var jittered: RefCounted = WF.new()
	jittered.attempts = 4
	jittered._on_lost("x")
	check(jittered.wait_left >= 0.75 * 16.0 and jittered.wait_left <= 16.0, "default jitter waits 75 to 100 percent of the backoff (%.2f s)" % jittered.wait_left)
	var refused := _feed()
	next_connect_result = ERR_CANT_CONNECT
	refused.start(root, "")
	check(refused.state == "waiting" and refused.lost_reason.begins_with("connect error"), "a connect error waits and retries")
	for case in [[reply(HTTPRequest.RESULT_SUCCESS, 404, PackedStringArray(P1), '{"error":"Not found."}'), "snapshot HTTP 404"], [reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["Content-Type: application/json"]), FileAccess.get_file_as_string(RAW_SNAPSHOT)), "snapshot response has no Harimu-Protocol: 1 header"], [reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"asOf":1}'), "snapshot bad shape"], [reply(HTTPRequest.RESULT_TIMEOUT, 0, PackedStringArray(), ""), "snapshot request failed (result %d)" % HTTPRequest.RESULT_TIMEOUT]]:
		var bad := _feed(case[0])
		bad._host = root
		bad.read_snapshot()
		await _http_answered()
		check(bad.http_error == case[1] and bad.snapshot.is_empty() and bad.http_ok == 0, "fallback refused: " + case[1])


func test_feed_never_blocks() -> void:
	var feed: RefCounted = WF.new()
	feed.base_url = "http://127.0.0.1:9"
	feed.http_transport = func(_host: Node) -> Node:
		var s: Node = StubHttp.new()
		return s
	feed.start(root, "")
	var worst := 0
	var start := Time.get_ticks_usec()
	for i in 40:
		var t := Time.get_ticks_usec()
		feed.step(0.05)
		worst = maxi(worst, Time.get_ticks_usec() - t)
	check(worst < 100000 and Time.get_ticks_usec() - start < 5000000, "a real WebSocketPeer to a closed port: every step returns in under 100 ms (worst %d us)" % worst)
	check(feed.state in ["connecting", "waiting"], "a closed port leaves the feed connecting or waiting, never stuck")
	feed.stop()



## QA3 nit on #1773: leaving the scene stops the feed.
func test_feed_exit() -> void:
	var scene := _scene("aurelle")
	sockets = []
	scene.feed.socket_factory = _new_socket
	scene.feed.jitter = func(seconds: float) -> float: return seconds
	scene.feed.start(scene, "")
	var s: RefCounted = sockets[0]
	s.ready_state = WebSocketPeer.STATE_OPEN
	scene.feed.step(0.016)
	check(scene.feed.state == "open" and s.closed_with == -1, "scene feed: socket open, not closed")
	var feed: RefCounted = scene.feed
	scene.get_parent().remove_child(scene)
	check(s.closed_with == 1000 and feed.socket == null and feed.state == "off" and feed.stopped, "scene exit (_exit_tree): the socket is closed with 1000 and the feed is off")
	var connects: int = feed.connects
	feed.step(60.0)
	feed.step(60.0)
	check(feed.connects == connects and sockets.size() == 1 and feed.state == "off", "after the scene exit the feed does not reconnect")
	scene.free()


## QA3 nit on #1773: a stopped feed starts no HTTPS read, and a reply that arrives after stop() is ignored.
func test_feed_late_reply_after_stop() -> void:
	var feed: RefCounted = _feed()
	var snaps: Array = []
	var got: Array = []
	feed.snapshot_received.connect(func(e): snaps.append(e))
	feed.headline_received.connect(func(item): got.append(item))
	feed.start(root, "")
	feed.read_snapshot()
	check(feed.http_reads == 1 and snapshot_calls() == 1, "HTTPS snapshot read started")
	feed.stop()
	await _http_answered()
	check(feed.http_ok == 0 and feed.snapshot.is_empty() and snaps.is_empty() and got.is_empty(), "a late HTTPS reply after stop() is ignored: no snapshot, no headlines")
	feed.read_snapshot()
	check(feed.http_reads == 1 and snapshot_calls() == 1, "read_snapshot() after stop() starts no request")


# --- #1729 city presence (ARC rulings 7790574720, 7788690170) ---

## Opens a stub socket, sends hello and the world snapshot, so the feed is live.
func _presence_feed(follow := true) -> RefCounted:
	var feed: RefCounted = _feed()
	feed.start(root, "")
	if follow:
		feed.follow_city("Forgehaven", WF.city_gate(true, false, "1", {"realtimeCity": true}, true))
	var s: RefCounted = sockets[0]
	s.ready_state = WebSocketPeer.STATE_OPEN
	feed.step(0.016)
	s.push(_env("world.snapshot", 1, JSON.parse_string(FileAccess.get_file_as_string(RAW_SNAPSHOT))))
	feed.step(0.016)
	return feed


func _roster(names: Array, count := -1, truncated := false) -> Dictionary:
	return {"cityId": "forgehaven", "presenceKey": "kindle:forgehaven", "count": names.size() if count < 0 else count, "members": names.map(func(n): return {"name": n, "nationId": "kindle"}), "truncated": truncated}


func _sent(feed_socket: RefCounted) -> Array:
	return feed_socket.sent.map(func(t): return JSON.parse_string(t))


func test_presence_gate() -> void:
	var on := {"realtimeCity": true}
	check(WF.city_gate(true, false, "1", on, true) == "", "presence gate: live, Harimu-Protocol: 1, signed in and realtimeCity: true opens it")
	check(WF.city_gate(false, false, "1", on, true) != "" and WF.city_gate(true, true, "1", on, true) != "", "presence gate: world/live=false or offline keeps it off")
	check(WF.city_gate(true, false, "", on, true) != "" and WF.city_gate(true, false, "2", on, true) != "", "presence gate: no or wrong Harimu-Protocol header keeps it off")
	check(WF.city_gate(true, false, "1", on, false) != "", "presence gate: signed out keeps it off (the Godot client today)")
	for bad in [null, [], {}, {"realtimeCity": false}, {"realtimeCity": "true"}, {"realtimeCity": 1}, {"realtimePresence": true}, {"realtimeWorld": true}, ["realtimeCity"]]:
		check(WF.city_gate(true, false, "1", bad, true) != "", "presence gate: features %s keeps it off" % JSON.stringify(bad))
	check(WF.city_gate(true, false, "1", {"realtimeCity": true, "realtimeWorld": false}, true) == "", "presence gate: realtimeCity does not need realtimeWorld")
	check(WF.CITY_FEATURE == "realtimeCity", "presence gate uses realtimeCity, not realtimePresence")
	var profiles: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/capital_profiles.json"))
	var topics: Array = profiles.keys().map(func(id): return WF.city_topic_for(profiles[id].capital))
	check(topics == ["city:forgehaven", "city:meetwater", "city:steamgate", "city:stonehearth", "city:highspire", "city:mirrorhall", "city:rimehall", "city:watchfast", "city:ringhall", "city:arcport"] or (topics.size() == 10 and topics.all(func(t): return t.begins_with("city:") and t == t.to_lower() and not t.contains(":kindle"))), "city topic is city:<bare lowercase slug> for every capital: %s" % ", ".join(topics))
	check(WF.city_topic_for("Shen Springs") == "city:shen-springs" and WF.city_topic_for("Tsenga SEZ") == "city:tsenga-sez", "slug: spaces become one dash, lower case")


func test_presence_stream() -> void:
	var feed := _presence_feed()
	var s: RefCounted = sockets[0]
	var got: Array = []
	feed.presence_received.connect(func(d): got.append(d))
	check(_sent(s).has({"v": 1.0, "type": "subscribe", "topics": ["city:forgehaven"]}), "gate open: the same socket sends {v:1, type:subscribe, topics:[city:forgehaven]}")
	check(sockets.size() == 1, "presence reuses the world feed socket: one socket")
	var roster := NW.test_presence_roster("kindle")
	s.push(_env("city.presence", 1, roster, "city:forgehaven"))
	feed.step(0.016)
	check(got.size() == 1 and got[0].members == roster.members and feed.city_seq == 1 and roster.members.size() == 3, "city.presence seq 1 on subscribe delivers the roster (the capital's 3 AI residents from the sample)")
	s.push(_env("city.presence", 2, _roster(["Kaya Tarrek"]), "city:forgehaven"))
	feed.step(0.016)
	check(got.size() == 2 and got[1].count == 1.0 and feed.city_seq == 2, "city.presence seq 2 updates the roster")
	s.push(_env("city.presence", 2, _roster(["Mara Vale"]), "city:forgehaven"))
	s.push(_env("city.presence", 1, _roster(["Mara Vale"]), "city:forgehaven"))
	feed.step(0.016)
	check(got.size() == 2 and feed.duplicates == 2, "a repeated or older seq is dropped")
	s.push(_env("city.presence", 5, _roster(["Odo Brasswell"]), "city:forgehaven"))
	feed.step(0.016)
	check(got.size() == 3 and feed.city_seq == 5, "a gap keeps the newest roster (full state)")
	s.push(_env("city.presence", 6, _roster(["Odo Brasswell"]), "city:stonehearth"))
	s.push(_env("city.presence", 6, {"cityId": "forgehaven"}, "city:forgehaven"))
	feed.step(0.016)
	check(got.size() == 3, "another city's topic or a bad shape is skipped")
	var big: Array = []
	for i in 60:
		big.append("Citizen %d" % i)
	s.push(_env("city.presence", 7, _roster(big, 60, true), "city:forgehaven"))
	feed.step(0.016)
	check(got.size() == 4 and got[3].members.size() == WF.PRESENCE_KEEP and got[3].truncated == true, "a roster is bounded to 50 members and keeps truncated")
	s.ready_state = WebSocketPeer.STATE_CLOSED
	feed.step(0.016)
	check(got.size() == 5 and got[4].is_empty() and feed.presence.is_empty(), "socket lost: presence cleared")
	feed.stop()


func test_presence_refused() -> void:
	for reason in ["unauthorized", "forbidden"]:
		var feed := _presence_feed()
		var s: RefCounted = sockets[0]
		var got: Array = []
		feed.presence_received.connect(func(d): got.append(d))
		s.push(_env("city.presence", 1, _roster(["Kaya Tarrek"]), "city:forgehaven"))
		feed.step(0.016)
		var err := _env("error", 3, {"error": "Sign in required.", "reason": reason}, "")
		s.push(err)
		feed.step(0.016)
		check(feed.presence_refused == reason and feed.presence.is_empty() and got.size() == 2 and got[1].is_empty(), "%s: presence refused quietly and cleared" % reason)
		var sent_before: int = s.sent.size()
		for i in 5:
			s.push(err)
		feed.step(1.0)
		check(s.sent.size() == sent_before and sockets.size() == 1 and feed.state == "live", "%s: no resubscribe, no new socket, the world feed stays live" % reason)
		s.ready_state = WebSocketPeer.STATE_CLOSED
		feed.step(0.016)
		feed.step(40.0)
		var s2: RefCounted = sockets[-1]
		s2.ready_state = WebSocketPeer.STATE_OPEN
		feed.step(0.016)
		check(sockets.size() == 2 and not _sent(s2).any(func(m): return m.get("topics", []) == ["city:forgehaven"]), "%s: after a reconnect the city is not subscribed again" % reason)
		feed.stop()
	var off := _presence_feed(false)
	off.follow_city("Forgehaven", WF.city_gate(true, false, "1", {"realtimeCity": true}, false))
	check(off.city_topic == "" and not _sent(sockets[0]).any(func(m): return str(m.get("topics", [])).contains("city:")), "signed out: no city subscribe is sent")
	off.stop()
	var late := _presence_feed()
	late.follow_city("Stonehearth", "")
	check(_sent(sockets[0]).has({"v": 1.0, "type": "subscribe", "topics": ["city:stonehearth"]}), "follow_city while the socket is open subscribes at once")
	late.stop()
	check(late.presence.is_empty(), "stop clears presence")


func test_presence_scene() -> void:
	var scene := _scene("kindle")
	check(scene.feed.city_topic == "" and scene.feed.presence_reason.contains("signed out") == false and not scene.presence_box.visible, "default scene: presence off, panel hidden (%s)" % scene.feed.presence_reason)
	var roster := NW.test_presence_roster("kindle")
	scene._on_presence(roster)
	check(scene.presence_box.visible and scene.presence_title.text == "In the city now · 3" and scene.presence_names.text.split("\n").size() == 3, "panel shows the count and the roster names")
	check(scene.presence_box.accessibility_name.contains("Kaya Tarrek"), "panel names the members for screen readers")
	for scale in [100, 125, 150]:
		ProjectSettings.set_setting("harimu/accessibility/text_scale", scale)
	scene._on_presence({})
	check(not scene.presence_box.visible, "cleared presence hides the panel")
	var lines: Array = NW.presence_lines(_roster(["A1", "B2", "C3", "D4", "E5", "F6", "G7", "H8"], 9, true))
	check(lines.size() == 8 and lines[0] == "In the city now · 9" and lines[-1] == "+3 more", "roster display capped at 6 names, then +N more")
	check(NW.presence_lines(_roster(["A1"], 1, true))[-1] == "and more", "truncated with no hidden names shows 'and more'")
	check(NW.test_presence_enabled({"test-presence": "true"}, true) and not NW.test_presence_enabled({"test-presence": "true"}, false) and not NW.test_presence_enabled({}, true), "--test-presence works only in debug builds")
	_drop(scene)
	var saved: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	for scale in [100, 125, 150]:
		ProjectSettings.set_setting("harimu/accessibility/text_scale", scale)
		var sc := _scene("kindle")
		for item in fixture_headlines():
			sc._on_headline(item)
		sc._on_presence(_roster(["A1", "B2", "C3", "D4", "E5", "F6", "G7", "H8"], 9, true))
		sc._process(0.016)
		sc.talk_card.visible = true
		sc.talk_name.text = "Kaya Tarrek"
		sc.talk_line.text = "AI citizen · Working"
		sc._process(0.016)
		var pr := _rect(sc.presence_box)
		var clear: bool = sc.presence_box.visible and sc.ticker_box.visible and not pr.intersects(_rect(sc.ticker_box)) and not pr.intersects(_rect(sc.hint_label.get_parent())) and not pr.intersects(_rect(sc.talk_card)) and not pr.intersects(_rect(sc.place_panel))
		check(clear, "text scale %d: presence panel clear of the ticker, hint, talk card and place panel" % scale)
		check(sc.presence_title.get_theme_color("font_color") == NW.HINT_FG and sc.presence_names.autowrap_mode == TextServer.AUTOWRAP_OFF, "text scale %d: #f6ead3 text, no auto-wrap" % scale)
		_drop(sc)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved)
	check(contrast_ratio(NW.HINT_FG, NW.HINT_BG) >= 4.5, "presence text #f6ead3 on #0b1c24 is %.2f:1" % contrast_ratio(NW.HINT_FG, NW.HINT_BG))


## QA3 nit on #1776: with a headline showing, the presence panel must not cover resident name tags.
func test_presence_tags() -> void:
	var saved: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	for n in ["kindle", "aurelle", "korund"]:
		for sc in [100, 125, 150]:
			ProjectSettings.set_setting("harimu/accessibility/text_scale", sc)
			var scene := _scene(n, RS.sample_for(n))
			for item in fixture_headlines():
				scene._on_headline(item)
			scene._on_presence(NW.test_presence_roster(n))
			scene.talk_card.visible = true
			scene._process(0.016)
			scene._update_tags()
			var pr := _rect(scene.presence_box)
			var shown := 0
			var clear := true
			for t in scene.tag_nodes:
				if t.visible:
					shown += 1
					clear = clear and not pr.intersects(t.get_global_rect())
			clear = clear and scene.ticker_box.visible and not pr.intersects(_rect(scene.ticker_box)) and not pr.intersects(_rect(scene.hint_label.get_parent())) and not pr.intersects(_rect(scene.talk_card)) and not pr.intersects(_rect(scene.place_panel))
			check(shown > 0 and clear, "%s text scale %d: with a headline, presence panel clear of %d name tags, ticker, hint, talk card and place panel" % [n, sc, shown])
			_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved)

func test_ticker() -> void:
	var items := fixture_headlines()
	var t: RefCounted = HT.new()
	check(items.size() == 3 and t.push(items[0]) and t.push(items[1]) and t.push(items[2]), "ticker queues the 3 captured headlines")
	check(not t.push(items[1]) and not t.push(items[1].duplicate()), "a repeat (same kind, headline, location, time) is not queued again")
	check(not t.push({"kind": "Work"}) and not t.push("Capacity grant closes") and not t.push({"headline": "  "}), "items without a headline are not queued")
	check(t.step(0.016) and t.current == items[0], "the first headline shows at once")
	var d0: float = HT.seconds_for(items[0])
	check(d0 >= 6.0 and d0 <= 14.0 and is_equal_approx(d0, clampf(3.0 + 0.06 * (HT.text_of(items[0]).meta.length() + items[0].headline.length() + items[0].detail.length()), 6.0, 14.0)), "each headline shows 3 s + 60 ms per character, 6 to 14 s (%.1f s)" % d0)
	check(HT.seconds_for({"headline": "Trade corridor vote"}) == 6.0 and HT.seconds_for({"headline": items[0].detail.repeat(6)}) == 14.0, "short text gets the 6 s floor, long text the 14 s cap")
	t.step(d0 - 0.1)
	check(t.current == items[0], "still shown before its time is up")
	check(t.step(0.2) and t.current.is_empty(), "then it ends")
	t.step(0.3)
	check(t.current.is_empty(), "a 0.6 s pause before the next")
	t.step(0.4)
	check(t.current == items[1], "then the next in arrival order")
	var order: Array = [items[0], items[1]]
	for i in 200:
		if t.step(0.5) and not t.current.is_empty():
			order.append(t.current)
	check(order == items and t.shown == 3 and t.queue.is_empty(), "all three shown once, in order")
	var full: RefCounted = HT.new()
	for i in 15:
		var copy: Dictionary = items[i % 3].duplicate()
		copy.occurredAt = "Day %d · 09:00" % (40 + i)
		full.push(copy)
	check(full.queue.size() == HT.MAX_QUEUE and full.dropped == 3 and full.queue[0].occurredAt == "Day 43 · 09:00", "a full queue (12) drops the oldest waiting headline")
	var text: Dictionary = HT.text_of(items[0])
	check(text == {"meta": "Work · Forgehaven · Today · 20:00", "title": "Capacity grant closes", "detail": "Forgehaven closes allocations for tomorrow’s savanna harvest."}, "ticker text: kind · location · time, headline, detail")
	check(HT.text_of({"headline": "Trade corridor vote", "location": null}).meta == "", "a null location is left out")
	var font: Font = ThemeDB.fallback_font
	var wrapped: String = HT.wrap_text(items[0].detail, font, 13, 120.0)
	var lines := wrapped.split("\n")
	var fits := true
	for line in lines:
		fits = fits and (font.get_string_size(line, HORIZONTAL_ALIGNMENT_LEFT, -1, 13).x <= 120.0 or not line.contains(" "))
	check(lines.size() > 1 and fits and " ".join(lines) == items[0].detail, "hand wrap: breaks only between words, every line fits, no word is split")
	check(HT.wrap_text("Forgehaven", font, 13, 10.0) == "Forgehaven", "a word wider than the line stays whole")

	var seen_t: RefCounted = HT.new()
	for i in 70:
		var copy: Dictionary = items[0].duplicate()
		copy.occurredAt = "Seen %d" % i
		seen_t.push(copy)
	check(seen_t.seen.size() == HT.SEEN_KEEP and HT.SEEN_KEEP == 64, "the ticker remembers at most 64 seen headlines (%d)" % seen_t.seen.size())
	var recent: Dictionary = items[0].duplicate()
	recent.occurredAt = "Seen 69"
	var old: Dictionary = items[0].duplicate()
	old.occurredAt = "Seen 0"
	check(not seen_t.push(recent) and seen_t.push(old), "a recent repeat is still skipped; the oldest seen headline is forgotten once 64 newer ones arrived")


## Laid out or not: the control's position with its minimum size (the scene tests run without frame waits).
func _rect(c: Control) -> Rect2:
	c.reset_size()
	return c.get_global_rect()


func test_ticker_scene() -> void:
	var items := fixture_headlines()
	var scene := _scene("kindle")
	check(scene.feed.state == "off" and scene.feed.connects == 0 and scene.feed.off_reason.contains("world/live=false"), "default scene: realtime off (world/live=false), no socket")
	check(not scene.ticker_box.visible, "no headlines: no ticker")
	for item in items:
		scene._on_headline(item)
	scene._process(0.016)
	scene._process(0.016)
	check(scene.ticker_box.visible and scene.ticker_title.text == items[0].headline and scene.ticker_meta.text == "World news · Work · Forgehaven · Today · 20:00", "ticker shows the first headline with its meta line")
	check(scene.ticker_detail.text.replace("\n", " ") == items[0].detail, "ticker shows the detail, hand-wrapped")
	check(scene.ticker_box.accessibility_live == AccessibilityServer.LIVE_POLITE and scene.ticker_box.accessibility_name.contains(items[0].headline), "ticker is a polite live region named with the headline")
	var ok_wrap := true
	for label in [scene.ticker_meta, scene.ticker_title, scene.ticker_detail]:
		ok_wrap = ok_wrap and label.autowrap_mode == TextServer.AUTOWRAP_OFF
		for line in label.text.split("\n"):
			ok_wrap = ok_wrap and label.get_theme_font("font").get_string_size(line, HORIZONTAL_ALIGNMENT_LEFT, -1, label.get_theme_font_size("font_size")).x <= scene.ticker_text_width() + 0.5
	check(ok_wrap, "ticker labels never auto-wrap; every hand-wrapped line fits the ticker width")
	scene.talk_card.visible = true
	scene.talk_name.text = "Kaya Tarrek"
	scene.talk_line.text = "AI citizen · Working"
	var ticker := _rect(scene.ticker_box)
	check(not ticker.intersects(_rect(scene.hint_label.get_parent())), "ticker does not cover the walk hint")
	check(not ticker.intersects(_rect(scene.talk_card)), "ticker does not cover the talk card")
	check(not ticker.intersects(_rect(scene.place_panel)) and ticker.position.y >= _rect(scene.place_panel).end.y, "ticker sits under the place panel")
	_drop(scene)
	var saved: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", 125)
	var mid := _scene("kindle")
	for item in items:
		mid._on_headline(item)
	mid._process(0.016)
	mid.talk_card.visible = true
	mid.talk_name.text = "Kaya Tarrek"
	mid.talk_line.text = "AI citizen · Working"
	mid._process(0.016)
	var mid_ticker := _rect(mid.ticker_box)
	check(mid.ticker_title.get_theme_font_size("font_size") == roundi(roundi(13 * 1.25) * 1.15) and is_equal_approx(mid.ticker_text_width(), 425.0), "text scale 125: ticker fonts and width scale")
	check(not mid_ticker.intersects(_rect(mid.hint_label.get_parent())) and not mid_ticker.intersects(_rect(mid.talk_card)) and not mid_ticker.intersects(_rect(mid.place_panel)), "text scale 125: ticker clear of the hint, the talk card and the place panel")
	_drop(mid)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", 150)
	var big := _scene("korund")
	for item in items:
		big._on_headline(item)
	big._process(0.016)
	big.talk_card.visible = true
	big.talk_name.text = "Kaya Tarrek"
	big.talk_line.text = "AI citizen · Working"
	big._process(0.016)
	var big_ticker := _rect(big.ticker_box)
	check(big.ticker_title.get_theme_font_size("font_size") == roundi(roundi(13 * 1.5) * 1.15) and is_equal_approx(big.ticker_text_width(), 510.0), "text scale 150: ticker fonts and width scale")
	check(not big_ticker.intersects(_rect(big.hint_label.get_parent())) and not big_ticker.intersects(_rect(big.talk_card)), "text scale 150: ticker still clear of the hint and the talk card")
	_drop(big)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved)
	check(contrast_ratio(NW.HINT_FG, NW.HINT_BG) >= 4.5 and contrast_ratio(NW.TICKER_META, NW.HINT_BG) >= 4.5, "ticker text %.2f:1 and meta %.2f:1 on the plate, both >= 4.5:1" % [contrast_ratio(NW.HINT_FG, NW.HINT_BG), contrast_ratio(NW.TICKER_META, NW.HINT_BG)])
	var worst := 99.0
	var profiles: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/capital_profiles.json"))
	for id in profiles:
		for c in [profiles[id].scene.sky, profiles[id].palette.stone, profiles[id].scene.road]:
			worst = minf(worst, maxf(contrast_ratio(NW.HINT_BG, Color(c)), contrast_ratio(NW.HINT_FG, Color(c))))
	for c in [Color8(163, 151, 115), Color8(67, 66, 53), Color8(82, 85, 67)]:
		worst = minf(worst, maxf(contrast_ratio(NW.HINT_BG, c), contrast_ratio(NW.HINT_FG, c)))
	check(worst >= 3.0, "ticker plate edge (dark plate or light outline) is at least 3:1 on every nation's sky, ground and road (worst %.2f:1)" % worst)
	check(NW.test_headlines_enabled({"test-headlines": "true"}, true) and not NW.test_headlines_enabled({"test-headlines": "true"}, false) and not NW.test_headlines_enabled({"test-headlines": "false"}, true) and not NW.test_headlines_enabled({}, true), "--test-headlines works only in debug builds, and =false turns it off")


func _summary_stub(reply: Dictionary) -> Node:
	var stub: Node = StubHttp.new()
	stub.reply = reply
	realtime_stubs.append(stub)
	return stub


func test_summary_gate() -> void:
	var cs: RefCounted = CS.from_fixture()
	var same: bool = cs.fixture.size() == 10
	for nation in cs.fixture:
		var d: Dictionary = cs.fixture[nation]
		same = same and d.nationId == nation and d.capital == true and d.presenceKey == nation + ":" + d.cityId and CS.valid(d)
	check(same, "summary fixture holds the 10 captured capital summaries, each with presenceKey nation:city")
	check(not cs.fixture.aurelle.has("population"), "the endpoint returns no population")
	var on := {"citySummary": true}
	check(CS.gate(false, false, "1", on) == "summary fixture (world/live=false)", "world/live off: fixture")
	check(CS.gate(true, true, "1", on) == "summary fixture (offline, shot or bench)", "--offline: fixture")
	check(CS.gate(true, false, "", on) == "summary fixture (version response has no Harimu-Protocol: 1 header)", "no Harimu-Protocol: 1: fixture")
	check(CS.gate(true, false, "1", {"realtimeWorld": true, "realtimeCity": true}) != "" and CS.gate(true, false, "1", {"citySummary": "true"}) != "" and CS.gate(true, false, "1", {"citySummary": 1}) != "", "citySummary missing or not a boolean true: fixture")
	check(CS.gate(true, false, "1", on) == "", "live, protocol 1 and citySummary true: live read")
	var scene := _scene("aurelle")
	check(scene.summary.reads == 0 and scene.summary.summary == cs.fixture.aurelle and scene.summary_box.visible, "default scene: fixture summary, no summary request")
	check(scene.summary_label.text.begins_with("Highspire\nAurelle · capital\nAurelle population 924k\nTier 1 · Village"), "card: name, nation, world-snapshot population, tier")
	_drop(scene)
	var live: RefCounted = CS.from_fixture()
	var source: RefCounted = WS.from_fixture()
	var stub := _summary_stub({"result": HTTPRequest.RESULT_SUCCESS, "code": 200, "headers": PackedStringArray(["Harimu-Protocol: 1"]), "body": JSON.stringify(cs.fixture.kindle)})
	live.transport = func(_h): return stub
	live.show(root, source, "kindle", "forgehaven", "")
	await stub.request_completed
	check(live.reads == 1 and live.live_ok and stub.url.ends_with("/api/cities/summary?cityId=forgehaven") and stub.headers.has("Harimu-Protocol: 1"), "live read: GET /api/cities/summary?cityId=forgehaven with Harimu-Protocol: 1")
	var bad := _summary_stub({"result": HTTPRequest.RESULT_SUCCESS, "code": 404, "headers": PackedStringArray(), "body": "{\"error\":\"Not found.\"}"})
	live.transport = func(_h): return bad
	live.show(root, source, "korund", "stonehearth", "")
	await bad.request_completed
	check(not live.live_ok and live.summary == cs.fixture.korund and live.reason == "summary fixture (live read failed)", "404 (flag off): the fixture stays")


func test_summary_switch() -> void:
	var saved: Variant = ProjectSettings.get_setting("harimu/walk/nation", "aurelle")
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	check(scene.residents.size() == 3 and scene.tag_nodes.size() == 3, "Aurelle with the AI sample: 3 residents and tags")
	scene.switch_next.grab_focus()
	scene.switch_capital(1)
	var order: Array = scene.summary.fixture.keys()
	var want: String = order[order.find("aurelle") + 1]
	check(scene.nation_id == want and ProjectSettings.get_setting("harimu/walk/nation") == want, "Next capital: the next nation, and harimu/walk/nation follows")
	check(scene.summary.summary.nationId == want and scene.summary_label.text.begins_with(str(scene.summary.fixture[want].name)), "summary reloads for the chosen capital")
	check(scene.residents.is_empty() and scene.tag_nodes.is_empty() and scene.resident_nodes.is_empty(), "residents reload for the chosen capital (no sample residents there)")
	check(scene.switch_next.has_focus(), "focus stays on the Next button after switching")
	check(near(scene.x, 0.0) and near(scene.z, -2.0) and scene.avatar != null, "the walker returns to spawn")
	var meshes: int = scene.get_children().filter(func(c): return c is MeshInstance3D).size()
	scene.switch_capital(-1)
	var again: int = scene.get_children().filter(func(c): return c is MeshInstance3D).size()
	check(scene.nation_id == "aurelle" and again == meshes, "Previous returns to Aurelle, and the old world is freed (same mesh count)")
	scene.opts["test-residents"] = "true"
	scene.switch_capital(1)
	scene.switch_capital(-1)
	check(not NW.test_residents_enabled({"test-residents": "true"}) or (scene.residents.size() == 3 and scene.tag_nodes.size() == 3), "--test-residents: residents and tags reload from the AI sample for the chosen capital")
	for b in [scene.switch_prev, scene.switch_next]:
		check(b.focus_mode == Control.FOCUS_ALL and b.accessibility_name != "", "%s is keyboard-focusable and named" % b.name)
	var ring: StyleBoxFlat = scene.switch_next.get_theme_stylebox("focus")
	check(ring.border_color == NW.HINT_FG and ring.get_border_width(SIDE_LEFT) == 3, "focus ring: 3px #f6ead3")
	for i in 10:
		scene.switch_capital(1)
	check(scene.nation_id == "aurelle", "10 Next presses cycle through all capitals and back")
	_drop(scene)
	ProjectSettings.set_setting("harimu/walk/nation", saved)


func test_summary_layout() -> void:
	var saved: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	for n in ["kindle", "aurelle", "korund"]:
		for sc in [100, 125, 150]:
			ProjectSettings.set_setting("harimu/accessibility/text_scale", sc)
			var scene := _scene(n, RS.sample_for(n))
			for item in fixture_headlines():
				scene._on_headline(item)
			scene._on_presence(NW.test_presence_roster(n))
			scene.talk_card.visible = true
			scene._process(0.016)
			scene._update_tags()
			scene._place_summary()
			var sr := _rect(scene.summary_box)
			var clear: bool = scene.summary_box.visible and sr.end.x <= 1280 and sr.position.x >= 0
			var shown := 0
			for t in scene.tag_nodes:
				if t.visible:
					shown += 1
					clear = clear and not sr.intersects(t.get_global_rect())
			for other in [scene.ticker_box, scene.hint_label.get_parent(), scene.talk_card, scene.place_panel, scene.presence_box]:
				clear = clear and not sr.intersects(_rect(other))
			check(shown > 0 and clear, "%s text scale %d: summary card clear of %d name tags, ticker, hint, talk card, place and presence panels" % [n, sc, shown])
			_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved)


func test_summary_presence_switch() -> void:
	var feed: RefCounted = _presence_feed()
	var s: RefCounted = sockets[sockets.size() - 1]
	var before: int = s.sent.size()
	feed.follow_city("Stonehearth", "")
	var sent := _sent(s).slice(before)
	check(sent.size() == 2 and sent[0].type == "unsubscribe" and sent[0].topics == ["city:forgehaven"] and sent[1].type == "subscribe" and sent[1].topics == ["city:stonehearth"], "capital switch: unsubscribe from city:forgehaven, then subscribe to city:stonehearth")
	check(feed.city_topic == "city:stonehearth" and feed.presence.is_empty(), "old presence cleared; following the new city")
	s.push(JSON.stringify({"v": 1, "type": "city.presence", "topic": "city:forgehaven", "seq": 9, "at": 1, "data": {"count": 2, "members": []}}))
	feed.step(0.016)
	check(feed.presence.is_empty(), "a late city.presence for the old city is ignored")


func _wo_key(scene: Node, code: Key) -> void:
	var e := InputEventKey.new()
	e.keycode = code
	e.physical_keycode = code
	e.pressed = true
	scene._unhandled_input(e)


func test_overview_data() -> void:
	var wo: RefCounted = WO.from_fixture()
	var raw: Variant = JSON.parse_string(FileAccess.get_file_as_string("res://fixtures/raw/preview-api-world-snapshot-2026-12-16T2258Z.json"))
	check(wo.data == raw and wo.data.nations.size() == 10, "overview fixture is the checked-in preview /api/world/snapshot capture, 10 nations")
	var on := {"worldSnapshot": true}
	check(WO.gate(false, false, "1", on) != "" and WO.gate(true, true, "1", on) != "" and WO.gate(true, false, "", on) != "", "world/live off, offline, or no Harimu-Protocol: 1: fixture")
	check(WO.gate(true, false, "1", {"citySummary": true}) != "" and WO.gate(true, false, "1", {"worldSnapshot": "true"}) != "" and WO.gate(true, false, "1", on) == "", "worldSnapshot must be boolean true for the live read")
	var parts: Dictionary = wo.lines()
	check(parts.nations.size() == 10 and parts.nations[0].text == "Kindle Republic · Forgehaven", "nations listed with their capitals")
	check(parts.wars.is_empty() and parts.treaties.size() == wo.data.treaties.size() and parts.treaties[0].begins_with("Non Aggression · "), "fixture: no wars, real treaties")
	var stubbed: RefCounted = WO.from_fixture()
	stubbed.data = stubbed.data.duplicate()
	stubbed.data.wars = [{"attacker": "kindle", "defender": "korund", "status": "active", "declaredAt": 1797461914}]
	check(stubbed.lines().wars == ["Kindle Republic vs Korund · active"], "stubbed war: attacker vs defender and status")
	var live: RefCounted = WO.from_fixture()
	var source: RefCounted = WS.from_fixture()
	var stub := _summary_stub({"result": HTTPRequest.RESULT_SUCCESS, "code": 200, "headers": PackedStringArray(["Harimu-Protocol: 1"]), "body": JSON.stringify(stubbed.data)})
	live.transport = func(_h): return stub
	await live.load_live(root, source, "")
	check(live.reads == 1 and live.live_ok and live.data.wars.size() == 1 and stub.url.ends_with("/api/world/snapshot") and stub.headers.has("Harimu-Protocol: 1"), "live read: GET /api/world/snapshot with Harimu-Protocol: 1")
	var closed: RefCounted = WO.from_fixture()
	await closed.load_live(root, source, "overview fixture (world/live=false)")
	check(closed.reads == 0, "gate closed: no snapshot request")


func test_overview_scene() -> void:
	var saved: Variant = ProjectSettings.get_setting("harimu/walk/nation", "aurelle")
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	check(not scene.world_overlay.visible and scene.overview.reads == 0 and scene.world_button.focus_mode == Control.FOCUS_ALL, "default: overlay closed, no live read, World (M) button focusable")
	_wo_key(scene, KEY_M)
	check(scene.world_overlay.visible and scene.capital_buttons.size() == 10 and scene.capital_buttons[0].has_focus(), "M opens the overlay; focus moves to the first capital")
	var texts: Array = scene.world_rows.get_children().filter(func(c): return c is Label).map(func(c): return c.text)
	check(texts.has("No active wars") and texts.has("Treaties"), "fixture overlay: No active wars, then the treaties")
	_wo_key(scene, KEY_ESCAPE)
	check(not scene.world_overlay.visible and scene.world_button.has_focus(), "Esc closes the overlay and does not leave the walk")
	scene.world_button.pressed.emit()
	check(scene.world_overlay.visible, "the World (M) button opens the overlay")
	scene.capital_buttons[3].pressed.emit()
	check(scene.nation_id == "korund" and not scene.world_overlay.visible and ProjectSettings.get_setting("harimu/walk/nation") == "korund", "picking Korund · Stonehearth switches the walk and closes the overlay")
	check(scene.summary.summary.nationId == "korund", "the summary card follows the picked capital")
	_drop(scene)
	ProjectSettings.set_setting("harimu/walk/nation", saved)


func test_overview_layout() -> void:
	var saved: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	for sc in [100, 125, 150]:
		ProjectSettings.set_setting("harimu/accessibility/text_scale", sc)
		var scene := _scene("aurelle", RS.sample_for("aurelle"))
		for item in fixture_headlines():
			scene._on_headline(item)
		scene._on_presence(NW.test_presence_roster("aurelle"))
		scene.open_talk(0)
		scene._process(0.016)
		scene._update_tags()
		scene._place_world()
		var br := _rect(scene.world_button)
		var clear: bool = br.position.x >= 0 and br.end.x <= 1280
		for t in scene.tag_nodes:
			clear = clear and (not t.visible or not br.intersects(t.get_global_rect()))
		for other in [scene.ticker_box, scene.hint_label.get_parent(), scene.talk_card, scene.place_panel, scene.presence_box, scene.summary_box]:
			clear = clear and not br.intersects(_rect(other))
		check(clear, "text scale %d: closed World (M) button clear of name tags, ticker, hint, talk card, place, presence and summary" % sc)
		scene.toggle_world_overview()
		scene._place_world()
		var orr := _rect(scene.world_overlay)
		check(orr.position.x >= 0 and orr.position.y >= 0 and orr.end.x <= 1280 and orr.end.y <= 800, "text scale %d: open overlay fits inside 1280x800 (%s)" % [sc, str(orr)])
		scene._process(0.016)
		scene._update_tags()
		var panels: Array = [scene.ticker_box, scene.hint_label.get_parent(), scene.talk_card, scene.place_panel, scene.presence_box, scene.summary_box, scene.tag_layer]
		var overlap := false
		var shown_tags := 0
		for c in panels:
			overlap = overlap or (c.visible and orr.intersects(_rect(c)))
		for t in scene.tag_nodes:
			shown_tags += 1 if t.visible and t.is_visible_in_tree() else 0
			overlap = overlap or (t.is_visible_in_tree() and orr.intersects(t.get_global_rect()))
		check(not overlap and not scene.summary_box.visible and not scene.tag_layer.visible, "text scale %d: open overlay does not intersect any visible HUD panel or name tag (%d tags visible)" % [sc, shown_tags])
		scene.toggle_world_overview()
		scene._process(0.016)
		scene._update_tags()
		var restored: bool = scene.summary_box.visible and scene.ticker_box.visible and scene.talk_card.visible and scene.presence_box.visible and scene.place_panel.visible and scene.tag_layer.visible
		check(restored and scene.tag_nodes.any(func(t): return t.is_visible_in_tree()), "text scale %d: closing the overlay restores the summary card, ticker, talk card, presence panel and name tags" % sc)
		_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved)


func test_overview_failed_read() -> void:
	var fixture: Dictionary = WO.from_fixture().data
	var source: RefCounted = WS.from_fixture()
	var cases := [
		["404", {"result": HTTPRequest.RESULT_SUCCESS, "code": 404, "headers": PackedStringArray(), "body": "{\"error\":\"Not found.\"}"}],
		["transport error", {"result": HTTPRequest.RESULT_CANT_CONNECT, "code": 0, "headers": PackedStringArray(), "body": JSON.stringify(fixture)}],
		["bad JSON", {"result": HTTPRequest.RESULT_SUCCESS, "code": 200, "headers": PackedStringArray(), "body": "not json"}],
		["no nations", {"result": HTTPRequest.RESULT_SUCCESS, "code": 200, "headers": PackedStringArray(), "body": "{\"gameDay\": 1, \"treaties\": []}"}],
	]
	for c in cases:
		var wo: RefCounted = WO.from_fixture()
		var stub := _summary_stub(c[1])
		wo.transport = func(_h): return stub
		await wo.load_live(root, source, "")
		var parts: Dictionary = wo.lines()
		check(wo.reads == 1 and not wo.live_ok and wo.data == fixture and parts.nations.size() == 10 and parts.treaties.size() == fixture.treaties.size(), "failed live read (%s): the fixture stays, with its nations and treaties" % c[0])


func test_overview_here_marker() -> void:
	var saved: Variant = ProjectSettings.get_setting("harimu/walk/nation", "aurelle")
	var scene := _scene("aurelle")
	scene.toggle_world_overview()
	var marked: Array = scene.capital_buttons.filter(func(b): return b.text.ends_with(" (here)"))
	check(marked.size() == 1 and marked[0].name == "Capital_aurelle", "the (here) marker is on the active nation's button (Aurelle)")
	scene._pick_capital("korund")
	scene.toggle_world_overview()
	marked = scene.capital_buttons.filter(func(b): return b.text.ends_with(" (here)"))
	check(scene.nation_id == "korund" and marked.size() == 1 and marked[0].name == "Capital_korund", "after picking Korund, (here) moves to Korund and leaves Aurelle")
	scene.toggle_world_overview()
	scene.switch_capital(1)
	scene.toggle_world_overview()
	marked = scene.capital_buttons.filter(func(b): return b.text.ends_with(" (here)"))
	check(scene.nation_id != "korund" and marked.size() == 1 and marked[0].name == "Capital_" + scene.nation_id, "after Next capital, (here) is on the new nation only")
	_drop(scene)
	ProjectSettings.set_setting("harimu/walk/nation", saved)


func _overview_scene(scale := 100) -> Node3D:
	ProjectSettings.set_setting("harimu/accessibility/text_scale", scale)
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	scene._process(0.016)
	return scene


func test_overview_updates_while_open() -> void:
	var saved: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	for sc in [100, 150]:
		var scene := _overview_scene(sc)
		check(not scene.ticker_box.visible and not scene.presence_box.visible, "text scale %d: ticker and presence start hidden" % sc)
		scene.toggle_world_overview()
		scene._on_headline(fixture_headlines()[0])
		scene._on_presence(NW.test_presence_roster("aurelle"))
		scene._process(0.016)
		check(scene.world_overlay.visible and not scene.ticker_box.visible and not scene.presence_box.visible, "text scale %d: a headline and a roster arriving while open stay hidden" % sc)
		scene.toggle_world_overview()
		check(not scene.world_overlay.visible and scene.ticker_box.visible and scene.presence_box.visible and scene.presence_title.text.begins_with("In the city now · 3"), "text scale %d: on close both appear with the newly arrived text" % sc)
		# E, open_talk and click-to-talk do not open the talk card while the overlay is open.
		scene.toggle_world_overview()
		_wo_key(scene, KEY_E)
		var opened: bool = scene.open_talk(0)
		scene._place_camera()
		var side: Vector2 = scene.camera.unproject_position(scene.resident_nodes[0].global_position)
		scene._unhandled_input(_mouse(side, true))
		scene._unhandled_input(_mouse(side, false))
		check(not opened and scene.talking < 0 and not scene.talk_card.visible, "text scale %d: E, open_talk and click-to-talk do not open the talk card while the overlay is open" % sc)
		scene.toggle_world_overview()
		check(scene.open_talk(0) and scene.talk_card.visible, "text scale %d: after closing, the talk card opens again" % sc)
		scene.toggle_world_overview()
		check(not scene.talk_card.visible, "text scale %d: an open talk card hides while the overlay is open" % sc)
		scene.toggle_world_overview()
		check(scene.talk_card.visible and scene.talking == 0, "text scale %d: closing restores the talk card that was open" % sc)
		_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved)


func test_overview_presence_changes() -> void:
	var scene := _overview_scene()
	scene._on_presence(NW.test_presence_roster("aurelle"))
	scene.toggle_world_overview()
	scene._on_presence({})
	check(not scene.presence_box.visible, "presence cleared while open stays hidden while open")
	scene.toggle_world_overview()
	check(not scene.presence_box.visible, "presence cleared while open stays hidden after close (no stale roster)")
	scene._on_presence(NW.test_presence_roster("aurelle"))
	scene.toggle_world_overview()
	var one: Dictionary = NW.test_presence_roster("aurelle").duplicate(true)
	one.members = one.members.slice(0, 1)
	one.count = 1
	scene._on_presence(one)
	check(not scene.presence_box.visible, "a new roster while open stays hidden while open")
	scene.toggle_world_overview()
	check(scene.presence_box.visible and scene.presence_title.text.begins_with("In the city now · 1") and not scene.presence_names.text.contains("Sieran"), "on close the presence panel shows the new roster: %s / %s" % [scene.presence_title.text, scene.presence_names.text.replace("\n", " | ")])
	_drop(scene)


func test_overview_ticker_expiry() -> void:
	var scene := _overview_scene()
	scene._on_headline(fixture_headlines()[0])
	scene._process(0.016)
	check(scene.ticker_box.visible, "a headline shows the ticker")
	scene.toggle_world_overview()
	for i in 40:
		scene._update_ticker(1.0)
	check(scene.ticker.current.is_empty() and not scene.ticker_box.visible, "the headline expires while the overlay is open")
	scene.toggle_world_overview()
	check(not scene.ticker_box.visible, "on close the expired ticker stays hidden immediately (no empty box)")
	_drop(scene)


func _nation_env(topic: String, seq: int, data: Dictionary) -> String:
	return JSON.stringify({"v": 1, "type": "nation.snapshot", "topic": topic, "seq": seq, "at": 1797461914, "data": data})


func _nation_feed(nation := "aurelle") -> RefCounted:
	var feed: RefCounted = _presence_feed()
	feed.follow_nation(nation, WF.nation_gate(true, false, "1", {"realtimeNation": true}, true))
	return feed


func test_nation_gate_and_stream() -> void:
	var on := {"realtimeNation": true}
	check(WF.nation_gate(false, false, "1", on, true) != "" and WF.nation_gate(true, true, "1", on, true) != "" and WF.nation_gate(true, false, "", on, true) != "", "nation gate: world/live off, offline, or no Harimu-Protocol: 1 keeps it off")
	check(WF.nation_gate(true, false, "1", on, false) == "nation off (signed out)", "nation gate: signed out keeps it off")
	check(WF.nation_gate(true, false, "1", {"realtimeCity": true}, true) != "" and WF.nation_gate(true, false, "1", {"realtimeNation": "true"}, true) != "" and WF.nation_gate(true, false, "1", {"realtimeNation": 1}, true) != "", "nation gate: realtimeNation omitted or not a boolean true keeps it off")
	check(WF.nation_gate(true, false, "1", on, true) == "", "nation gate: all conditions met opens it")
	var feed: RefCounted = _nation_feed()
	var s: RefCounted = sockets[sockets.size() - 1]
	var sent := _sent(s)
	check(sent.any(func(m): return m.get("type") == "subscribe" and m.get("topics") == ["nation:aurelle"]), "subscribes to nation:aurelle on the world socket")
	var snap: Dictionary = NW.test_nation_snapshot("aurelle")
	check(snap.nation.id == "aurelle" and snap.treaties.size() == 2 and snap.wars.is_empty(), "test snapshot: Aurelle's real entry, 2 treaties, no wars")
	s.push(_nation_env("nation:aurelle", 1, snap))
	feed.step(0.016)
	check(feed.nation_data.get("nation", {}).get("id") == "aurelle" and feed.nation_seq == 1, "nation.snapshot seq 1 stored")
	var newer: Dictionary = snap.duplicate(true)
	newer.gameDay = 774
	s.push(_nation_env("nation:aurelle", 1, newer))
	s.push(_nation_env("nation:aurelle", 3, newer))
	s.push(_nation_env("nation:aurelle", 2, snap))
	feed.step(0.016)
	check(feed.nation_seq == 3 and int(feed.nation_data.gameDay) == 774 and feed.duplicates >= 2, "duplicate and out-of-order seq dropped; newest kept")
	s.push(_nation_env("nation:aurelle", 4, {"nation": "bad"}))
	feed.step(0.016)
	check(feed.nation_seq == 3, "malformed nation.snapshot skipped")
	var before: int = s.sent.size()
	feed.follow_nation("korund", "")
	sent = _sent(s).slice(before)
	check(sent.size() == 2 and sent[0].type == "unsubscribe" and sent[0].topics == ["nation:aurelle"] and sent[1].type == "subscribe" and sent[1].topics == ["nation:korund"], "nation switch: unsubscribe nation:aurelle, then subscribe nation:korund")
	check(feed.nation_topic == "nation:korund" and feed.nation_data.is_empty(), "nation switch clears the old nation state")
	s.push(_nation_env("nation:aurelle", 9, snap))
	feed.step(0.016)
	check(feed.nation_data.is_empty(), "a late nation.snapshot for the old nation is ignored")
	feed.follow_nation("atlantis", "")
	check(feed.nation_topic == "", "an unknown nation slug is never subscribed")


func test_nation_refused() -> void:
	for reason in ["unauthorized", "forbidden"]:
		var feed: RefCounted = _nation_feed()
		var s: RefCounted = sockets[sockets.size() - 1]
		s.push(JSON.stringify({"v": 1, "type": "error", "seq": 1, "at": 1, "data": {"error": "no", "reason": reason}}))
		feed.step(0.016)
		check(feed.nation_refused == reason and feed.nation_data.is_empty() and feed.state in ["open", "live"], "%s: nation refused quietly, world feed stays up" % reason)
		var before: int = s.sent.size()
		s.ready_state = WebSocketPeer.STATE_CLOSED
		feed.step(0.016)
		for i in 400:
			feed.step(0.1)
		var again: RefCounted = s
		for i in 400:
			again = sockets[sockets.size() - 1]
			again.ready_state = WebSocketPeer.STATE_OPEN
			feed.step(0.1)
		var resent: Array = _sent(again).filter(func(m): return typeof(m) == TYPE_DICTIONARY and m.get("type") == "subscribe" and m.get("topics") == ["nation:aurelle"])
		check(again != s and resent.is_empty(), "%s: no nation re-subscribe after reconnect" % reason)


func test_nation_scene() -> void:
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	check(not scene.nation_box.visible and not scene.nation_active and scene.feed.nation_topic == "", "default scene: nation panel hidden, no nation subscription")
	scene._on_nation(NW.test_nation_snapshot("aurelle"))
	check(scene.nation_box.visible and scene.nation_label.text.begins_with("Aurelle · day 773\nWars: 0 · Treaties: 2"), "nation panel shows the nation, day, wars and treaties: %s" % scene.nation_label.text.replace("\n", " | "))
	scene._on_nation({})
	check(not scene.nation_box.visible and not scene.nation_active, "cleared nation state hides the panel")
	_drop(scene)


func test_nation_overview() -> void:
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	scene.toggle_world_overview()
	scene._on_nation(NW.test_nation_snapshot("aurelle"))
	check(scene.nation_active and not scene.nation_box.visible, "nation update arriving while the overview is open stays hidden")
	scene.toggle_world_overview()
	check(scene.nation_box.visible, "closing the overview shows the nation update that arrived")
	scene.toggle_world_overview()
	check(not scene.nation_box.visible, "opening the overview hides a visible nation panel")
	scene._on_nation({})
	scene.toggle_world_overview()
	check(not scene.nation_box.visible, "nation cleared while the overview is open stays hidden after close")
	scene._on_nation(NW.test_nation_snapshot("aurelle"))
	scene.toggle_world_overview()
	var korund: Dictionary = NW.test_nation_snapshot("korund")
	scene._on_nation(korund)
	check(not scene.nation_box.visible, "a newer nation update while open stays hidden")
	scene.toggle_world_overview()
	check(scene.nation_box.visible and scene.nation_label.text.begins_with("Korund · day 773"), "closing shows the newest nation update")
	_drop(scene)


func test_nation_layout() -> void:
	var saved_scale: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	var saved_nation: Variant = ProjectSettings.get_setting("harimu/walk/nation", "aurelle")
	for n in ["kindle", "aurelle", "korund"]:
		for sc in [100, 125, 150]:
			ProjectSettings.set_setting("harimu/accessibility/text_scale", sc)
			var scene := _scene(n, RS.sample_for(n))
			for item in fixture_headlines():
				scene._on_headline(item)
			scene._on_presence(NW.test_presence_roster(n))
			scene._on_nation(NW.test_nation_snapshot(n))
			scene.open_talk(0)
			scene._process(0.016)
			scene._update_tags()
			scene._place_nation()
			var nr := _rect(scene.nation_box)
			var clear: bool = scene.nation_box.visible and nr.position.x >= 0 and nr.position.y >= 0 and nr.end.y <= 800
			var shown := 0
			for t in scene.tag_nodes:
				if t.visible:
					shown += 1
					clear = clear and not nr.intersects(t.get_global_rect())
			for other in [scene.ticker_box, scene.hint_label.get_parent(), scene.talk_card, scene.place_panel, scene.presence_box, scene.summary_box, scene.world_button]:
				clear = clear and not nr.intersects(_rect(other))
			check(shown > 0 and clear, "%s text scale %d: nation panel clear of %d name tags, ticker, hint, talk card, place, presence, summary and World button" % [n, sc, shown])
			scene.switch_capital(1)
			scene._process(0.016)
			check(not scene.nation_box.visible, "%s text scale %d: switching capital clears the nation panel" % [n, sc])
			_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved_scale)
	ProjectSettings.set_setting("harimu/walk/nation", saved_nation)


func _settings_caps(scene: Node) -> Array:
	var out: Array = []
	for p in scene.settings_caps.get_children():
		out.append((p.get_child(0) as Label).text)
	return out


func test_settings_toggle() -> void:
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	check(not scene.settings_open and not scene.settings_box.visible and scene.settings_button.text == "Settings (O)", "settings: closed by default, Settings (O) button present")
	check(not InputMap.action_get_events("walk_forward").any(func(e): return e is InputEventKey and KEY_O in [e.physical_keycode, e.keycode]) and not InputMap.action_get_events("walk_back_out").any(func(e): return e is InputEventKey and KEY_O in [e.physical_keycode, e.keycode]), "settings: O is not bound to walk or Esc actions")
	_wo_key(scene, KEY_O)
	check(scene.settings_open and scene.settings_box.visible, "settings: O opens the drawer")
	check(scene.get_viewport().gui_get_focus_owner() == scene.scale_buttons[0], "settings: opening moves focus to the active text size button")
	_wo_key(scene, KEY_O)
	check(not scene.settings_open and not scene.settings_box.visible, "settings: O closes the drawer")
	scene.settings_button.pressed.emit()
	check(scene.settings_box.visible, "settings: the button opens the drawer")
	scene._unhandled_input(_esc())
	check(not scene.settings_open and not scene.settings_box.visible and is_instance_valid(scene) and scene.is_inside_tree(), "settings: Esc closes the drawer and stays in the walk")
	scene._unhandled_input(_esc())
	_drop(scene)


func test_settings_status() -> void:
	var scene := _scene("aurelle")
	check(scene.settings_label.text == "Settings\nOffline · fixture\nProtocol: —\nServer: —\nCapabilities:" and _settings_caps(scene) == ["None"], "settings status: offline default shows fixture badge, — and None: %s" % scene.settings_label.text.replace("\n", " | "))
	var live := {"sha": "2cb2eb5c23e1118756c4d0bed4da2844b04f5749", "protocol": {"min": 1, "max": 1},
		"features": {"worldSnapshot": true, "citySummary": true, "realtimeWorld": "true", "realtimeCity": 1, "realtimeNation": true}}
	scene.set_settings_status(live, "1")
	check(scene.settings_label.text == "Settings\nOnline · live\nProtocol: 1\nServer: 2cb2eb5c\nCapabilities:", "settings status: live /api/version shows online, protocol and 8-char sha: %s" % scene.settings_label.text.replace("\n", " | "))
	check(_settings_caps(scene) == ["worldSnapshot", "citySummary", "realtimeNation"], "settings status: only strict boolean true capabilities are enabled pills (\"true\", 1 rejected): %s" % str(_settings_caps(scene)))
	scene.set_settings_status({"sha": "unknown", "features": {"realtimeWorld": false}}, "")
	check(scene.settings_label.text.contains("Server: —") and scene.settings_label.text.contains("Protocol: —") and _settings_caps(scene) == ["None"], "settings status: unknown sha and no enabled capability show — and None")
	scene.set_settings_status({}, "")
	check(scene.settings_label.text.contains("Offline · fixture"), "settings status: a failed version read stays offline")
	_drop(scene)


func test_settings_version_body() -> void:
	var ok: WS = await live_case(reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), FileAccess.get_file_as_string(RAW)))
	check(str(ok.version_body.get("sha", "")) != "", "WorldSource keeps the GET /api/version body (sha) for the settings drawer: %s" % str(ok.version_body.get("sha", "")))
	realtime_stubs.append(stub)
	var bad: WS = await live_case(reply(HTTPRequest.RESULT_CANT_CONNECT, 0, PackedStringArray(), ""), reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), FileAccess.get_file_as_string(RAW)))
	check(bad.version_body.is_empty(), "a failed version read leaves no version body (settings stays offline)")
	realtime_stubs.append(stub)


func test_settings_scale() -> void:
	var saved_scale: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	var saved_nation: Variant = ProjectSettings.get_setting("harimu/walk/nation", "aurelle")
	for n in ["kindle", "aurelle", "korund"]:
		ProjectSettings.set_setting("harimu/accessibility/text_scale", 100)
		var scene := _scene(n, RS.sample_for(n))
		for item in fixture_headlines():
			scene._on_headline(item)
		scene._on_presence(NW.test_presence_roster(n))
		scene._on_nation(NW.test_nation_snapshot(n))
		scene.toggle_settings()
		var base: int = scene.place_label.get_theme_font_size("font_size")
		for sc in [125, 150, 100]:
			scene.scale_buttons[[100, 125, 150].find(sc)].pressed.emit()
			scene._process(0.016)
			scene._update_tags()
			var want := roundi(13.0 * sc / 100.0)
			var fonts: bool = scene.text_scale == sc and int(ProjectSettings.get_setting("harimu/accessibility/text_scale", 0)) == sc
			for l in [scene.place_label, scene.hint_label, scene.ticker_title, scene.presence_names, scene.nation_label, scene.summary_label, scene.settings_label, scene.talk_name, scene.world_button, scene.settings_button, scene.scale_buttons[0], scene.tag_nodes[0].get_child(0)]:
				fonts = fonts and l.get_theme_font_size("font_size") == roundi(want * (1.25 if l == scene.talk_name else 1.15 if l == scene.ticker_title else 1.0))
			check(fonts and scene.scale_buttons[[100, 125, 150].find(sc)].text.begins_with("✓"), "%s: live text size %d%% updates every HUD font and marks the active button" % [n, sc])
			var dr := _rect(scene.settings_box)
			var br := _rect(scene.settings_button)
			var clear: bool = scene.settings_box.visible and dr.position.x >= 0 and dr.end.x <= 1280 and br.position.x >= 0
			var shown := 0
			for t in scene.tag_nodes:
				if t.visible:
					shown += 1
					clear = clear and not dr.intersects(t.get_global_rect()) and not br.intersects(t.get_global_rect())
			for other in [scene.place_panel, scene.ticker_box, scene.hint_label.get_parent(), scene.presence_box, scene.nation_box, scene.summary_box, scene.world_button]:
				clear = clear and not dr.intersects(_rect(other)) and not br.intersects(_rect(other))
			clear = clear and not dr.intersects(br)
			check(shown > 0 and clear, "%s text size %d%%: open settings drawer and button clear of %d name tags, place, ticker, hint, presence, nation, summary and World button" % [n, sc, shown])
		check(base == 13, "%s: starts at 100%%" % n)
		_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved_scale)
	ProjectSettings.set_setting("harimu/walk/nation", saved_nation)


func test_settings_hide_restore() -> void:
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	scene.toggle_world_overview()
	_wo_key(scene, KEY_O)
	check(not scene.settings_open, "settings: O does nothing while World Overview is open")
	scene.toggle_world_overview()
	scene.toggle_settings()
	scene.toggle_world_overview()
	check(scene.settings_open and not scene.settings_box.visible, "settings: opening World Overview hides the open drawer")
	scene.set_settings_status({"sha": "2cb2eb5c23e1118756c4d0bed4da2844b04f5749", "protocol": {"min": 1, "max": 1}, "features": {"realtimeCity": true}}, "1")
	check(not scene.settings_box.visible and scene.settings_label.text.contains("Online · live"), "settings: status arriving while the overview is open updates the text and stays hidden")
	scene.toggle_world_overview()
	check(scene.settings_box.visible and _settings_caps(scene) == ["realtimeCity"], "settings: closing the overview restores the drawer with the latest status")
	scene.open_talk(0)
	check(scene.settings_open and not scene.settings_box.visible, "settings: opening the talk card hides the open drawer")
	scene.set_settings_status({}, "")
	check(not scene.settings_box.visible and scene.settings_label.text.contains("Offline · fixture"), "settings: status arriving while the talk card is open updates the text and stays hidden")
	_wo_key(scene, KEY_O)
	check(scene.settings_open, "settings: O does nothing while the talk card is open")
	scene.close_talk()
	check(scene.settings_box.visible, "settings: closing the talk card restores the drawer")
	scene.toggle_settings()
	scene.open_talk(0)
	scene.close_talk()
	check(not scene.settings_box.visible, "settings: a closed drawer stays closed after the talk card closes")
	_drop(scene)


func _err(reason: String, topic: Variant = null, with_topic := false) -> String:
	var m := {"v": 1, "type": "error", "seq": 1, "at": 1, "data": {"error": "no", "reason": reason}}
	if with_topic:
		m["topic"] = topic
	return JSON.stringify(m)


## City presence and nation updates both followed and filled, on one socket.
func _both_feed() -> RefCounted:
	var feed: RefCounted = _nation_feed()
	var s: RefCounted = sockets[sockets.size() - 1]
	s.push(_env("city.presence", 1, NW.test_presence_roster("kindle"), "city:forgehaven"))
	s.push(_nation_env("nation:aurelle", 1, NW.test_nation_snapshot("aurelle")))
	feed.step(0.016)
	return feed


func test_error_topic_scope() -> void:
	for reason in ["unauthorized", "forbidden"]:
		var feed: RefCounted = _both_feed()
		var s: RefCounted = sockets[sockets.size() - 1]
		check(not feed.presence.is_empty() and not feed.nation_data.is_empty() and feed.city_topic == "city:forgehaven", "%s: city roster and nation snapshot stored" % reason)
		s.push(_err(reason, "city:stonehearth", true))
		s.push(_err(reason, "nation:korund", true))
		feed.step(0.016)
		check(feed.presence_refused == "" and feed.nation_refused == "" and not feed.presence.is_empty() and not feed.nation_data.is_empty(), "%s: stale error topics for a left city or nation are ignored" % reason)
		s.push(_err(reason, "city:forgehaven", true))
		feed.step(0.016)
		check(feed.presence_refused == reason and feed.presence.is_empty(), "%s: a city-topic error refuses city presence" % reason)
		check(feed.nation_refused == "" and not feed.nation_data.is_empty() and feed.nation_subscribed and feed.state in ["open", "live"], "%s: a city-topic error leaves nation updates and the world feed intact" % reason)
		feed = _both_feed()
		s = sockets[sockets.size() - 1]
		s.push(_err(reason, "nation:aurelle", true))
		feed.step(0.016)
		check(feed.nation_refused == reason and feed.nation_data.is_empty(), "%s: a nation-topic error refuses nation updates" % reason)
		check(feed.presence_refused == "" and not feed.presence.is_empty() and feed.city_subscribed and feed.state in ["open", "live"], "%s: a nation-topic error leaves city presence and the world feed intact" % reason)
		var again: RefCounted = s
		s.ready_state = WebSocketPeer.STATE_CLOSED
		feed.step(0.016)
		for i in 400:
			feed.step(0.1)
		for i in 400:
			again = sockets[sockets.size() - 1]
			again.ready_state = WebSocketPeer.STATE_OPEN
			feed.step(0.1)
		var subs: Array = _sent(again).filter(func(m): return typeof(m) == TYPE_DICTIONARY and m.get("type") == "subscribe")
		check(again != s and subs.any(func(m): return m.get("topics") == ["city:forgehaven"]) and not subs.any(func(m): return m.get("topics") == ["nation:aurelle"]), "%s: after reconnect the refused nation is not re-subscribed, the city is" % reason)
		for topic in [null, "", 7, "world"]:
			feed = _both_feed()
			s = sockets[sockets.size() - 1]
			s.push(_err(reason, topic, topic != null))
			feed.step(0.016)
			check(feed.presence_refused == reason and feed.nation_refused == reason and feed.presence.is_empty() and feed.nation_data.is_empty() and feed.state in ["open", "live"], "%s: error topic %s falls back to refusing both, world feed stays up" % [reason, str(topic)])


func test_nation_switch_after_refusal() -> void:
	var feed: RefCounted = _nation_feed()
	var s: RefCounted = sockets[sockets.size() - 1]
	s.push(_err("forbidden"))
	feed.step(0.016)
	check(feed.nation_refused == "forbidden", "nation refused before the switch")
	feed.follow_nation("korund", "")
	var sent: Array = _sent(s).filter(func(m): return typeof(m) == TYPE_DICTIONARY and m.get("type") == "subscribe" and m.get("topics") == ["nation:korund"])
	check(feed.nation_refused == "" and feed.nation_topic == "nation:korund" and sent.size() == 1, "nation switch after a refusal clears the refusal and subscribes to the new nation")
	s.push(_nation_env("nation:korund", 1, NW.test_nation_snapshot("korund")))
	feed.step(0.016)
	check(feed.nation_data.get("nation", {}).get("id") == "korund", "the new nation snapshot after a refusal is stored")


func test_settings_six_caps() -> void:
	var saved_scale: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	var all := {"worldSnapshot": true, "citySummary": true, "realtimeWorld": true, "realtimeCity": true, "realtimeNation": true, "realtimeErrorTopic": true}
	var scene := _scene("aurelle")
	scene.set_settings_status({"sha": "abc", "features": all}, "1")
	check(_settings_caps(scene) == ["worldSnapshot", "citySummary", "realtimeWorld", "realtimeCity", "realtimeNation", "realtimeErrorTopic"], "settings: all 6 capability pills, realtimeErrorTopic included: %s" % str(_settings_caps(scene)))
	var mixed: Dictionary = all.duplicate()
	mixed["realtimeErrorTopic"] = "true"
	scene.set_settings_status({"sha": "abc", "features": mixed}, "1")
	check(not _settings_caps(scene).has("realtimeErrorTopic"), "settings: realtimeErrorTopic \"true\" (string) is not enabled")
	_drop(scene)
	for n in ["kindle", "aurelle", "korund"]:
		for sc in [100, 125, 150]:
			ProjectSettings.set_setting("harimu/accessibility/text_scale", sc)
			scene = _scene(n, RS.sample_for(n))
			for item in fixture_headlines():
				scene._on_headline(item)
			scene._on_presence(NW.test_presence_roster(n))
			scene._on_nation(NW.test_nation_snapshot(n))
			scene.set_settings_status({"sha": "2cb2eb5c23e1118756c4d0bed4da2844b04f5749", "protocol": {"min": 1, "max": 1}, "features": all}, "1")
			scene.toggle_settings()
			scene._process(0.016)
			scene._update_tags()
			var dr := _rect(scene.settings_box)
			var clear: bool = scene.settings_box.visible and _settings_caps(scene).size() == 6 and dr.end.x <= 1280 and dr.end.y <= 800
			var shown := 0
			for t in scene.tag_nodes:
				if t.visible:
					shown += 1
					clear = clear and not dr.intersects(t.get_global_rect())
			for other in [scene.place_panel, scene.ticker_box, scene.hint_label.get_parent(), scene.presence_box, scene.nation_box, scene.summary_box, scene.world_button, scene.settings_button]:
				clear = clear and not dr.intersects(_rect(other))
			check(shown > 0 and clear, "%s text size %d%%: settings with all 6 capability pills clear of %d name tags and every HUD panel" % [n, sc, shown])
			_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved_scale)


func test_settings_esc_talk_first() -> void:
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	scene.toggle_settings()
	check(scene.open_talk(0) and scene.settings_open and not scene.settings_box.visible, "settings open, then talk card open: the drawer is hidden but stays open")
	scene._unhandled_input(_esc())
	check(scene.talking < 0 and not scene.talk_card.visible and scene.settings_open and scene.settings_box.visible, "first Esc closes the talk card and the settings drawer reappears")
	scene._unhandled_input(_esc())
	check(not scene.settings_open and not scene.settings_box.visible and scene.is_inside_tree(), "second Esc closes the settings drawer and stays in the walk")
	_drop(scene)


const WI_UNREST := '{"width":30,"height":24,"nations":[{"nationId":"kindle","unrest":65,"band":"Riot"},{"nationId":"aurelle","unrest":38,"band":"Tense"}],"cells":[],"unpublished":["korund"]}'
const WI_RESOURCES := '{"width":30,"height":24,"cells":[],"totals":[{"resource":"stone","squares":61},{"resource":"fuel","squares":50}]}'


func _intel_texts(scene: Node) -> Array:
	var out: Array = []
	for n in scene.world_rows.find_children("*", "Label", true, false):
		out.append((n as Label).text)
	return out


func _key_on(c: Control, code: Key) -> void:
	var e := InputEventKey.new()
	e.keycode = code
	e.pressed = true
	c.gui_input.emit(e)


func test_intel_gate_and_reads() -> void:
	var on := {"mapOverlays": true}
	check(WO.intel_gate_reason(false, false, "1", on) == "offline" and WO.intel_gate_reason(true, true, "1", on) == "offline", "intel gate: world/live off or offline/shot/bench is offline")
	check(WO.intel_gate_reason(true, false, "", on) == "unavailable" and WO.intel_gate_reason(true, false, "1", {"mapOverlays": "true"}) == "unavailable" and WO.intel_gate_reason(true, false, "1", {}) == "unavailable", "intel gate: no Harimu-Protocol: 1, or mapOverlays not boolean true, is unavailable")
	check(WO.intel_gate_reason(true, false, "1", on) == "", "intel gate: all conditions met opens the reads")
	var source: RefCounted = WS.from_fixture()
	var wo: RefCounted = WO.from_fixture()
	var ok := {"result": HTTPRequest.RESULT_SUCCESS, "code": 200, "headers": PackedStringArray(["Harimu-Protocol: 1"])}
	var su := _summary_stub(ok.merged({"body": WI_UNREST}))
	var sr := _summary_stub(ok.merged({"body": WI_RESOURCES}))
	wo.transport = func(_h): return su if su.calls == 0 else sr
	await wo.load_intel(root, source, "")
	su._answer()
	sr._answer()
	check(wo.intel_reads == 2 and wo.intel_state == {"unrest": "live", "resources": "live"} and su.url.ends_with("/api/world/unrest") and sr.url.ends_with("/api/world/resources") and su.headers.has("Harimu-Protocol: 1"), "intel reads: GET /api/world/unrest and /api/world/resources with Harimu-Protocol: 1")
	check(wo.intel_lines() == [["Unrest by nation", true], ["Kindle Republic · Riot · unrest 65", false], ["Aurelle · Tense · unrest 38", false], ["Korund · not published", false], ["Resources · squares", true], ["Stone · 61", false], ["Fuel · 50", false]], "intel lines: preview unrest and resource totals, nation names from the snapshot: %s" % str(wo.intel_lines()))
	for c in [["404", {"result": HTTPRequest.RESULT_SUCCESS, "code": 404, "headers": PackedStringArray(), "body": "{\"error\":\"Not found.\"}"}], ["bad JSON", ok.merged({"body": "not json"})], ["404 with a valid body", {"result": HTTPRequest.RESULT_SUCCESS, "code": 404, "headers": PackedStringArray(), "body": WI_UNREST}], ["wrong shape", ok.merged({"body": "{\"cells\": []}"})]]:
		wo = WO.from_fixture()
		su = _summary_stub(c[1])
		sr = _summary_stub(ok.merged({"body": WI_RESOURCES}))
		wo.transport = func(_h): return su if su.calls == 0 else sr
		await wo.load_intel(root, source, "")
		su._answer()
		sr._answer()
		check(wo.intel_state.unrest == "unavailable" and wo.intel_state.resources == "live" and wo.intel_lines().has(["Unrest unavailable", false]) and wo.intel_lines().has(["Stone · 61", false]), "unrest %s: unrest unavailable, resources still live" % c[0])
	wo = WO.from_fixture()
	su = _summary_stub(ok.merged({"body": WI_UNREST}))
	sr = _summary_stub({"result": HTTPRequest.RESULT_SUCCESS, "code": 500, "headers": PackedStringArray(), "body": ""})
	wo.transport = func(_h): return su if su.calls == 0 else sr
	await wo.load_intel(root, source, "")
	su._answer()
	sr._answer()
	check(wo.intel_state.unrest == "live" and wo.intel_state.resources == "unavailable" and wo.intel_lines().has(["Kindle Republic · Riot · unrest 65", false]) and wo.intel_lines().has(["Resources unavailable", false]), "resources 500: resources unavailable, unrest still live")
	wo = WO.from_fixture()
	await wo.load_intel(root, source, "offline")
	check(wo.intel_reads == 0 and wo.intel_lines() == [["Unrest by nation", true], ["Unrest unavailable offline", false], ["Resources · squares", true], ["Resources unavailable offline", false]], "offline: no intel reads, truthful offline text")
	wo = WO.from_fixture()
	await wo.load_intel(root, source, "unavailable")
	check(wo.intel_reads == 0 and wo.intel_lines().has(["Unrest unavailable", false]), "gate closed while live: no reads, unavailable text")


func test_intel_tabs() -> void:
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	scene.toggle_world_overview()
	check(scene.overview_tabs.size() == 4 and scene.overview_tabs[0].text == "✓ Overview" and scene.overview_tabs[1].text == "World Intel" and not scene.intel_tab, "overview opens on the Overview tab, marked active")
	check(scene.overview_tabs[0].focus_mode == Control.FOCUS_ALL and scene.overview_tabs[1].focus_mode == Control.FOCUS_ALL, "tabs are keyboard focusable")
	scene.overview_tabs[1].pressed.emit()
	check(scene.intel_tab and scene.overview_tabs[1].text == "✓ World Intel" and scene.capital_buttons.is_empty() and _intel_texts(scene).has("Unrest unavailable offline"), "World Intel tab: shows intel, offline fallback text")
	check(scene.world_overlay.visible and scene.get_viewport().gui_get_focus_owner() == scene.overview_tabs[1], "switching tabs keeps the overlay open and focuses the active tab")
	_key_on(scene.overview_tabs[1], KEY_LEFT)
	check(not scene.intel_tab and scene.overview_tabs[0].text == "✓ Overview" and not scene.capital_buttons.is_empty(), "Left arrow returns to the Overview tab")
	_key_on(scene.overview_tabs[0], KEY_RIGHT)
	check(scene.intel_tab, "Right arrow opens the World Intel tab")
	scene.overview.intel = {"unrest": JSON.parse_string(WI_UNREST), "resources": JSON.parse_string(WI_RESOURCES)}
	scene.overview.intel_gate = ""
	scene.overview.intel_state = {"unrest": "live", "resources": "unavailable"}
	scene._refresh_intel_tab()
	var texts := _intel_texts(scene)
	check(scene.intel_tab and texts.has("Kindle Republic · Riot · unrest 65") and texts.has("Resources unavailable") and scene.world_overlay.visible, "intel reads settling while the tab is open redraw it: %s" % str(texts))
	check(not scene.summary_box.visible and not scene.tag_layer.visible, "World Intel tab keeps the HUD hidden under the overlay")
	scene._unhandled_input(_esc())
	check(not scene.world_overlay.visible and scene.tag_layer.visible, "Esc closes the overlay from the World Intel tab and restores the HUD")
	scene.toggle_world_overview()
	check(not scene.intel_tab and scene.overview_tabs[0].text == "✓ Overview", "reopening the overlay starts on the Overview tab")
	_drop(scene)


func test_intel_layout() -> void:
	var saved_scale: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	for n in ["kindle", "aurelle", "korund"]:
		for sc in [100, 125, 150]:
			ProjectSettings.set_setting("harimu/accessibility/text_scale", sc)
			var scene := _scene(n, RS.sample_for(n))
			scene.overview.intel = {"unrest": JSON.parse_string(WI_UNREST), "resources": JSON.parse_string(WI_RESOURCES)}
			scene.overview.intel_state = {"unrest": "live", "resources": "live"}
			scene.toggle_world_overview()
			scene.show_intel_tab(true)
			scene._process(0.016)
			var r := _rect(scene.world_overlay)
			var inside: bool = r.position.x >= 0 and r.position.y >= 0 and r.end.x <= 1280 and r.end.y <= 800
			var clear: bool = inside and not r.intersects(_rect(scene.world_button)) and not r.intersects(_rect(scene.settings_button))
			check(clear and _intel_texts(scene).has("Stone · 61"), "%s text size %d%%: World Intel tab inside the viewport, clear of World (M) and Settings (O): %s" % [n, sc, str(r)])
			_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved_scale)


func test_bad_topic_ignored() -> void:
	for topic in ["city:forgehaven", "nation:aurelle"]:
		var feed: RefCounted = _both_feed()
		var s: RefCounted = sockets[sockets.size() - 1]
		s.push(JSON.stringify({"v": 1, "type": "error", "topic": topic, "seq": 9, "at": 1, "data": {"error": "Unknown topic.", "reason": "bad_topic"}}))
		feed.step(0.016)
		check(feed.presence_refused == "" and feed.nation_refused == "" and not feed.presence.is_empty() and not feed.nation_data.is_empty() and feed.city_subscribed and feed.nation_subscribed, "bad_topic error for %s is ignored: city and nation stay subscribed" % topic)


const AC_POS := '{"width":30,"height":24,"units":[{"unitId":"kindle-home-guard","nationId":"kindle","name":"Kindle Home Guard","x":5,"y":4,"status":"home","towardNationId":null,"supply":{"cut":false,"cutDays":0,"strengthLossPct":0,"rangeSquares":5}},{"unitId":"korund-home-guard","nationId":"korund","name":"Korund Home Brigade","x":18,"y":4,"status":"home","towardNationId":null,"supply":{"cut":false,"cutDays":0,"strengthLossPct":0,"rangeSquares":5}},{"unitId":"aurelle-home-guard","nationId":"aurelle","name":"Aurelle Home Company","x":12,"y":14,"status":"home","towardNationId":null,"supply":{"cut":false,"cutDays":0,"strengthLossPct":0,"rangeSquares":5}}]}'
const AC_BAT := '{"battles":[]}'
const AC_CON := '{"enabled":true,"congregations":[{"id":"kinward-rite:forgehaven","faithId":"kinward-rite","faithName":"Kinward Rite","nationId":"kindle","cityId":"forgehaven","cityName":"Forgehaven","joinable":true,"members":1,"officiant":{"name":null,"sinceGameDay":248906}},{"id":"fair-wind-vow:forgehaven","faithId":"fair-wind-vow","faithName":"Fair-Wind Vow","nationId":"kindle","cityId":"forgehaven","cityName":"Forgehaven","joinable":true,"members":0,"officiant":null},{"id":"open-hand:forgehaven","faithId":"open-hand","faithName":"The Open Hand","nationId":"kindle","cityId":"forgehaven","cityName":"Forgehaven","joinable":true,"members":0,"officiant":null},{"id":"kinward-rite:stonehearth","faithId":"kinward-rite","faithName":"Kinward Rite","nationId":"korund","cityId":"stonehearth","cityName":"Stonehearth","joinable":false,"members":0,"officiant":null},{"id":"fair-wind-vow:stonehearth","faithId":"fair-wind-vow","faithName":"Fair-Wind Vow","nationId":"korund","cityId":"stonehearth","cityName":"Stonehearth","joinable":false,"members":0,"officiant":null},{"id":"open-hand:stonehearth","faithId":"open-hand","faithName":"The Open Hand","nationId":"korund","cityId":"stonehearth","cityName":"Stonehearth","joinable":false,"members":0,"officiant":null},{"id":"kinward-rite:highspire","faithId":"kinward-rite","faithName":"Kinward Rite","nationId":"aurelle","cityId":"highspire","cityName":"Highspire","joinable":true,"members":0,"officiant":null},{"id":"fair-wind-vow:highspire","faithId":"fair-wind-vow","faithName":"Fair-Wind Vow","nationId":"aurelle","cityId":"highspire","cityName":"Highspire","joinable":true,"members":0,"officiant":null},{"id":"open-hand:highspire","faithId":"open-hand","faithName":"The Open Hand","nationId":"aurelle","cityId":"highspire","cityName":"Highspire","joinable":true,"members":0,"officiant":null}],"you":null,"officiantChallengeGameDays":7,"explanation":"Congregations and clergy office give social standing only. They never change wages, production, prices or combat.","donations":null}'
const AC_KINDS := ["positions", "battles", "congregations"]


func _army_load(bodies: Array, codes: Array = [200, 200, 200]) -> RefCounted:
	var wo: RefCounted = WO.from_fixture()
	var stubs: Array = []
	for i in 3:
		stubs.append(_summary_stub({"result": HTTPRequest.RESULT_SUCCESS, "code": codes[i], "headers": PackedStringArray(["Harimu-Protocol: 1"]), "body": bodies[i]}))
	var n := [0]
	wo.transport = func(_h):
		n[0] += 1
		return stubs[mini(n[0] - 1, 2)]
	await wo.load_army(root, WS.from_fixture(), "")
	for st in stubs:
		if st.calls > 0:
			st._answer()
	wo.set_meta("stubs", stubs)
	return wo


func _flat(wo: RefCounted) -> Array:
	var out: Array = []
	for sec in wo.army_sections():
		out.append_array(sec[1])
	return out


func test_army_reads() -> void:
	check(WO.army_gate_reason(false, false, "1") == "offline" and WO.army_gate_reason(true, true, "1") == "offline" and WO.army_gate_reason(true, false, "") == "unavailable" and WO.army_gate_reason(true, false, "1") == "", "army gate: live + not offline/shot/bench + Harimu-Protocol: 1")
	var wo := await _army_load([AC_POS, AC_BAT, AC_CON])
	var stubs: Array = wo.get_meta("stubs")
	check(wo.army_reads == 3 and stubs[0].url.ends_with("/api/army/positions") and stubs[1].url.ends_with("/api/army/battles") and stubs[2].url.ends_with("/api/congregations") and stubs[0].headers.has("Harimu-Protocol: 1") and stubs[2].headers.has("Harimu-Protocol: 1"), "army reads: the 3 GETs with Harimu-Protocol: 1")
	check(_flat(wo) == ["Kindle Home Guard · home", "Korund Home Brigade · home", "Aurelle Home Company · home", "No active battles", "Kinward Rite · Forgehaven · 1 member", "Fair-Wind Vow · Forgehaven · 0 members", "The Open Hand · Forgehaven · 0 members", "Kinward Rite · Stonehearth · 0 members", "Fair-Wind Vow · Stonehearth · 0 members", "+4 more"], "army lines from preview data, long congregation list capped with +N more: %s" % str(_flat(wo)))
	var bad := [["404 flag off", 404, AC_POS], ["404 with an empty list", 404, '{"units":[],"battles":[],"congregations":[],"enabled":true}'], ["500", 500, ""], ["bad JSON", 200, "not json"], ["wrong shape", 200, '{"enabled":"yes"}'], ["congregations enabled not boolean", 200, '{"enabled":"yes","congregations":[]}'], ["array body", 200, "[]"]]
	for dir in 2:
		for b in bad:
			var bodies := [AC_POS, AC_BAT, AC_CON]
			var codes := [200, 200, 200]
			var k: int = 0 if dir == 0 else 2
			var other: int = 2 - k
			bodies[k] = b[2]
			codes[k] = b[1]
			wo = await _army_load(bodies, codes)
			var f := _flat(wo)
			var fail_text: String = ["Army positions unavailable", "Congregations unavailable"][dir]
			var ok_text: String = "Kinward Rite · Forgehaven · 1 member" if dir == 0 else "Kindle Home Guard · home"
			check(wo.army_state[AC_KINDS[k]] == "unavailable" and wo.army_state[AC_KINDS[other]] == "live" and wo.army_state.battles == "live" and f.has(fail_text) and f.has(ok_text) and f.has("No active battles"), "%s %s: it is unavailable, the others stay live: %s" % [AC_KINDS[k], b[0], str(f)])
	wo = WO.from_fixture()
	await wo.load_army(root, WS.from_fixture(), "offline")
	check(wo.army_reads == 0 and _flat(wo) == ["Army positions unavailable offline", "Battles unavailable offline", "Congregations unavailable offline"], "offline: no army reads, truthful offline text")
	wo = WO.from_fixture()
	await wo.load_army(root, WS.from_fixture(), "unavailable")
	check(wo.army_reads == 0 and _flat(wo).has("Battles unavailable"), "gate closed while live: no reads, unavailable text")
	wo = await _army_load([AC_POS.replace('"status":"home","towardNationId":null', '"status":"marching","towardNationId":"korund"'), '{"battles":[{"attackerNationId":"kindle","defenderNationId":"korund","status":"ongoing"}]}', AC_CON.replace('"enabled":true', '"enabled":false')])
	var f2 := _flat(wo)
	check(f2.has("Kindle Home Guard · marching toward Korund") and f2.has("Kindle Republic vs Korund · ongoing") and f2.has("Congregations are off"), "marching units name their target, battles show both nations, faith off: %s" % str(f2))
	wo = await _army_load(['{"units":[]}', AC_BAT, '{"enabled":true,"congregations":[]}'])
	check(_flat(wo) == ["No army units", "No active battles", "No congregations"], "empty lists: truthful empty text")


func test_army_tabs() -> void:
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	scene.toggle_world_overview()
	check(scene.overview_tabs.size() == 4 and scene.overview_tabs[2].text == "Armies & Congregations" and scene.overview_tabs[0].text == "✓ Overview", "third tab Armies & Congregations, Overview active on open")
	scene.overview_tabs[2].pressed.emit()
	check(scene.army_tab and scene.overview_tabs[2].text == "✓ Armies & Congregations" and scene.capital_buttons.is_empty() and _intel_texts(scene).has("Army positions unavailable offline"), "Armies & Congregations tab: offline fallback text")
	check(scene.get_viewport().gui_get_focus_owner() == scene.overview_tabs[2], "switching to the third tab focuses it")
	_key_on(scene.overview_tabs[2], KEY_RIGHT)
	check(scene.land_tab and scene.overview_tabs[3].text == "✓ Territory & Jobs", "Right arrow from Armies & Congregations opens Territory & Jobs")
	_key_on(scene.overview_tabs[2], KEY_LEFT)
	check(scene.intel_tab and not scene.army_tab, "Left arrow from the third tab opens World Intel")
	_key_on(scene.overview_tabs[1], KEY_RIGHT)
	check(scene.army_tab, "Right arrow from World Intel opens Armies & Congregations")
	scene.overview_tabs[0].grab_focus()
	scene.overview.army = {"positions": JSON.parse_string(AC_POS), "battles": JSON.parse_string(AC_BAT), "congregations": JSON.parse_string(AC_CON)}
	scene.overview.army_gate = ""
	scene.overview.army_state = {"positions": "live", "battles": "live", "congregations": "live"}
	scene._refresh_intel_tab()
	check(scene.army_tab and _intel_texts(scene).has("Kindle Home Guard · home") and scene.get_viewport().gui_get_focus_owner() == scene.overview_tabs[0], "army reads settling redraw the tab without taking focus from the Overview tab")
	scene.overview.intel = {"unrest": {}, "resources": JSON.parse_string(WI_RESOURCES)}
	scene.show_intel_tab(true)
	scene.overview_tabs[2].grab_focus()
	scene.overview.intel_state = {"unrest": "unavailable", "resources": "live"}
	scene._refresh_intel_tab()
	check(scene.intel_tab and scene.get_viewport().gui_get_focus_owner() == scene.overview_tabs[2], "intel reads settling redraw World Intel without taking focus from the third tab")
	scene.show_overview_tab(2)
	scene._unhandled_input(_esc())
	check(not scene.world_overlay.visible and scene.tag_layer.visible, "Esc closes the overlay from the tabs and restores the HUD")
	scene.toggle_world_overview()
	check(not scene.intel_tab and not scene.army_tab and scene.overview_tabs[0].text == "✓ Overview", "reopening the overlay starts on the Overview tab")
	_drop(scene)


func _sort_all(n: Node) -> void:
	var cs := n.find_children("*", "Container", true, false)
	cs.reverse()
	for c in cs:
		c.notification(Container.NOTIFICATION_SORT_CHILDREN)


func _column_count(scene: Node) -> int:
	for g in scene.world_rows.find_children("*", "GridContainer", true, false):
		if (g as GridContainer).columns > 1:
			return (g as GridContainer).columns if g.get_child_count() == (g as GridContainer).columns else -1
	return 0


func _columns_apart(scene: Node) -> bool:
	var cols: Array = []
	for g in scene.world_rows.find_children("*", "GridContainer", true, false):
		if (g as GridContainer).columns > 1:
			cols = g.get_children()
	if cols.size() < 2:
		return false
	for i in cols.size():
		for j in range(i + 1, cols.size()):
			if (cols[i] as Control).get_global_rect().intersects((cols[j] as Control).get_global_rect()):
				return false
	return true


func test_army_layout() -> void:
	var saved_scale: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	for n in ["kindle", "aurelle", "korund"]:
		for sc in [100, 125, 150]:
			ProjectSettings.set_setting("harimu/accessibility/text_scale", sc)
			var scene := _scene(n, RS.sample_for(n))
			scene.overview.army = {"positions": JSON.parse_string(AC_POS), "battles": JSON.parse_string(AC_BAT), "congregations": JSON.parse_string(AC_CON)}
			scene.overview.army_state = {"positions": "live", "battles": "live", "congregations": "live"}
			scene.overview.land = {"ownership": JSON.parse_string(TJ_OWN), "jobs": JSON.parse_string(TJ_JOBS)}
			scene.overview.land_state = {"ownership": "live", "jobs": "live"}
			scene.overview.intel = {"unrest": JSON.parse_string(WI_UNREST), "resources": JSON.parse_string(WI_RESOURCES)}
			scene.overview.intel_state = {"unrest": "live", "resources": "live"}
			scene.toggle_world_overview()
			scene._process(0.016)
			_sort_all(scene.world_overlay)
			var bar := true
			for i in 3:
				bar = bar and not (scene.overview_tabs[i] as Control).get_global_rect().intersects((scene.overview_tabs[i + 1] as Control).get_global_rect())
			var panel := _rect(scene.world_overlay)
			bar = bar and panel.encloses((scene.overview_tabs[3] as Control).get_global_rect()) and panel.end.x <= 1280
			check(bar, "%s text size %d%%: the 4 tabs sit side by side inside the overlay" % [n, sc])
			check(_columns_apart(scene), "%s text size %d%%: Overview columns do not overlap" % [n, sc])
			scene.show_intel_tab(true)
			scene._process(0.016)
			_sort_all(scene.world_overlay)
			check(_columns_apart(scene), "%s text size %d%%: World Intel columns exist and do not overlap" % [n, sc])
			scene.show_overview_tab(2)
			scene._process(0.016)
			_sort_all(scene.world_overlay)
			var r: Rect2 = scene.world_overlay.get_global_rect()
			check(r.position.x >= 0 and r.position.y >= 0 and r.end.x <= 1280 and r.end.y <= 800 and _intel_texts(scene).has("+4 more"), "%s text size %d%%: Armies & Congregations tab inside the viewport: %s" % [n, sc, str(r)])
			check(_columns_apart(scene) and _column_count(scene) == 3, "%s text size %d%%: Armies & Congregations has 3 columns that do not overlap" % [n, sc])
			scene.show_overview_tab(3)
			scene._process(0.016)
			_sort_all(scene.world_overlay)
			r = scene.world_overlay.get_global_rect()
			check(r.position.x >= 0 and r.position.y >= 0 and r.end.x <= 1280 and r.end.y <= 800 and _intel_texts(scene).has("+3 more"), "%s text size %d%%: Territory & Jobs tab inside the viewport: %s" % [n, sc, str(r)])
			check(_columns_apart(scene) and _column_count(scene) == 2, "%s text size %d%%: Territory & Jobs has 2 columns that do not overlap" % [n, sc])
			_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved_scale)


const TJ_OWN := '{"width":30,"height":24,"cells":[],"totals":[{"nationId":"aurelle","squares":26},{"nationId":"confluence","squares":26},{"nationId":"kindle","squares":26},{"nationId":"korund","squares":26}],"contested":[],"occupied":[]}'
const TJ_JOBS := '{"jobTypes":[{"id":"farming","name":"Farming","family":"primary","playable":true,"jobs":[{"id":"harvest","nation":"kindle","status":"playable"},{"id":"korund-food-production","nation":"korund","status":"playable"},{"id":"aurelle-food-estate","nation":"aurelle","status":"playable"}]},{"id":"orchard","name":"Orchard","family":"primary","playable":true,"jobs":[{"id":"orchard","nation":"kindle","status":"playable"}]},{"id":"herding","name":"Herding","family":"primary","playable":true,"jobs":[{"id":"herding","nation":"kindle","status":"playable"}]},{"id":"forestry","name":"Forestry","family":"primary","playable":true,"jobs":[{"id":"logging","nation":"kindle","status":"playable"}]},{"id":"quarrying","name":"Quarrying","family":"primary","playable":true,"jobs":[{"id":"korund-quarry-gang","nation":"korund","status":"playable"},{"id":"aurelle-quarry-charter","nation":"aurelle","status":"playable"}]},{"id":"foundry","name":"Foundry and industry","family":"craft-industry","playable":true,"jobs":[{"id":"korund-foundry-hand","nation":"korund","status":"playable"},{"id":"aurelle-foundry-charter","nation":"aurelle","status":"playable"}]},{"id":"freight","name":"Freight","family":"commerce","playable":true,"jobs":[{"id":"freight","nation":"kindle","status":"playable"},{"id":"korund-rail-crew","nation":"korund","status":"playable"}]},{"id":"archive","name":"Archive and clerk","family":"public-service","playable":true,"jobs":[{"id":"archive","nation":"kindle","status":"playable"},{"id":"korund-plan-clerk","nation":"korund","status":"playable"}]}]}'
const TJ_FLAGS := {"mapOverlays": true, "mvpJobTypes": true}


func _land_load(bodies: Array, codes: Array = [200, 200], features: Dictionary = TJ_FLAGS, order: Array = [0, 1]) -> RefCounted:
	var wo: RefCounted = WO.from_fixture()
	var stubs: Array = []
	for i in 2:
		stubs.append(_summary_stub({"result": HTTPRequest.RESULT_SUCCESS, "code": codes[i], "headers": PackedStringArray(["Harimu-Protocol: 1"]), "body": bodies[i]}))
	var made: Array = []
	wo.transport = func(_h):
		var st: Node = stubs[0] if stubs[0].calls == 0 and features.get("mapOverlays") == true else stubs[1]
		if features.get("mapOverlays") != true:
			st = stubs[1]
		made.append(st)
		return st
	var source: RefCounted = WS.from_fixture()
	source.version_features = features
	await wo.load_land(root, source, "")
	for i in order:
		if stubs[i].calls > 0:
			stubs[i]._answer()
	wo.set_meta("stubs", stubs)
	return wo


func _lflat(wo: RefCounted) -> Array:
	var out: Array = []
	for sec in wo.land_sections():
		out.append_array(sec[1])
	return out


func test_land_reads() -> void:
	check(WO.land_gate_reason(false, false, "1", TJ_FLAGS) == "offline" and WO.land_gate_reason(true, true, "1", TJ_FLAGS) == "offline" and WO.land_gate_reason(true, false, "", TJ_FLAGS) == "unavailable" and WO.land_gate_reason(true, false, "1", null) == "unavailable" and WO.land_gate_reason(true, false, "1", TJ_FLAGS) == "", "territory gate: live + not offline/shot/bench + Harimu-Protocol: 1 + a features object")
	var wo := await _land_load([TJ_OWN, TJ_JOBS])
	var stubs: Array = wo.get_meta("stubs")
	check(wo.land_reads == 2 and stubs[0].url.ends_with("/api/world/ownership") and stubs[1].url.ends_with("/api/jobs/types") and stubs[0].headers.has("Harimu-Protocol: 1") and stubs[1].headers.has("Harimu-Protocol: 1"), "territory reads: GET /api/world/ownership and GET /api/jobs/types with Harimu-Protocol: 1")
	var f := _lflat(wo)
	check(f == ["Aurelle · 26 squares", "The Confluence · 26 squares", "Kindle Republic · 26 squares", "Korund · 26 squares", "0 contested squares", "0 occupied squares", "Farming · playable · Kindle Republic, Korund, Aurelle", "Orchard · playable · Kindle Republic", "Herding · playable · Kindle Republic", "Forestry · playable · Kindle Republic", "Quarrying · playable · Korund, Aurelle", "+3 more"], "territory and jobs lines from preview data, 8 job types capped to 5 + +3 more: %s" % str(f))
	var bad := [["404 flag off", 404, TJ_OWN], ["404 with a valid body", 404, '{"totals":[],"jobTypes":[]}'], ["500", 500, ""], ["bad JSON", 200, "not json"], ["wrong shape", 200, '{"cells":[]}'], ["array body", 200, "[]"]]
	for dir in 2:
		for b in bad:
			var bodies := [TJ_OWN, TJ_JOBS]
			var codes := [200, 200]
			bodies[dir] = b[2]
			codes[dir] = b[1]
			wo = await _land_load(bodies, codes, TJ_FLAGS, [1, 0] if dir == 0 else [0, 1])
			f = _lflat(wo)
			var ok: bool = wo.land_state[["ownership", "jobs"][dir]] == "unavailable" and wo.land_state[["jobs", "ownership"][dir]] == "live"
			ok = ok and f.has(["Territory unavailable", "Jobs unavailable"][dir]) and f.has(["Farming · playable · Kindle Republic, Korund, Aurelle", "Aurelle · 26 squares"][dir])
			check(ok, "%s %s (answers in reverse order): it is unavailable, the other stays live: %s" % [["ownership", "jobs"][dir], b[0], str(f)])
	for fl in [{"mapOverlays": true}, {"mvpJobTypes": true}, {"mapOverlays": "true", "mvpJobTypes": 1}]:
		wo = await _land_load([TJ_OWN, TJ_JOBS], [200, 200], fl)
		var reads := (1 if (typeof(fl.get("mapOverlays")) == TYPE_BOOL and fl.get("mapOverlays") == true) else 0) + (1 if (typeof(fl.get("mvpJobTypes")) == TYPE_BOOL and fl.get("mvpJobTypes") == true) else 0)
		check(wo.land_reads == reads and (wo.land_state.ownership == "live") == ((typeof(fl.get("mapOverlays")) == TYPE_BOOL and fl.get("mapOverlays") == true)) and (wo.land_state.jobs == "live") == ((typeof(fl.get("mvpJobTypes")) == TYPE_BOOL and fl.get("mvpJobTypes") == true)), "feature flags gate each read on its own: %s -> %s" % [str(fl), str(wo.land_state)])
	wo = WO.from_fixture()
	await wo.load_land(root, WS.from_fixture(), "offline")
	check(wo.land_reads == 0 and _lflat(wo) == ["Territory unavailable offline", "Jobs unavailable offline"], "offline: no territory reads, truthful offline text")
	wo = await _land_load(['{"totals":[]}', '{"jobTypes":[]}'])
	check(_lflat(wo) == ["No territory reported", "No job types"], "empty lists: truthful empty text")
	wo = await _land_load([TJ_OWN.replace(',"contested":[],"occupied":[]', '').replace('"squares":26', '"squares":1'), TJ_JOBS])
	check(_lflat(wo).has("Aurelle · 1 square") and not _lflat(wo).has("0 contested squares"), "war flag off (no contested/occupied keys): no war lines; singular square")


func test_land_tabs() -> void:
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	scene.toggle_world_overview()
	check(scene.overview_tabs.size() == 4 and scene.overview_tabs[3].text == "Territory & Jobs" and scene.overview_tabs[0].text == "✓ Overview", "fourth tab Territory & Jobs, Overview active on open")
	scene.overview_tabs[3].pressed.emit()
	check(scene.land_tab and scene.capital_buttons.is_empty() and _intel_texts(scene).has("Territory unavailable offline") and _intel_texts(scene).has("Jobs unavailable offline"), "Territory & Jobs tab: offline fallback text")
	check(scene.get_viewport().gui_get_focus_owner() == scene.overview_tabs[3], "switching to the fourth tab focuses it")
	_key_on(scene.overview_tabs[3], KEY_RIGHT)
	check(scene.land_tab, "Right arrow on the last tab stays there")
	_key_on(scene.overview_tabs[3], KEY_LEFT)
	check(scene.army_tab and not scene.land_tab, "Left arrow from the fourth tab opens Armies & Congregations")
	scene.overview_tabs[3].pressed.emit()
	scene.overview_tabs[0].grab_focus()
	scene.overview.land = {"ownership": JSON.parse_string(TJ_OWN), "jobs": JSON.parse_string(TJ_JOBS)}
	scene.overview.land_gate = ""
	scene.overview.land_state = {"ownership": "live", "jobs": "live"}
	scene._refresh_intel_tab()
	check(scene.land_tab and _intel_texts(scene).has("Aurelle · 26 squares") and scene.get_viewport().gui_get_focus_owner() == scene.overview_tabs[0], "territory reads settling redraw the tab without taking focus from the Overview tab")
	scene._unhandled_input(_esc())
	check(not scene.world_overlay.visible and scene.tag_layer.visible, "Esc closes the overlay from Territory & Jobs and restores the HUD")
	scene.toggle_world_overview()
	check(not scene.land_tab and not scene.army_tab and scene.overview_tabs[0].text == "✓ Overview", "reopening the overlay starts on the Overview tab")
	_drop(scene)


func test_army_caps_and_order() -> void:
	for n in [6, 7]:
		var units: Array = []
		for i in n:
			units.append({"name": "Unit %d" % i, "status": "home", "towardNationId": null})
		var wo := await _army_load([JSON.stringify({"units": units}), AC_BAT, AC_CON])
		var pos: Array = wo.army_sections()[0][1]
		check(pos.size() == 6 and (pos[5] == "Unit 5 · home" if n == 6 else pos[5] == "+2 more"), "%d army units: %s: %s" % [n, "all 6 shown" if n == 6 else "5 shown and +2 more", str(pos)])
	var wo: RefCounted = WO.from_fixture()
	var sb := _summary_stub({"result": HTTPRequest.RESULT_SUCCESS, "code": 200, "headers": PackedStringArray(), "body": AC_BAT})
	var sp := _summary_stub({"result": HTTPRequest.RESULT_SUCCESS, "code": 500, "headers": PackedStringArray(), "body": ""})
	var sc := _summary_stub({"result": HTTPRequest.RESULT_SUCCESS, "code": 200, "headers": PackedStringArray(), "body": AC_CON})
	wo.transport = func(_h): return sp if sp.calls == 0 and sb.calls == 0 and sc.calls == 0 else (sb if sb.calls == 0 else sc)
	await wo.load_army(root, WS.from_fixture(), "")
	sb._answer()
	sc._answer()
	sp._answer()
	check(wo.army_state == {"positions": "unavailable", "battles": "live", "congregations": "live"} and _flat(wo).has("No active battles"), "positions fails after battles and congregations settled: the others stay live: %s" % str(wo.army_state))


## Synthetic test account from the existing local server test tests/protocol-schemas-signed-in-reads-part1-1727.test.mjs
## (GET /api/citizen as its "alice" fixture on SQLite). Not a real person.
const CP_BODY := '{"profile":{"nationId":"kindle","displayName":"Private alice","capacity":18,"influence":1240,"standing":"Good standing","waterSecurity":71,"wardStability":86,"citizenship":{"enrolledAt":"2026-01-15T12:00:00.000Z","graceEndsAt":"2026-01-17T12:00:00.000Z","changesRemaining":1,"politicalActionTaken":false,"canChange":true,"lockedReason":null}}}'


func _cp_key(code: Key) -> InputEventKey:
	var e := InputEventKey.new()
	e.keycode = code
	e.pressed = true
	return e


func _cp_scene(code: int, body: String) -> Array:
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	var st := _summary_stub({})
	scene.overview.transport = func(_h): return st
	return [scene, st]


func _cp_answer(st: Node, code: int, body: String) -> void:
	st.reply = {"result": HTTPRequest.RESULT_SUCCESS, "code": code, "headers": PackedStringArray(), "body": body}
	st._answer()


func test_citizen_profile() -> void:
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	scene._unhandled_input(_cp_key(KEY_P))
	check(not scene.citizen_enabled and not scene.citizen_button.visible and not scene.citizen_box.visible and scene.citizen_reads == 0, "citizen profile: dormant and hidden by default, P does nothing")
	_drop(scene)
	for g in [[true, false, "1", false, "signed out"], [false, false, "1", true, "offline"], [true, true, "1", true, "offline"], [true, false, "", true, "unavailable"], [true, false, "1", true, ""]]:
		var pair := _cp_scene(200, CP_BODY)
		scene = pair[0]
		scene.start_citizen(g[0], g[1], g[2], g[3])
		var want: String = g[4]
		var ok: bool = NW.citizen_gate(g[0], g[1], g[2], g[3]) == want and pair[1].calls == (1 if want == "" else 0)
		if want == "signed out":
			ok = ok and not scene.citizen_button.visible and not scene.citizen_box.visible
		elif want != "":
			scene.toggle_citizen()
			ok = ok and scene.citizen_label.text == ("Citizen profile unavailable offline" if want == "offline" else "Citizen profile unavailable")
		else:
			ok = ok and pair[1].url.ends_with("/api/citizen") and pair[1].headers.has("Harimu-Protocol: 1")
			_cp_answer(pair[1], 200, CP_BODY)
			scene.start_citizen(true, false, "1", true)
			ok = ok and pair[1].calls == 1 and scene.citizen_reads == 1
		check(ok, "citizen profile gate %s: %s" % [str(g), scene.citizen_label.text])
		_drop(scene)

	var cases := [
		[401, '{"error":"Sign in required."}', "Citizen profile unavailable: sign in required"],
		[401, CP_BODY, "Citizen profile unavailable: sign in required"],
		[500, CP_BODY, "Citizen profile unavailable"],
		[200, "not json", "Citizen profile unavailable"],
		[200, "[]", "Citizen profile unavailable"],
		[200, "{}", "Citizen profile unavailable"],
		[200, '{"profile":[]}', "Citizen profile unavailable"],
		[200, '{"profile":{"capacity":"18"}}', "Citizen profile unavailable"],
		[200, '{"profile":{"waterSecurity":101}}', "Citizen profile unavailable"],
		[200, '{"profile":{"citizenship":[]}}', "Citizen profile unavailable"],
		[200, '{"profile":null}', "No citizen profile yet"],
	]
	for c in cases:
		var pair := _cp_scene(c[0], c[1])
		scene = pair[0]
		scene.start_citizen(true, false, "1", true)
		_cp_answer(pair[1], c[0], c[1])
		check(scene.citizen_label.text == c[2], "citizen profile %d %s -> %s" % [c[0], c[1].left(40), scene.citizen_label.text])
		_drop(scene)

	var saved_scale: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	for sc in [100, 125, 150]:
		ProjectSettings.set_setting("harimu/accessibility/text_scale", sc)
		var pair := _cp_scene(200, CP_BODY)
		scene = pair[0]
		for item in fixture_headlines():
			scene._on_headline(item)
		scene._on_presence(NW.test_presence_roster("aurelle"))
		scene._on_nation(NW.test_nation_snapshot("aurelle"))
		scene.start_citizen(true, false, "1", true)
		check(scene.citizen_label.text == "Loading citizen profile…", "citizen profile: loading until the read settles")
		scene._unhandled_input(_cp_key(KEY_P))
		check(scene.citizen_box.visible and scene.get_viewport().gui_get_focus_owner() == scene.citizen_close, "citizen profile: P opens it and focuses Close")
		_cp_answer(pair[1], 200, CP_BODY)
		var expected := "Name: Private alice\nNation: Kindle Republic\nCapacity: 18\nInfluence: 1240\nStanding: Good standing\nWater security: 71%\nWard stability: 86%\nEnrolled: 2026-01-15\nChanges left: 1"
		check(scene.citizen_label.text == expected and scene.get_viewport().gui_get_focus_owner() == scene.citizen_close, "citizen profile: shows the server's profile and keeps focus on async update: %s" % scene.citizen_label.text)
		var missing: Array = scene.citizen_profile_lines({"profile": {"displayName": null}})
		check(missing.size() == 9 and missing[0] == "Name: Not provided" and missing[8] == "Changes left: Not provided", "citizen profile: missing and null fields are named as not provided")
		for i in 2:
			if i == 1:
				scene.citizen_lines = scene.citizen_profile_lines({"profile": {"displayName": "Private alice ".repeat(8)}})
				scene._render_citizen()
			scene._process(0.016)
			_sort_all(scene.citizen_box)
			scene._place_citizen()
			var r: Rect2 = scene.citizen_box.get_global_rect()
			var clear: bool = Rect2(Vector2.ZERO, Vector2(1280, 800)).encloses(r)
			for other in [scene.place_panel, scene.summary_box, scene.ticker_box, scene.nation_box, scene.presence_box, scene.world_button, scene.settings_button, scene.citizen_button]:
				if (other as Control).visible and r.intersects(_world_rect_global(other)):
					clear = false
			for t in scene.tag_nodes:
				if (t as Control).visible and r.intersects((t as Control).get_global_rect()):
					clear = false
			clear = clear and r.size.x <= 230.0 * sc / 100.0 + 30.0
			check(clear, "citizen profile text size %d%%: inside the viewport and clear of other controls: %s" % [sc, str(r)])
		if sc == 100:
			for pair_date in [["2026-01-15", "2026-01-15"], ["2026-01-15T12:00:00+02:00", "2026-01-15"], ["unknown", "unknown"], ["2026-13-45T00:00:00Z", "2026-13-45T00:00:00Z"], ["2026-01-15 and later", "2026-01-15 and later"]]:
				check(scene.citizen_profile_lines({"profile": {"citizenship": {"enrolledAt": pair_date[0]}}})[7] == "Enrolled: " + pair_date[1], "citizen profile enrollment date %s" % pair_date[0])
		scene.toggle_citizen()
		var before: Array = scene.tag_nodes.map(func(t): return [t.visible, t.get_global_rect()])
		var forced: Control = null
		for t in scene.tag_nodes:
			if (t as Control).visible:
				forced = t
				break
		scene.toggle_citizen()
		var natural_ok: bool = forced != null
		for i in scene.tag_nodes.size():
			var t: Control = scene.tag_nodes[i]
			var under: bool = before[i][0] and scene.citizen_box.get_global_rect().intersects(before[i][1])
			natural_ok = natural_ok and t.visible == (before[i][0] and not under)
		check(natural_ok, "citizen profile text size %d%%: only resident name tags under the panel are hidden" % sc)
		if forced != null:
			forced.position = scene.citizen_box.global_position + Vector2(8, 8)
			forced.visible = true
			scene._hide_tags_under_citizen()
		var forced_hidden: bool = forced != null and not forced.visible
		scene.toggle_citizen()
		var after: Array = scene.tag_nodes.map(func(t): return [t.visible, t.get_global_rect()])
		check(forced_hidden and after == before, "citizen profile text size %d%%: an overlapping name tag is hidden and restored on close" % sc)
		scene.toggle_citizen()
		scene.open_talk(0)
		scene.citizen_button.pressed.emit()
		scene.settings_button.pressed.emit()
		check(scene.citizen_button.visible == scene.settings_button.visible and scene.citizen_button.disabled == scene.settings_button.disabled and not scene.citizen_box.visible and not scene.settings_box.visible, "citizen profile and Settings buttons behave alike while the talk card is open")
		scene.close_talk()
		check(scene.citizen_box.visible, "citizen profile: restored when the talk card closes")
		var focus: StyleBoxFlat = scene.citizen_close.get_theme_stylebox("focus")
		check(focus.border_width_top == 3 and focus.border_color == Color("#f6ead3") and scene.citizen_close.focus_mode == Control.FOCUS_ALL and scene.citizen_button.focus_mode == Control.FOCUS_ALL and scene.citizen_label.get_theme_color("font_color") == Color("#f6ead3"), "citizen profile: keyboard focusable controls with the 3px focus ring")
		scene.toggle_world_overview()
		check(not scene.citizen_box.visible and not scene.citizen_button.visible, "citizen profile: hidden under the World Overview")
		scene._unhandled_input(_esc())
		check(scene.citizen_box.visible and scene.citizen_button.visible, "citizen profile: restored when the World Overview closes")
		scene._unhandled_input(_esc())
		check(not scene.citizen_box.visible and scene.get_viewport().gui_get_focus_owner() == scene.citizen_button, "citizen profile: Esc closes it and returns focus to Profile (P)")
		scene.citizen_button.pressed.emit()
		check(scene.citizen_box.visible, "citizen profile: the Profile button opens it")
		scene.toggle_settings()
		check(not scene.citizen_box.visible and scene.settings_box.visible, "citizen profile: opening Settings closes the profile")
		scene.start_citizen(true, false, "1", false)
		check(not scene.citizen_button.visible and not scene.citizen_box.visible and scene.citizen_lines.is_empty(), "citizen profile: signed out hides it and clears the data")
		_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved_scale)


func _world_rect_global(c: Control) -> Rect2:
	return Rect2(c.global_position, Vector2(maxf(c.size.x, c.get_combined_minimum_size().x), maxf(c.size.y, c.get_combined_minimum_size().y)))


func _prefs_write(path: String, content: String) -> void:
	var f := FileAccess.open(path, FileAccess.WRITE)
	f.store_string(content)
	f.close()


func _prefs_scene(path: String) -> Node3D:
	var scene: Node3D = load("res://scenes/neighborhood_walk.tscn").instantiate()
	scene.nation_id = "aurelle"
	scene.settings_path_override = path
	if tag_viewport == null:
		tag_viewport = SubViewport.new()
		tag_viewport.size = Vector2i(1280, 800)
		root.add_child(tag_viewport)
	tag_viewport.add_child(scene)
	return scene


func test_persist_text_scale() -> void:
	var saved_scale: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	var dir := OS.get_cache_dir().path_join("harimu-text-scale-test-%d" % OS.get_process_id())
	DirAccess.make_dir_recursive_absolute(dir)
	var path := dir.path_join("settings.cfg")
	if FileAccess.file_exists(path):
		DirAccess.remove_absolute(path)
	var plain := _scene("aurelle")
	check(NW.default_settings_path == "" and plain.settings_path == "", "persisted text size: the test runner does not use the real settings file")
	_drop(plain)

	var scene := _prefs_scene(path)
	check(scene.text_scale == 100 and not FileAccess.file_exists(path), "persisted text size: missing file starts at 100% and launching writes nothing")
	for sc in [150, 125, 100, 125]:
		scene.scale_buttons[[100, 125, 150].find(sc)].pressed.emit()
		var cfg := ConfigFile.new()
		var err := cfg.load(path)
		check(err == OK and cfg.get_sections() == PackedStringArray(["accessibility"]) and cfg.get_section_keys("accessibility") == PackedStringArray(["text_scale"]) and cfg.get_value("accessibility", "text_scale") == sc, "persisted text size: choosing %d%% saves only that scale" % sc)
		_drop(scene)
		ProjectSettings.set_setting("harimu/accessibility/text_scale", 100)
		scene = _prefs_scene(path)
		check(scene.text_scale == sc and scene.place_label.get_theme_font_size("font_size") == roundi(13.0 * sc / 100.0) and scene.scale_buttons[[100, 125, 150].find(sc)].text.begins_with("✓"), "persisted text size: a new scene restores %d%%" % sc)
	scene.set_text_scale(200)
	check(NW.read_text_scale(path) == 125, "persisted text size: an unsupported choice is not saved")
	var before := FileAccess.get_file_as_string(path)
	check(NW.launch_text_scale({"text-scale": "150"}, path) == 150 and NW.launch_text_scale({"text-scale": "abc"}, path) == 100 and NW.launch_text_scale({}, path) == 125 and FileAccess.get_file_as_string(path) == before, "persisted text size: --text-scale overrides this launch without changing the saved choice")
	_drop(scene)

	for bad in ["[accessibility]\ntext_scale=200\n", "[accessibility]\ntext_scale=125.5\n", "[accessibility]\ntext_scale=\"150\"\n", "[accessibility]\ntext_scale=true\n", "[accessibility]\nother=150\n", "[broken\ntext_scale=", ""]:
		_prefs_write(path, bad)
		scene = _prefs_scene(path)
		check(scene.text_scale == 100, "persisted text size: invalid or corrupt file %s starts at 100%%" % JSON.stringify(bad))
		_drop(scene)

	scene = _prefs_scene(dir.path_join("missing-dir").path_join("settings.cfg"))
	scene.set_text_scale(150)
	check(scene.text_scale == 150 and scene.place_label.get_theme_font_size("font_size") == roundi(13.0 * 1.5), "persisted text size: a failed save still applies the choice for this session")
	_drop(scene)
	DirAccess.remove_absolute(path)
	DirAccess.remove_absolute(dir)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved_scale)

func _controls_ids(scene: Node) -> Array:
	var ids: Array = []
	for c in scene.controls_grid.get_children():
		if str(c.name).begins_with("Key_"):
			ids.append(str(c.name).trim_prefix("Key_"))
	return ids


func test_settings_controls() -> void:
	var saved_scale: Variant = ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", 100)
	var scene := _scene("aurelle", RS.sample_for("aurelle"))
	var base := ["walk", "talk", "world", "settings", "tabs", "back"]
	check(_controls_ids(scene) == base, "controls: dormant profile is omitted")
	_wo_key(scene, KEY_P)
	check(not scene.citizen_open, "controls: dormant P does nothing")
	scene.start_citizen(false, true, "1", true)
	check(_controls_ids(scene) == ["walk", "talk", "world", "settings", "citizen", "tabs", "back"], "controls: enabling profile adds P")
	for id in _controls_ids(scene):
		var keys: Array = NW.control_keys(id)
		var key_label: Label = scene.controls_grid.get_node("Key_" + id)
		var action_label: Label = scene.controls_grid.get_node("Action_" + id)
		var listed := true
		for k in keys:
			listed = listed and key_label.text.contains(NW.control_key_text(k))
		check(not keys.is_empty() and listed and action_label.text == NW.CONTROLS[id].text, "controls: %s displays its keys and action" % id)
		for k in keys:
			var ok := false
			match id:
				"walk":
					var start := Vector2(scene.x, scene.z)
					var e := _key(k)
					Input.parse_input_event(e)
					Input.flush_buffered_events()
					scene._process(0.016)
					var up := _key(k)
					up.pressed = false
					Input.parse_input_event(up)
					Input.flush_buffered_events()
					var moved := Vector2(scene.x, scene.z) - start
					if k in [KEY_W, KEY_UP]:
						ok = moved.y > 0.0
					elif k in [KEY_S, KEY_DOWN]:
						ok = moved.y < 0.0
					elif k in [KEY_A, KEY_LEFT]:
						ok = moved.x > 0.0
					else:
						ok = moved.x < 0.0
					scene.x = start.x
					scene.z = start.y
				"talk":
					_wo_key(scene, k)
					ok = scene.talking >= 0 and scene.talk_card.visible
					scene.close_talk()
				"world":
					_wo_key(scene, k)
					ok = scene.world_overlay.visible
					_wo_key(scene, k)
					ok = ok and not scene.world_overlay.visible
				"settings":
					_wo_key(scene, k)
					ok = scene.settings_box.visible
					_wo_key(scene, k)
					ok = ok and not scene.settings_box.visible
				"citizen":
					_wo_key(scene, k)
					ok = scene.citizen_box.visible
					_wo_key(scene, k)
					ok = ok and not scene.citizen_box.visible
				"tabs":
					scene.toggle_world_overview()
					scene.show_overview_tab(1)
					_key_on(scene.overview_tabs[1], k)
					var next: int = 1 if k == KEY_RIGHT else -1
					var tab_button: Button = scene.overview_tabs[1 + next]
					ok = tab_button.text.begins_with("✓")
					scene.toggle_world_overview()
				"back":
					scene.toggle_settings()
					_wo_key(scene, k)
					ok = not scene.settings_box.visible and scene.settings_button.has_focus()
			check(ok, "controls: listed %s key %s performs its action" % [id, OS.get_keycode_string(k)])
	scene.toggle_settings()
	scene.start_citizen(false, true, "1", false)
	check(_controls_ids(scene) == base and scene.settings_box.visible and scene.scale_buttons[0].has_focus(), "controls: disabling profile removes P and keeps focus")
	_drop(scene)

	var me := {"key": "h:0", "name": "Citizen", "nationId": "aurelle", "kind": "human", "status": "idle", "you": true}
	var others: Array = RS.sample_for("aurelle")
	for initial in [[], [me], [me] + others]:
		scene = _scene("aurelle", initial)
		scene.toggle_settings()
		var talkable: bool = initial.size() > 1
		var without_talk: Array = base.filter(func(id): return id != "talk")
		check(_controls_ids(scene) == (base if talkable else without_talk), "controls: E is listed initially only with a talkable resident (%d residents)" % initial.size())
		scene.residents = [me]
		scene._process(0.016)
		check(_controls_ids(scene) == without_talk, "controls: E is removed when only the viewer remains")
		scene.residents = [me] + others
		scene._process(0.016)
		check(_controls_ids(scene) == base and scene.scale_buttons[0].has_focus(), "controls: E is added when a talkable resident appears, keeping focus")
		scene.go_to_nation("kindle")
		check(scene.residents.is_empty() and _controls_ids(scene) == without_talk, "controls: switching to a nation without residents removes E")
		scene.residents = others
		scene._update_prompt()
		check(_controls_ids(scene) == base, "controls: residents arriving after a nation switch add E")
		scene.residents = []
		scene._process(0.016)
		check(_controls_ids(scene) == without_talk, "controls: clearing residents removes E")
		_drop(scene)

	var all := {}
	for cap in NW.SETTINGS_CAPS:
		all[cap] = true
	for sc in [100, 125, 150]:
		ProjectSettings.set_setting("harimu/accessibility/text_scale", sc)
		scene = _scene("aurelle", RS.sample_for("aurelle"))
		for item in fixture_headlines():
			scene._on_headline(item)
		scene._on_presence(NW.test_presence_roster("aurelle"))
		scene._on_nation(NW.test_nation_snapshot("aurelle"))
		scene.set_settings_status({"sha": "2cb2eb5c23e1118756c4d0bed4da2844b04f5749", "features": all}, "1")
		scene._process(0.016)
		var before: Array = scene.tag_nodes.map(func(t): return [t.visible, t.get_global_rect()])
		scene.toggle_settings()
		var vp: Viewport = tag_viewport
		var visited: Array = []
		for i in 20:
			var f := vp.gui_get_focus_owner()
			if f != null and not visited.has(f):
				visited.append(f)
			var tab := _key(KEY_TAB)
			vp.push_input(tab)
			var release := _key(KEY_TAB)
			release.pressed = false
			vp.push_input(release)
		var reachable := true
		for b in scene.scale_buttons:
			reachable = reachable and visited.has(b)
		check(reachable, "controls text size %d%%: Tab reaches every text size button" % sc)
		for enabled in [false, true]:
			scene.start_citizen(false, true, "1", enabled)
			scene._process(0.016)
			_sort_all(scene)
			scene._place_settings()
			scene._place_citizen()
			scene._update_tags()
			var dr: Rect2 = scene.settings_box.get_global_rect()
			var clear: bool = Rect2(Vector2.ZERO, Vector2(1280, 800)).encloses(dr) and _settings_caps(scene).size() == 6
			for other in [scene.place_panel, scene.ticker_box, scene.hint_label.get_parent(), scene.presence_box, scene.nation_box, scene.summary_box, scene.world_button, scene.settings_button, scene.citizen_button]:
				if (other as Control).visible and dr.intersects(_world_rect_global(other)):
					clear = false
			for t in scene.tag_nodes:
				if (t as Control).visible and dr.intersects((t as Control).get_global_rect()):
					clear = false
			var labels: Array = scene.settings_box.find_children("*", "Control", true, false).filter(func(c): return c is Label or c is Button)
			for i in labels.size():
				var l: Control = labels[i]
				var lr := l.get_global_rect()
				if not dr.encloses(lr) or lr.size.x + 0.5 < l.get_minimum_size().x or lr.size.y + 0.5 < l.get_minimum_size().y:
					clear = false
				for j in range(i + 1, labels.size()):
					if lr.intersects((labels[j] as Control).get_global_rect()):
						clear = false
			check(clear, "controls text size %d%%, profile %s: no overlap or clipping: %s" % [sc, enabled, str(dr)])
		scene.start_citizen(false, true, "1", false)
		scene.set_text_scale(100 if sc != 100 else 125)
		scene.set_text_scale(sc)
		scene.toggle_settings()
		var after: Array = scene.tag_nodes.map(func(t): return [t.visible, t.get_global_rect()])
		check(after == before and scene.settings_button.has_focus(), "controls text size %d%%: closing restores name tags and returns focus" % sc)
		_drop(scene)
	ProjectSettings.set_setting("harimu/accessibility/text_scale", saved_scale)

func _http_test_read(kind: String, host: Node, source: WS, overview: RefCounted, city: RefCounted) -> void:
	match kind:
		"overview": overview.load_live(host, source, "")
		"intel": overview.load_intel(host, source, "")
		"army": overview.load_army(host, source, "")
		"land": overview.load_land(host, source, "")
		"city summary": city.show(host, source, "kindle", "forgehaven", "")


func test_http_errors() -> void:
	var HE: GDScript = load("res://scripts/http_errors.gd")
	var time := [100.0]
	var wall := [1445412470.0] # Wed, 21 Oct 2015 07:27:50 GMT
	var source: WS = WS.from_fixture()
	var h: RefCounted = source.http_errors
	h.clock = func(): return time[0]
	h.wall_clock = func(): return time[0] - 100.0 + wall[0]
	var none := PackedStringArray()
	var envelope := '{"error":"Wait.","code":"world.rate_limited","reason":"rate_limited","retryAfter":7,"requestId":"req-1"}'
	var p: Dictionary = h.parse(429, PackedStringArray(["Retry-After: 20"]), envelope)
	check(p == {"status": 429, "error": "Wait.", "code": "world.rate_limited", "reason": "rate_limited", "requestId": "req-1", "retryAfter": 7.0}, "HTTP errors: full §8.1 envelope; body retryAfter takes precedence")
	p = h.parse(503, PackedStringArray(["retry-after: 12", "x-request-id: header-id"]), '{"error":"Unavailable","reason":"unavailable"}'.to_utf8_buffer())
	check(p.error == "Unavailable" and p.reason == "unavailable" and p.code == "" and p.retryAfter == 12.0 and p.requestId == "header-id", "HTTP errors: legacy body falls back to Retry-After and request id headers")
	p = h.parse(502, none, "<html>Bad gateway</html>")
	check(p.error == "<html>Bad gateway</html>" and p.retryAfter == null and HE.wait_seconds(p, 1) == 1.0, "HTTP errors: non-JSON body")
	check(h.parse(500, none, "").error == "HTTP 500" and h.parse(404, none, "[1,2]").error == "[1,2]" and h.parse(404, none, '{"enabled":false}').error == "HTTP 404" and h.parse(400, none, '{"message":"Old error"}').error == "Old error", "HTTP errors: empty, array and legacy non-envelope bodies")
	for bad in ['-1', '"5"', 'true', 'null']:
		p = h.parse(429, PackedStringArray(["Retry-After: 4"]), '{"error":"Wait","retryAfter":%s}' % bad)
		check(p.retryAfter == 4.0, "HTTP errors: invalid body retryAfter %s uses the header" % bad)
	check(h.parse(429, PackedStringArray(["Retry-After: 9"]), '{"retryAfter":0}').retryAfter == 0.0, "HTTP errors: zero retryAfter is valid")
	check(h.parse(503, PackedStringArray(["Retry-After: Wed, 21 Oct 2015 07:28:00 GMT"]), "").retryAfter == 10.0 and h.parse(503, PackedStringArray(["Retry-After: Tue, 20 Oct 2015 07:28:00 GMT"]), "").retryAfter == 0.0, "HTTP errors: HTTP-date Retry-After, past dates wait zero")
	check(h.parse(503, PackedStringArray(["Retry-After: soon"]), "").retryAfter == null and h.parse(503, PackedStringArray(["Retry-After: -3"]), "").retryAfter == null, "HTTP errors: invalid Retry-After is ignored")
	var waits: Array = []
	for attempt in range(1, 8):
		waits.append(HE.wait_seconds(h.parse(500, none, ""), attempt))
	check(waits == [1.0, 2.0, 4.0, 8.0, 16.0, 30.0, 30.0], "HTTP errors: 5xx backoff doubles from 1 s and caps at 30 s: %s" % str(waits))
	check(HE.wait_seconds(h.parse(503, none, '{"retryAfter":90}'), 1) == 90.0 and HE.wait_seconds(h.parse(429, none, ""), 2) == 2.0 and HE.wait_seconds(h.parse(404, none, '{"retryAfter":9}'), 1) == 0.0 and HE.wait_seconds(h.parse(401, none, ""), 1) == 0.0, "HTTP errors: server delay is honored; missing 429 delay backs off; other 4xx add no wait")

	var host := Node.new()
	root.add_child(host)
	var urls: Array = []
	var pending: Array = []
	var answer := {"reply": reply(HTTPRequest.RESULT_SUCCESS, 429, PackedStringArray(P1), envelope)}
	var factory := func(_h: Node) -> Node:
		var st: Node = StubHttp.new()
		st.log = urls
		pending.append(st)
		return st
	var flush := func() -> void:
		for st in pending:
			if is_instance_valid(st):
				st.reply = answer.reply
				st._answer()
		pending.clear()
	var overview: RefCounted = WO.from_fixture()
	overview.transport = factory
	var city: RefCounted = CS.from_fixture()
	city.transport = factory
	var feed: RefCounted = WF.new()
	feed._host = host
	feed.base_url = source.base_url
	feed.http_transport = factory
	feed.http_errors = h
	var land_features := {}
	for flag in WO.LAND_FLAGS.values():
		land_features[flag] = true
	source.version_features = land_features

	for c in ["overview", "intel", "army", "land", "city summary"]:
		h.entries.clear()
		var expected: int = {"overview": 1, "intel": 2, "army": 3, "land": 2, "city summary": 1}[c]
		var start := urls.size()
		_http_test_read(c, host, source, overview, city)
		flush.call()
		var sent := urls.size()
		_http_test_read(c, host, source, overview, city)
		flush.call()
		time[0] += 6.9
		_http_test_read(c, host, source, overview, city)
		flush.call()
		var held := urls.size() == sent
		time[0] += 0.1
		_http_test_read(c, host, source, overview, city)
		flush.call()
		check(sent - start == expected and held and urls.size() - sent == expected, "HTTP errors %s: refetch held before retryAfter ends and allowed at its end (sent %d, held %s, after %d)" % [c, sent - start, str(held), urls.size() - sent])

	h.entries.clear()
	answer.reply = reply(HTTPRequest.RESULT_SUCCESS, 500, PackedStringArray(P1), "Internal Server Error")
	feed.read_snapshot()
	flush.call()
	var before := urls.size()
	feed.read_snapshot()
	overview.load_live(host, source, "")
	flush.call()
	check(urls.size() == before and is_equal_approx(feed.fallback_left, 1.0), "HTTP errors: feed and overview share the snapshot wait")
	time[0] += 1.0
	feed.read_snapshot()
	flush.call()
	check(urls.size() == before + 1 and is_equal_approx(h.remaining(source.base_url + WO.PATH), 2.0), "HTTP errors: second feed failure doubles the wait")
	time[0] += 2.0
	answer.reply = reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), '{"asOf":1,"news":[],"nations":[]}')
	feed.read_snapshot()
	flush.call()
	check(not h.entries.has(source.base_url + WO.PATH), "HTTP errors: success resets the failure count")
	answer.reply = reply(HTTPRequest.RESULT_SUCCESS, 404, PackedStringArray(P1), '{"error":"Not found."}')
	overview.load_live(host, source, "")
	flush.call()
	before = urls.size()
	overview.load_live(host, source, "")
	flush.call()
	check(urls.size() == before + 1, "HTTP errors: 404 does not hold a refetch")

	for path in [WS.VERSION_PATH, WS.WORLD_PATH]:
		stub = StubHttp.new()
		var limited := reply(HTTPRequest.RESULT_SUCCESS, 503, PackedStringArray(["Harimu-Protocol: 1", "Retry-After: 15"]), "busy")
		stub.reply_map = {"/api/version": limited if path == WS.VERSION_PATH else reply(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(P1), VERSION_OK), "/api/world": limited}
		var live: WS = WS.from_fixture()
		live.transport = _stub
		ProjectSettings.set_setting("harimu/world/live", true)
		await live.load_live(host)
		ProjectSettings.set_setting("harimu/world/live", false)
		check(live.is_offline() and live.http_errors.blocked(live.base_url + path) and live.http_errors.entries[live.base_url + path].error.error == "busy", "HTTP errors: %s records the error and keeps the fixture" % path)
		realtime_stubs.append_array(stub.made)
		stub.free()
	# #1848: load_live() can return while the request is still emitting request_completed; free the host and its requests afterwards.
	host.queue_free()


func _chat_msg(i: int) -> Dictionary:
	return {"id": "m%02d" % i, "handle": "Citizen", "body": "Message %d" % i, "postedAt": 1000 + i, "mine": i == 1}


func _chat_body(ids: Array, city := "forgehaven", nation := "kindle") -> Dictionary:
	return {"nationId": nation, "cityId": city, "messages": ids.map(func(i): return _chat_msg(int(i))), "reportsEnabled": true}


func _chat_event(seq: int, i: int, deleted := false, city := "forgehaven") -> Dictionary:
	var data := {"nationId": "kindle", "cityId": city}
	if deleted:
		data["id"] = "m%02d" % i
	else:
		data["message"] = _chat_msg(i)
	return _env("chat.deleted" if deleted else "chat.message", seq, data, "city:" + city)


func _chat_ids(model: RefCounted) -> Array:
	return model.messages.map(func(m): return m.id)


func test_city_chat_model() -> void:
	var model: RefCounted = load("res://scripts/city_chat.gd").new()
	model.set_city("forgehaven")
	check(model.apply(_chat_event(2, 3)), "city chat: a live message before the first read is accepted")
	check(model.apply(_chat_event(3, 4, true)), "city chat: deletion before the message is recorded")
	check(model.load_body(_chat_body([2, 1, 2, 4])) and _chat_ids(model) == ["m01", "m02", "m03"], "city chat: HTTP read dedupes, orders, keeps buffered live messages and excludes deleted ids")
	check(model.reports_enabled and model.nation_id == "kindle", "city chat: HTTP read stores the nation and reportsEnabled")
	model.apply(_chat_event(4, 2))
	check(_chat_ids(model) == ["m01", "m02", "m03"], "city chat: duplicate live message is deduped by id")
	model.apply(_chat_event(5, 1, true))
	model.apply(_chat_event(6, 1))
	model.load_body(_chat_body([1, 2, 3, 4]))
	check(_chat_ids(model) == ["m02", "m03"], "city chat: older reads and events do not restore deleted messages")
	var other := false
	other = model.load_body(_chat_body([7], "stonehearth")) or model.apply(_chat_event(7, 7, false, "stonehearth"))
	other = other or model.apply(_chat_event(8, 2, true, "stonehearth")) or model.load_body(_chat_body([7], "forgehaven", "korund"))
	check(not other and _chat_ids(model) == ["m02", "m03"], "city chat: other cities and nations are ignored")
	check(not model.load_body({"error": "bad"}) and not model.apply(_env("chat.message", 9, {"nationId": "kindle", "cityId": "forgehaven", "message": {}}, "city:forgehaven")) and model.messages.size() == 2, "city chat: malformed data leaves messages unchanged")
	model.begin_read()
	model.apply(_chat_event(10, 5))
	model.load_body(_chat_body([3]))
	check(_chat_ids(model) == ["m03", "m05"], "city chat: a re-read drops absent messages but keeps live messages received during the read")
	var many: Array = range(1, 56)
	model.load_body(_chat_body(many))
	model.apply(_chat_event(11, 56))
	check(model.messages.size() == 50 and model.messages[0].id == "m07" and model.messages[49].id == "m56", "city chat: keeps the newest 50 messages")
	var tie := _chat_body([])
	var a := _chat_msg(60)
	var b := _chat_msg(61)
	b.postedAt = a.postedAt
	tie.messages = [b, a]
	model.load_body(tie)
	check(_chat_ids(model) == ["m60", "m61"], "city chat: equal timestamps are ordered by id, as on the server")
	model.set_city("forgehaven")
	check(model.messages.size() == 2, "city chat: following the same city keeps its messages")
	model.set_city("stonehearth")
	check(model.messages.is_empty() and model.deleted.is_empty() and model.city_id == "stonehearth" and not model.reports_enabled, "city chat: changing cities clears the previous city")
	check(not model.apply(_chat_event(12, 2)) and not model.load_body(_chat_body([2])), "city chat: late data from the previous city is ignored")
	model.load_body(_chat_body([1], "stonehearth"))
	model.set_city("stonehearth", "korund")
	check(model.messages.is_empty(), "city chat: changing nation clears the model")


func _push_chat(feed: RefCounted, s: RefCounted, envelope: Dictionary) -> void:
	s.push(envelope)
	feed.step(0.016)


func test_city_chat_feed() -> void:
	for features in [null, {}, {"realtimeCityChat": false}, {"realtimeCityChat": "true"}, {"realtimeCityChat": 1}]:
		var off: RefCounted = _presence_feed()
		var os: RefCounted = sockets[0]
		off.set_city_chat_features(features)
		var forwarded: Array = []
		off.chat_received.connect(func(e): forwarded.append(e))
		off.chat_reread_needed.connect(func(t): forwarded.append(t))
		var before: int = os.sent.size()
		_push_chat(off, os, _chat_event(3, 1))
		_push_chat(off, os, _chat_event(4, 1, true))
		_push_chat(off, os, _env("city.presence", 5, _roster([]), "city:forgehaven"))
		check(forwarded.is_empty() and off.city_chat.messages.is_empty() and os.sent.size() == before, "city chat off: features %s neither forward chat nor request a resync" % JSON.stringify(features))
		off.stop()

	var feed: RefCounted = _presence_feed()
	var s: RefCounted = sockets[0]
	feed.set_city_chat_features({"realtimeCityChat": true})
	var events: Array = []
	var rereads: Array = []
	feed.chat_received.connect(func(e): events.append(e.type))
	feed.chat_reread_needed.connect(func(t): rereads.append(t))
	_push_chat(feed, s, _env("city.presence", 1, _roster([]), "city:forgehaven"))
	_push_chat(feed, s, _chat_event(2, 1))
	_push_chat(feed, s, _env("city.presence", 3, _roster([]), "city:forgehaven"))
	_push_chat(feed, s, _chat_event(4, 1, true))
	check(events == ["chat.message", "chat.deleted"] and feed.city_seq == 4 and feed.city_chat.messages.is_empty() and rereads.is_empty(), "city chat on: chat and presence share city_seq and chat events are forwarded")
	_push_chat(feed, s, _chat_event(4, 1))
	_push_chat(feed, s, _chat_event(9, 2, false, "stonehearth"))
	check(events.size() == 2 and feed.city_seq == 4, "city chat on: duplicate sequences and other city topics are ignored")
	var before: int = s.sent.size()
	var reads: int = snapshot_calls()
	_push_chat(feed, s, _chat_event(6, 2))
	check(_sent(s).slice(before) == [{"v": 1.0, "type": "resync", "topic": "city:forgehaven"}] and rereads == ["city:forgehaven"] and feed.city_seq == 6 and _chat_ids(feed.city_chat) == ["m02"], "city chat gap: sends a city resync, signals an HTTP re-read and keeps the event")
	_push_chat(feed, s, _env("city.presence", 8, _roster([]), "city:forgehaven"))
	check(rereads.size() == 2 and feed.city_seq == 8 and snapshot_calls() == reads, "city chat gap on a presence frame also requests a re-read, without reading HTTP itself")
	before = s.sent.size()
	feed.follow_city("Stonehearth", "")
	check(_sent(s).slice(before) == [{"v": 1.0, "type": "unsubscribe", "topics": ["city:forgehaven"]}, {"v": 1.0, "type": "subscribe", "topics": ["city:stonehearth"]}], "city switch: unsubscribe from the old city before subscribing to the new one")
	check(feed.city_chat.messages.is_empty() and feed.city_chat.deleted.is_empty() and feed.city_seq == 0, "city switch: clears chat and resets the shared sequence")
	_push_chat(feed, s, _env("city.presence", 1, _roster([]), "city:stonehearth"))
	_push_chat(feed, s, _chat_event(2, 3, false, "stonehearth"))
	check(_chat_ids(feed.city_chat) == ["m03"] and rereads.size() == 2, "city switch: the new city starts at seq 1")
	feed.stop()
