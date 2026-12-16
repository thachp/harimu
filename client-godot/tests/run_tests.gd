## #1729. Headless tests, no addon:
##   godot --headless --path client-godot --script res://tests/run_tests.gd
## Compares the GDScript port with vectors generated from the TypeScript (tools/gen-vectors.mjs).
extends SceneTree

const WL := preload("res://scripts/walk_logic.gd")
const WS := preload("res://scripts/world_source.gd")
const PD := preload("res://scripts/place_data.gd")
const NW := preload("res://scripts/neighborhood_walk.gd")
const StubHttp := preload("res://tests/stub_http.gd")
const RAW := "res://fixtures/raw/preview-api-world-2026-12-16T1651Z.json"

var passed := 0
var failed := 0
var tol := 1e-6


func _init() -> void:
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
	print("run_tests: %d passed, %d failed" % [passed, failed])
	quit(1 if failed else 0)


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
	check(source.snapshot().get("type") == "world.snapshot" and int(source.snapshot().get("version")) == 1, "snapshot type and version")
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


func _stub(_host: Node) -> Node:
	return stub


## One live case: a fresh source on the fixture, a stub that answers as given, then the outcome.
func live_case(result: int, code: int, headers: PackedStringArray, body: String) -> WorldSource:
	stub = StubHttp.new()
	stub.answer(result, code, headers, body)
	var source := WS.from_fixture()
	source.transport = _stub
	source.load_live(root)
	await source.loaded
	return source


func expect_fallback(source: WorldSource, fixture_snapshot: Dictionary, label: String) -> void:
	check(source.is_offline() and source.origin == "fixture", label + ": falls back to the fixture (" + source.fallback_reason + ")")
	check(source.snapshot() == fixture_snapshot, label + ": fixture snapshot kept")
	check(source.status_text().begins_with("Visitor · offline snapshot"), label + ": offline snapshot indicator")
	check(stub.calls == 1 and source.requests == 1, label + ": exactly one request")


func test_live() -> void:
	var fixture_snapshot: Dictionary = WS.from_fixture().snapshot()
	var raw := FileAccess.get_file_as_string(RAW)
	var ok: WorldSource = await live_case(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["Content-Type: application/json", "Harimu-Protocol: 1"]), raw)
	check(ok.origin == "live" and not ok.is_offline(), "live OK: origin live")
	check(ok.snapshot() == fixture_snapshot, "live OK: /api/world maps to the fixture's world.snapshot")
	check(ok.events().size() == 3 and ok.events()[0].type == "world.headline", "live OK: worldEvents map to world.headline events")
	check(ok.status_text() == "Visitor · live", "live OK: no offline indicator")
	check(stub.url == "https://preview.harimu.com/api/world", "live OK: default base URL " + stub.url)
	check(stub.headers.has("Harimu-Protocol: 1"), "live OK: sends Harimu-Protocol: 1")
	check(stub.calls == 1 and is_equal_approx(stub.timeout, 8.0), "live OK: one request, 8 s timeout")
	ok.load_live(root)
	check(ok.requests == 1, "live OK: a second load_live sends nothing (no polling)")
	var no_header: WorldSource = await live_case(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["Content-Type: application/json"]), raw)
	check(no_header.origin == "live", "live OK without a response Harimu-Protocol header (server GRAY 133 off)")
	var timed_out: WorldSource = await live_case(HTTPRequest.RESULT_TIMEOUT, 0, PackedStringArray(), "")
	expect_fallback(timed_out, fixture_snapshot, "timeout")
	var wrong: WorldSource = await live_case(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(["Harimu-Protocol: 2"]), raw)
	expect_fallback(wrong, fixture_snapshot, "wrong version")
	var refused: WorldSource = await live_case(HTTPRequest.RESULT_SUCCESS, 426, PackedStringArray(["Harimu-Protocol: 1"]), '{"reason":"protocol_unsupported"}')
	expect_fallback(refused, fixture_snapshot, "426")
	var bad: WorldSource = await live_case(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(), "{not json")
	expect_fallback(bad, fixture_snapshot, "bad JSON")
	var shape: WorldSource = await live_case(HTTPRequest.RESULT_SUCCESS, 200, PackedStringArray(), '{"nations": "none"}')
	expect_fallback(shape, fixture_snapshot, "wrong shape")
	var not_found: WorldSource = await live_case(HTTPRequest.RESULT_SUCCESS, 503, PackedStringArray(), raw)
	expect_fallback(not_found, fixture_snapshot, "non-200")
	var cant: WorldSource = await live_case(HTTPRequest.RESULT_CANT_CONNECT, 0, PackedStringArray(), "")
	expect_fallback(cant, fixture_snapshot, "cannot connect")
