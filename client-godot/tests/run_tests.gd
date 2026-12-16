## #1729. Headless tests, no addon:
##   godot --headless --path client-godot --import   (first, on a fresh checkout)
##   godot --headless --path client-godot -s tests/run_tests.gd
## Compares the GDScript port with vectors generated from the TypeScript (tools/gen-vectors.mjs).
extends SceneTree

const WL := preload("res://scripts/walk_logic.gd")
const WS := preload("res://scripts/world_source.gd")
const PD := preload("res://scripts/place_data.gd")
const NW := preload("res://scripts/neighborhood_walk.gd")
const RS := preload("res://scripts/residents.gd")

# Checked again at runtime so a script that failed to compile is reported and
# fails the run. Refs #1729, QA3 review of #1747.
const SCRIPT_PATHS := {
	"WL": "res://scripts/walk_logic.gd",
	"WS": "res://scripts/world_source.gd",
	"PD": "res://scripts/place_data.gd",
	"NW": "res://scripts/neighborhood_walk.gd",
	"RS": "res://scripts/residents.gd",
}
const GLOBAL_CLASSES := ["WalkLogic", "WorldSource", "PlaceData", "Residents"]
# Every check this suite runs. A runtime error inside a test skips the rest of
# that test without counting a failure, so the total must match exactly.
const EXPECTED_CHECKS := 265


var passed := 0
var failed := 0
var tol := 1e-6


# The scene tests need the root window in the tree, which happens after _init, so they run on the first frame.
var started := false


func _init() -> void:
	pass


func _process(_delta: float) -> bool:
	if started:
		return false
	started = true
	_run()
	return false


func _run() -> void:
	if not scripts_load():
		printerr("run_tests: a script failed to load or a class is missing; run --headless --import first on a fresh checkout")
		quit(2)
		return
	var v: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://tests/vectors.json"))
	tol = v.tolerance
	test_house_plots(v.nations)
	test_landmark_pieces(v.nations)
	test_steps(v.nations, v.steps)
	test_walks(v.nations, v.walks)
	test_world_source()
	test_hint()
	test_hud()
	test_resident_spots(v["residentSpots"])
	test_residents_fixture()
	test_resident_scene()
	var ran := passed + failed
	print("run_tests: %d passed, %d failed" % [passed, failed])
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
	var preloaded := {"WL": WL, "WS": WS, "PD": PD, "NW": NW, "RS": RS}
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


func test_resident_spots(by_count: Dictionary) -> void:
	for key in by_count:
		var want: Array = by_count[key]
		var got := WL.resident_spots(int(key))
		check(got.size() == want.size(), "residentSpots %s count" % key)
		for i in mini(got.size(), want.size()):
			check(near(got[i].x, want[i].x) and near(got[i].z, want[i].z), "residentSpots %s #%d" % [key, i])


func test_residents_fixture() -> void:
	var rs := RS.from_fixture()
	check(rs.nations().size() == 10, "residents fixture covers 10 nations")
	var world := WS.from_fixture()
	check(int(rs.source.get("nowSeconds", 0)) == int(world.snapshot().get("at", -1)), "residents fixture uses the world fixture clock")
	var counts := {"aurelle": 3, "kindle": 3, "korund": 3, "meridian": 0, "confluence": 0, "ilmar": 0, "hoarvale": 0, "varkand": 0, "veldwood": 0, "fulmara": 0}
	for id in counts:
		check(rs.residents_for(id).size() == counts[id], "%s capital has %d AI residents" % [id, counts[id]])
	var names := func(id: String) -> Array: return rs.residents_for(id).map(func(r): return r.name)
	check(names.call("aurelle") == ["Aelis of Windrest", "Sieran Vale", "Corwen Highmere"], "aurelle AI residents are the Highspire Notable sample")
	check(names.call("kindle") == ["Kaya Tarrek", "Mara Vale", "Odo Brasswell"], "kindle AI residents are the Forgehaven Notable sample")
	check(names.call("korund") == ["Vardo Krel", "Strova Gren", "Gruna Toss"], "korund AI residents are the Stonehearth Notable sample")
	check(rs.city_id("aurelle") == "highspire" and rs.city_id("kindle") == "forgehaven", "residents are for the capital city id")
	var all_ai := true
	var none_you := true
	for id in counts:
		for r in rs.residents_for(id):
			all_ai = all_ai and r.get("kind") == "ai"
			none_you = none_you and r.get("you") == false
	check(all_ai, "visitor residents are all AI")
	check(none_you, "no visitor resident is 'you'")
	check(rs.residents_for("atlantis").is_empty(), "unknown nation has no residents")


func _scene(id: String) -> Node3D:
	var scene: Node3D = load("res://scenes/neighborhood_walk.tscn").instantiate()
	scene.nation_id = id
	root.add_child(scene)
	return scene


func test_resident_scene() -> void:
	var rs := RS.from_fixture()
	for id in ["aurelle", "kindle", "korund", "meridian"]:
		var scene := _scene(id)
		var people := rs.residents_for(id)
		var spots := WL.resident_spots(people.size())
		check(scene.resident_nodes.size() == people.size(), "%s scene draws one capsule per resident (%d)" % [id, people.size()])
		var mark := Color(PD.crest(id).get("mark", "#d0ad54"))
		var placed := true
		var colored := true
		var named := true
		for i in scene.resident_nodes.size():
			var node: MeshInstance3D = scene.resident_nodes[i]
			placed = placed and near(node.position.x, spots[i].x) and near(node.position.y, 0.7) and near(node.position.z, spots[i].z)
			colored = colored and node.material_override.albedo_color.is_equal_approx(mark)
			named = named and node.get_meta("resident").name == people[i].name
		check(placed, "%s residents stand on the residentSpots ring at y 0.7" % id)
		check(colored, "%s AI residents use the crest mark colour" % id)
		check(named, "%s resident capsules carry their resident row" % id)
		check(scene.plots.size() == 4, "%s keeps 4 houses" % id)
		check(scene.avatar != null and near(scene.avatar.position.z, -2.0), "%s walker avatar still at spawn" % id)
		root.remove_child(scene)
		scene.free()
