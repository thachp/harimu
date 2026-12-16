## #1729. Visitor Neighborhood walk: the web walk (app/neighborhood-walk.tsx) rebuilt from primitives.
## Visitor mode: no sign-in, no /api/city. World data comes from WorldSource and the copied tables.
## Residents (ARC ruling on #1762): shown only from a server resident list, the signed-in GET /api/city `coResidents`.
## The client cannot sign in yet, so the running walk shows no residents, the same as the signed-out web walk.
## `--test-residents` injects the AI sample fixture for screenshots and checks only. Residents carry the web's
## name tags (#1714). No E-to-talk yet.
## User args (after `--`): --nation=aurelle --graphics=high|low --text-scale=100|125|150
##   --shot=/abs/path.png [--shot-frames=12]   save one frame and quit
##   --bench=/abs/path.json [--bench-seconds=20] frame times at spawn, then walking, then quit
extends Node3D

const HINT_FG := Color("#f6ead3")
const HINT_BG := Color("#0b1c24")
const TEXT_SCALES := [100, 125, 150]
const BASE_FONT := 13

## Empty until _ready. A nation_id set before the node enters the tree (tests) is kept unless --nation
## is given; otherwise the default is the [harimu] project setting harimu/walk/nation.
var nation_id := ""
var low := false
var text_scale := 100
var source: WorldSource
var residents: Array = []
## A server resident list (GET /api/city `coResidents`) set before the node enters the tree. null: none returned.
var server_residents: Variant = null
var resident_nodes: Array = []
var resident_rims: Array = []
var tag_layer: Control
var tag_nodes: Array = []
## Accessibility departure from the web: a dark rim around each resident capsule (see README).
const RIM_COLOR := Color("#0b1c24")
const RIM_GROW := 1.2
## Two-tone rim: a light outer band (#f6ead3, the tag outline) around the dark inner band, so residents on dark ground
## (Kindle, Korund) also reach 3:1 against the ground through one band.
const RIM_OUTER_COLOR := Color("#f6ead3")
const RIM_OUTER_GROW := 1.4
var resident_outer_rims: Array = []
const TAG_MAX_WIDTH := 240.0
const TAG_LIMIT := 15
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
	if opts.has("nation"):
		nation_id = str(opts["nation"])
	elif nation_id == "":
		nation_id = str(ProjectSettings.get_setting("harimu/walk/nation", "aurelle"))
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


## QA3 nit: the test-only --test-residents injection works only in debug builds, and --test-residents=false turns it off.
static func test_residents_enabled(opts: Dictionary, debug := OS.is_debug_build()) -> bool:
	if not debug or not opts.has("test-residents"):
		return false
	return str(opts["test-residents"]).strip_edges().to_lower() not in ["false", "0", "off", "no"]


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
	# Debug builds only, and --test-residents=false turns it off.
	if server_residents == null and test_residents_enabled(opts):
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
		# Rim: the same capsule a little larger, dark, drawn behind the resident (cull front faces).
		var rim := MeshInstance3D.new()
		rim.mesh = body
		var rm := _mat(RIM_COLOR)
		rm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		rm.cull_mode = BaseMaterial3D.CULL_FRONT
		rim.material_override = rm
		rim.position = node.position
		rim.scale = Vector3.ONE * RIM_GROW
		rim.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(rim)
		resident_rims.append(rim)
		var outer := MeshInstance3D.new()
		outer.mesh = body
		var om := _mat(RIM_OUTER_COLOR)
		om.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		om.cull_mode = BaseMaterial3D.CULL_FRONT
		outer.material_override = om
		outer.position = node.position
		outer.scale = Vector3.ONE * RIM_OUTER_GROW
		outer.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(outer)
		resident_outer_rims.append(outer)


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
	_build_tags(layer, font_size)


## #1714 name tags: one pill per resident (at most 15), web style: #f6ead3 on #0b1c24, 2px 8px padding, pill corners,
## 13px times the text scale, max width 240px times the text scale. The pill's bottom centre sits on the capsule top.
func _build_tags(layer: CanvasLayer, font_size: int) -> void:
	tag_layer = Control.new()
	tag_layer.name = "Tags"
	tag_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tag_layer.set_anchors_preset(Control.PRESET_FULL_RECT)
	layer.add_child(tag_layer)
	var style := StyleBoxFlat.new()
	style.bg_color = HINT_BG
	style.content_margin_left = 8
	style.content_margin_right = 8
	style.content_margin_top = 2
	style.content_margin_bottom = 2
	style.set_corner_radius_all(999)
	# Light outline so the dark pill also reads on dark ground (Kindle, Korund). See README.
	style.border_color = HINT_FG
	style.set_border_width_all(2)
	for i in mini(residents.size(), TAG_LIMIT):
		var pill := PanelContainer.new()
		pill.name = "Tag%d" % i
		pill.mouse_filter = Control.MOUSE_FILTER_IGNORE
		pill.add_theme_stylebox_override("panel", style)
		pill.visible = false
		var label := Label.new()
		label.text = WalkLogic.walk_tag_text(residents[i])
		label.mouse_filter = Control.MOUSE_FILTER_IGNORE
		label.add_theme_color_override("font_color", HINT_FG)
		label.add_theme_font_size_override("font_size", font_size)
		label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		# No autowrap: an unlaid-out wrapping Label reports a very tall minimum, and a PanelContainer grows to fit it
		# and never shrinks. Long names are wrapped by hand in _tag_size instead.
		label.autowrap_mode = TextServer.AUTOWRAP_OFF
		label.custom_minimum_size.x = 0
		pill.add_child(label)
		tag_layer.add_child(pill)
		tag_nodes.append(pill)


## Camera as walkTagPositions takes it: position, look-at point and fov.
func _tag_camera() -> Dictionary:
	return {"x": camera.position.x, "y": camera.position.y, "z": camera.position.z, "lx": x, "ly": 1.2, "lz": z, "fov": camera.fov}


## Greedy word wrap at max_text px, like the web pill's max-width.
func _wrap_tag(text: String, font: Font, fs: int, max_text: float) -> String:
	if font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x <= max_text:
		return text
	var lines: Array[String] = []
	var current := ""
	for word in text.split(" "):
		var trial := word if current == "" else current + " " + word
		if current != "" and font.get_string_size(trial, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x > max_text:
			lines.append(current)
			current = word
		else:
			current = trial
	lines.append(current)
	return "\n".join(lines)


func _update_tags() -> void:
	if tag_nodes.is_empty():
		return
	var view := get_viewport().get_visible_rect().size
	var spots := WalkLogic.resident_spots(residents.size())
	var placed := WalkLogic.walk_tag_positions(_tag_camera(), spots, tag_nodes.size(), view.x, view.y)
	var rects: Array = []
	var scale := text_scale / 100.0
	for i in tag_nodes.size():
		var pill: PanelContainer = tag_nodes[i]
		var label: Label = pill.get_child(0)
		# max-width 240px * scale, padding 8px each side: wrap longer names instead of growing past it.
		var max_text := TAG_MAX_WIDTH * scale - 16.0
		label.custom_minimum_size.x = minf(label.get_theme_font("font").get_string_size(label.text, HORIZONTAL_ALIGNMENT_LEFT, -1, label.get_theme_font_size("font_size")).x, max_text)
		# Size from font metrics (see _build_tags on why not the Label minimum). 8 px padding and a 2 px border a side.
		var font := label.get_theme_font("font")
		var fs := label.get_theme_font_size("font_size")
		var shown := _wrap_tag(label.text, font, fs, max_text)
		if label.text != shown:
			label.text = shown
		var widest := 0.0
		for line in shown.split("\n"):
			widest = maxf(widest, font.get_string_size(line, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x)
		var lines := shown.count("\n") + 1
		var line_h := font.get_height(fs) + label.get_theme_constant("line_spacing")
		var size := Vector2(ceilf(widest) + 20.0, lines * line_h - label.get_theme_constant("line_spacing") + 8.0)
		pill.size = size
		var rect := Rect2(placed[i].x - size.x / 2.0, placed[i].y - size.y, size.x, size.y)
		rects.append(rect if placed[i].show else null)
	_lift_off_walker(placed, rects)
	_layout_tags(placed, rects)


## Spawn overlap: the first resident spot (0, -3.2) is 1.2 in front of the spawn (0, -2), so at spawn its tag sits on the
## walker's own capsule on screen. A shown tag whose pill overlaps the walker's projected capsule moves straight up until
## its bottom is TAG_GAP px above the walker's top. Deliberate departure from the web, which lets them overlap.
const TAG_GAP := 6.0


func _walker_rect() -> Rect2:
	var top := -INF
	var bottom := INF
	var left := INF
	var right := -INF
	# The walker capsule: centre y 0.84, half height 0.445 * 1.2, radius 0.22 * 1.2.
	for dy in [0.445 * 1.2, -0.445 * 1.2]:
		var p := camera.unproject_position(Vector3(x, 0.84 + dy, z))
		top = maxf(top, p.y)
		bottom = minf(bottom, p.y)
	for side in [-1.0, 1.0]:
		var px := camera.unproject_position(Vector3(x + side * 0.264, 0.84, z))
		var pz := camera.unproject_position(Vector3(x, 0.84, z + side * 0.264))
		left = minf(left, minf(px.x, pz.x))
		right = maxf(right, maxf(px.x, pz.x))
	return Rect2(left, bottom, right - left, top - bottom)


func _lift_off_walker(placed: Array, rects: Array) -> void:
	var walker := _walker_rect()
	for i in rects.size():
		if rects[i] == null:
			continue
		var rect: Rect2 = rects[i]
		if rect.intersects(walker):
			rect.position.y = walker.position.y - TAG_GAP - rect.size.y
			rects[i] = rect


func _layout_tags(placed: Array, rects: Array) -> void:
	var hidden := WalkLogic.walk_tag_hidden(placed, rects)
	for i in tag_nodes.size():
		var pill: PanelContainer = tag_nodes[i]
		if rects[i] == null or hidden.has(i):
			pill.visible = false
			continue
		var rect: Rect2 = rects[i]
		pill.position = rect.position
		pill.size = rect.size
		pill.visible = true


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
	_update_tags()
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
