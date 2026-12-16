## #1729. Headless tests, no addon:
##   godot --headless --path client-godot --script res://tests/run_tests.gd
## Compares the GDScript port with vectors generated from the TypeScript (tools/gen-vectors.mjs).
extends SceneTree

const WL := preload("res://scripts/walk_logic.gd")
const WS := preload("res://scripts/world_source.gd")
const PD := preload("res://scripts/place_data.gd")
const NW := preload("res://scripts/neighborhood_walk.gd")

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
