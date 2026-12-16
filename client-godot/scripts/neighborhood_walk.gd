## #1729. Visitor Neighborhood walk: the web walk (app/neighborhood-walk.tsx) rebuilt from primitives.
## Visitor mode: no sign-in, no /api/city. World data comes from WorldSource and the copied tables.
## Residents (ARC ruling on #1762): shown only from a server resident list, the signed-in GET /api/city `coResidents`.
## The client cannot sign in yet, so the running walk shows no residents, the same as the signed-out web walk.
## `--test-residents` injects the AI sample fixture for screenshots and checks only. No name tags or E-to-talk yet.
## User args (after `--`): --nation=aurelle --graphics=high|low --text-scale=100|125|150
##   --shot=/abs/path.png [--shot-frames=12]   save one frame and quit
##   --bench=/abs/path.json [--bench-seconds=20] frame times at spawn, then walking, then quit
extends Node3D

const HINT_FG := Color("#f6ead3")
const HINT_BG := Color("#0b1c24")
const TEXT_SCALES := [100, 125, 150]
const BASE_FONT := 13

var nation_id := "aurelle"
var low := false
var text_scale := 100
var source: WorldSource
var residents: Array = []
## A server resident list (GET /api/city `coResidents`) set before the node enters the tree. null: none returned.
var server_residents: Variant = null
var resident_nodes: Array = []
var plots: Array = []
var reach := 1.35
var blockers: Array = []
var pose := WalkLogic.SPAWN
var x := 0.0
var z := -2.0
var yaw := 0.0
var dragging := false
var camera: Camera3D
var avatar: MeshInstance3D
var opts := {}
var frames := 0
var bench := {"spawn": [], "walk": []}
var last_usec := 0
var bench_start := 0
var place_label: Label


func _ready() -> void:
	opts = _args()
	# A nation_id set before the node enters the tree (tests) is kept unless --nation is given.
	nation_id = opts.get("nation", nation_id if nation_id != "aurelle" else ProjectSettings.get_setting("harimu/walk/nation", "aurelle"))
	low = opts.get("graphics", ProjectSettings.get_setting("harimu/graphics/quality", "high")) == "low"
	text_scale = int(opts.get("text-scale", ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)))
	if not TEXT_SCALES.has(text_scale):
		text_scale = 100
	source = WorldSource.from_fixture()
	_build_world()
	_build_hud()
	# One live read on load, no polling. --offline, and the shot and bench modes, stay on the fixture.
	var live: bool = bool(WorldSource.setting("live", false)) and not opts.has("offline") and not opts.has("shot") and not opts.has("bench")
	if live:
		source.loaded.connect(_refresh_place)
		source.load_live(self)
	if opts.has("bench"):
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
		Engine.max_fps = 0
	last_usec = Time.get_ticks_usec()


func _args() -> Dictionary:
	var out := {}
	for arg in OS.get_cmdline_user_args():
		var parts := arg.trim_prefix("--").split("=", true, 1)
		out[parts[0]] = parts[1] if parts.size() > 1 else "true"
	return out


func _mat(color: Variant) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(color)
	m.roughness = 1.0
	return m


func _add(mesh: Mesh, at: Vector3, color: Variant) -> MeshInstance3D:
	var node := MeshInstance3D.new()
	node.mesh = mesh
	node.material_override = _mat(color)
	node.position = at
	add_child(node)
	return node


func _box(sx: float, sy: float, sz: float) -> BoxMesh:
	var b := BoxMesh.new()
	b.size = Vector3(sx, sy, sz)
	return b


func _build_world() -> void:
	var profile := PlaceData.profile(nation_id)
	var kit := PlaceData.kit(nation_id)
	var palette: Dictionary = profile.palette
	var scene: Dictionary = profile.scene
	var env := Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(scene.sky)
	# three.js HemisphereLight(0xfff3d6, stone, 1.1) has no Godot twin: a flat ambient leaning to the sky.
	# three's Lambert divides light by PI and Godot's does not, so both web intensities are divided by PI.
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("#fff3d6").lerp(Color(palette.stone), 0.25)
	env.ambient_light_energy = 1.1 / PI
	var world_env := WorldEnvironment.new()
	world_env.environment = env
	add_child(world_env)
	var sun := DirectionalLight3D.new()
	sun.light_color = Color("#ffe2ac")
	sun.light_energy = (0.8 if low else 1.2) / PI
	add_child(sun)
	sun.look_at_from_position(Vector3(8, 12, 6), Vector3.ZERO)
	get_viewport().msaa_3d = Viewport.MSAA_DISABLED if low else Viewport.MSAA_4X
	var ground := PlaneMesh.new()
	ground.size = Vector2(40, 40)
	_add(ground, Vector3.ZERO, palette.stone)
	# The web uses houseSlots(Math.max(people.length, 4)); with at most 3 residents this stays 4.
	# Test-only injection for screenshots: --test-residents shows the AI sample as if the server had returned it.
	if server_residents == null and opts.has("test-residents"):
		server_residents = Residents.sample_for(nation_id)
	residents = Residents.clean(server_residents) if typeof(server_residents) == TYPE_ARRAY else []
	plots = WalkLogic.house_slots(maxi(residents.size(), 4)).map(func(h): return WalkLogic.house_plot(h, kit))
	reach = WalkLogic.plot_reach(plots[0])
	blockers = PlaceData.blockers()
	for plot in plots:
		_add(_box(plot.wall[0], plot.wall[1], plot.wall[2]), Vector3(plot.x, plot.wallY, plot.z), palette.wall)
		if plot.sphere != null:
			var dome := SphereMesh.new()
			dome.radius = 0.5
			dome.height = 1.0
			dome.radial_segments = 5 if low else 8
			dome.rings = 4 if low else 6
			var d := _add(dome, Vector3(plot.x, plot.roofY, plot.z), palette.roof)
			d.scale = Vector3(plot.sphere[0], plot.sphere[1], plot.sphere[2])
		else:
			_add(_box(plot.roof[0], plot.roof[1], plot.roof[2]), Vector3(plot.x, plot.roofY, plot.z), palette.roof)
	# Crest banner pole at (0.95, 0); low graphics drops only the cloth.
	_add(_box(0.07, 1.7, 0.07), Vector3(0.95, 0.85, 0), kit.banner)
	if not low:
		_add(_box(0.46, 0.3, 0.05), Vector3(1.18, 1.48, 0), kit.banner)
	for part in WalkLogic.landmark_pieces(kit.landmark, palette.stone, palette.trim):
		var mesh: Mesh
		if part.shape == "cylinder":
			var c := CylinderMesh.new()
			c.top_radius = part.sx
			c.bottom_radius = part.sz
			c.height = part.sy
			c.radial_segments = 6 if low else 8
			c.rings = 0
			mesh = c
		else:
			mesh = _box(part.sx, part.sy, part.sz)
		_add(mesh, Vector3(part.x, part.y, part.z), part.color)
	var body := CapsuleMesh.new()
	body.radius = 0.22
	body.height = 0.89
	body.radial_segments = 8
	body.rings = 4
	avatar = _add(body, Vector3(x, 0.84, z), palette.wall)
	avatar.scale = Vector3.ONE * 1.2
	_build_residents(body, palette)
	camera = Camera3D.new()
	camera.fov = 55
	camera.near = 0.1
	camera.far = 80
	add_child(camera)
	camera.make_current()
	_place_camera()


## app/neighborhood-walk.tsx: one capsule per resident at y 0.7 on the residentSpots ring. AI residents take the nation's
## crest mark colour, humans the palette trim. Residents stand still and are not blockers, as on the web.
func _build_residents(body: CapsuleMesh, palette: Dictionary) -> void:
	var spots := WalkLogic.resident_spots(residents.size())
	var mark: String = PlaceData.crest(nation_id).get("mark", "#d0ad54")
	for i in residents.size():
		var person: Dictionary = residents[i]
		var node := _add(body, Vector3(spots[i].x, 0.7, spots[i].z), mark if person.get("kind") == "ai" else palette.trim)
		node.name = "Resident%d" % i
		node.set_meta("resident", person)
		resident_nodes.append(node)


func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var font_size := roundi(BASE_FONT * text_scale / 100.0)
	var hint := Label.new()
	hint.name = "Hint"
	hint.text = WalkLogic.HINT
	hint.add_theme_color_override("font_color", HINT_FG)
	hint.add_theme_font_size_override("font_size", font_size)
	var box := PanelContainer.new()
	var style := StyleBoxFlat.new()
	style.bg_color = HINT_BG
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 6
	style.content_margin_bottom = 6
	box.add_theme_stylebox_override("panel", style)
	box.add_child(hint)
	box.anchor_left = 0.5
	box.anchor_right = 0.5
	box.anchor_top = 1.0
	box.anchor_bottom = 1.0
	box.grow_horizontal = Control.GROW_DIRECTION_BOTH
	box.grow_vertical = Control.GROW_DIRECTION_BEGIN
	box.offset_bottom = -12
	layer.add_child(box)
	var nation := source.nation(nation_id)
	var panel := PanelContainer.new()
	panel.add_theme_stylebox_override("panel", style)
	panel.position = Vector2(12, 12)
	var info := Label.new()
	info.name = "Place"
	place_label = info
	info.add_theme_color_override("font_color", HINT_FG)
	info.add_theme_font_size_override("font_size", font_size)
	var capital: String = nation.get("capital", PlaceData.profile(nation_id).capital)
	info.text = _place_text()
	panel.add_child(info)
	layer.add_child(panel)


func _place_text() -> String:
	var nation := source.nation(nation_id)
	var capital: String = nation.get("capital", PlaceData.profile(nation_id).capital)
	return "%s\nResidential · %s\n%s" % [nation.get("name", nation_id), capital, source.status_text()]


func _refresh_place() -> void:
	if place_label:
		place_label.text = _place_text()


func _place_camera() -> void:
	camera.position = Vector3(x - sin(yaw) * 6.0, 3.2, z - cos(yaw) * 6.0)
	camera.look_at(Vector3(x, 1.2, z))


func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("walk_back_out"):
		get_tree().quit()
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		dragging = event.pressed
	elif event is InputEventMouseMotion and dragging:
		yaw -= event.relative.x * 0.006


func _process(_delta: float) -> void:
	frames += 1
	var forward := Input.get_action_strength("walk_forward") - Input.get_action_strength("walk_back")
	var strafe := Input.get_action_strength("walk_right") - Input.get_action_strength("walk_left")
	if opts.has("bench"):
		forward = _bench_step()
	var next := WalkLogic.step_walk(x, z, yaw, signf(forward), signf(strafe), plots, reach, blockers)
	x = next.x
	z = next.z
	avatar.position = Vector3(x, 0.84, z)
	avatar.rotation.y = yaw
	_place_camera()
	if opts.has("shot") and frames == int(opts.get("shot-frames", "12")):
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png(opts.shot)
		get_tree().quit()


## First half at spawn, second half walking forward with a slow turn. Returns forward input.
func _bench_step() -> float:
	var now := Time.get_ticks_usec()
	var gap := now - last_usec
	last_usec = now
	if frames <= 30:
		bench_start = now
		return 0.0
	var seconds := float(opts.get("bench-seconds", "20"))
	var elapsed := (now - bench_start) / 1e6
	var walking := elapsed > seconds / 2.0
	bench["walk" if walking else "spawn"].append(gap / 1000.0)
	if walking:
		yaw += 0.01
	if elapsed > seconds:
		_save_bench()
	return 1.0 if walking else 0.0


func _save_bench() -> void:
	var out := {"renderer": RenderingServer.get_video_adapter_name(), "api": RenderingServer.get_video_adapter_api_version(), "size": get_viewport().get_visible_rect().size, "nation": nation_id, "graphics": "low" if low else "high"}
	for key in bench:
		var list: Array = bench[key].duplicate()
		list.sort()
		var mean: float = list.reduce(func(a, b): return a + b, 0.0) / maxf(list.size(), 1)
		out[key] = {"frames": list.size(), "mean_ms": mean, "p50_ms": list[list.size() / 2], "p95_ms": list[int(list.size() * 0.95)], "fps": 1000.0 / mean}
	var file := FileAccess.open(opts.bench, FileAccess.WRITE)
	file.store_string(JSON.stringify(out, "  "))
	file.close()
	get_tree().quit()
