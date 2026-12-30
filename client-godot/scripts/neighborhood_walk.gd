## #1729. Visitor Neighborhood walk: the web walk (app/neighborhood-walk.tsx) rebuilt from primitives.
## Visitor mode: no sign-in, no /api/city. World data comes from WorldSource and the copied tables.
## Residents (ARC ruling on #1762): shown only from a server resident list, the signed-in GET /api/city `coResidents`.
## The client cannot sign in yet, so the running walk shows no residents, the same as the signed-out web walk.
## `--test-residents` injects the AI sample fixture for screenshots and checks only. Residents carry the web's
## name tags (#1714) and E-to-talk.
## Realtime world feed (WorldFeed, off by default) and a headline ticker under the place panel. `--test-headlines` (debug builds
## only) queues the fixture's captured headlines for screenshots and checks.
## User args (after `--`): --nation=aurelle --graphics=high|low --text-scale=100|125|150
##   --shot=/abs/path.png [--shot-frames=12]   save one frame and quit
##   --bench=/abs/path.json [--bench-seconds=20] frame times at spawn, then walking, then quit
extends Node3D

const HINT_FG := Color("#f6ead3")
const HINT_BG := Color("#0b1c24")
const TEXT_SCALES := [100, 125, 150]
const BASE_FONT := 13

## Shared by the input handlers and the read-only Controls list in Settings.
const CONTROLS := {
	"walk": {"actions": ["walk_forward", "walk_left", "walk_back", "walk_right"], "text": "Walk"},
	"talk": {"keys": [KEY_E], "text": "Talk to nearby resident"},
	"world": {"keys": [KEY_M], "text": "World Overview"},
	"settings": {"keys": [KEY_O], "text": "Open / close Settings"},
	"citizen": {"keys": [KEY_P], "text": "Citizen profile"},
	"tabs": {"keys": [KEY_LEFT, KEY_RIGHT], "text": "Switch World tabs"},
	"back": {"actions": ["walk_back_out"], "text": "Close panel or leave"},
}

## Empty until _ready. A nation_id set before the node enters the tree (tests) is kept unless --nation
## is given; otherwise the default is the [harimu] project setting harimu/walk/nation.
var nation_id := ""
var low := false
var text_scale := 100
## Local Settings preference: only the text scale is stored. An empty settings_path neither reads nor writes.
const SETTINGS_PATH := "user://settings.cfg"
## The test runner sets this to "" so that no test reads or writes the real settings file.
static var default_settings_path := SETTINGS_PATH
## A test may set this before the scene enters the tree to use an isolated file.
var settings_path_override := ""
var settings_path := ""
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
var place_panel: PanelContainer
## #1729 realtime world feed and headline ticker (UX). Plate #0b1c24 with the 2 px #f6ead3 tag outline, text #f6ead3 (14.62:1),
## meta line #d0ad54 (8.12:1). Top left under the place panel: clear of the bottom hint and the top-right talk card.
const TICKER_META := Color("#d0ad54")
const TICKER_WIDTH := 340.0
const TICKER_FADE := 0.2
var feed: WorldFeed
var ticker := HeadlineTicker.new()
var ticker_box: PanelContainer
var ticker_meta: Label
var ticker_title: Label
var ticker_detail: Label
var hud_font_size := BASE_FONT
## #1729 city presence panel (ARC ruling 7790574720): dormant, since the gate needs a signed-in session the client never has today.
const PRESENCE_ROWS := 6
var presence_box: PanelContainer
var presence_title: Label
var presence_names: Label
var CS: GDScript = load("res://scripts/city_summary.gd")
var summary: RefCounted
var summary_box: PanelContainer
var summary_label: Label
var switch_prev: Button
var switch_next: Button
var summary_live := false
## #1729 World Overview overlay (M or the "World (M)" button).
var WO: GDScript = load("res://scripts/world_overview.gd")
var overview: RefCounted
var world_button: Button
var world_overlay: PanelContainer
var world_rows: VBoxContainer
var capital_buttons: Array = []
## #1729 World Intel tab inside the World Overview overlay.
var intel_tab := false
## #1729 Armies & Congregations tab (third tab).
var army_tab := false
var army_seen: Array = []
## #1729 Territory & Jobs tab (fourth tab).
var land_tab := false
var land_seen: Array = []
var overview_tabs: Array = []
var intel_seen: Array = []
## Whether each panel should show, from its own state; the overlay hides them while it is open.
var presence_active := false
var summary_active := false
var world_edge_hidden: Array = []
## #1729 nation panel (nation:<slug>), dormant: the gate needs a signed-in session the client never has today.
var nation_box: PanelContainer
var nation_label: Label
var nation_active := false
## #1729 read-only citizen profile panel (P), dormant: same signed-in gate as #1789; the Godot client has no session.
var citizen_button: Button
var citizen_box: PanelContainer
var citizen_label: Label
var citizen_close: Button
var citizen_enabled := false
var citizen_open := false
var citizen_reads := 0
var citizen_lines: Array = []
## #1729 Settings & connection status drawer (O or the "Settings (O)" button), closed by default.
const SETTINGS_CAPS := ["worldSnapshot", "citySummary", "realtimeWorld", "realtimeCity", "realtimeNation", "realtimeErrorTopic"]
var settings_button: Button
var settings_box: PanelContainer
var settings_label: Label
var settings_caps: HFlowContainer
var scale_buttons: Array = []
var controls_grid: GridContainer
var controls_shown: Array = []
var settings_open := false
var version_status := {"online": false, "protocol": "", "sha": "", "features": null}
var last_presence: Dictionary = {}
var last_nation: Dictionary = {}


func _ready() -> void:
	opts = _args()
	if opts.has("nation"):
		nation_id = str(opts["nation"])
	elif nation_id == "":
		nation_id = str(ProjectSettings.get_setting("harimu/walk/nation", "aurelle"))
	low = opts.get("graphics", ProjectSettings.get_setting("harimu/graphics/quality", "high")) == "low"
	settings_path = "" if opts.has("shot") or opts.has("bench") else (default_settings_path if settings_path_override == "" else settings_path_override)
	text_scale = launch_text_scale(opts, settings_path)
	source = WorldSource.from_fixture()
	summary = CS.from_fixture()
	overview = WO.from_fixture()
	summary.changed.connect(_on_summary)
	_build_world()
	_build_hud()
	# One live read on load, no polling. --offline, and the shot and bench modes, stay on the fixture.
	var live: bool = bool(WorldSource.setting("live", false)) and not opts.has("offline") and not opts.has("shot") and not opts.has("bench")
	summary_live = live
	if live:
		source.loaded.connect(_show_summary)
	_show_summary()
	if live:
		source.loaded.connect(func(): overview.load_live(self, source, WO.gate(true, false, source.version_protocol, source.version_features)))
		source.loaded.connect(func(): overview.load_intel(self, source, WO.intel_gate_reason(true, false, source.version_protocol, source.version_features)))
		source.loaded.connect(func(): overview.load_army(self, source, WO.army_gate_reason(true, false, source.version_protocol)))
		source.loaded.connect(func(): start_citizen(true, false, source.version_protocol, false))
		source.loaded.connect(func(): overview.load_land(self, source, WO.land_gate_reason(true, false, source.version_protocol, source.version_features)))
	# Realtime starts only after the version read, and only if its gate is open (world/live and realtimeWorld: true).
	feed = WorldFeed.from_settings()
	feed.headline_received.connect(_on_headline)
	feed.presence_received.connect(_on_presence)
	feed.nation_received.connect(_on_nation)
	# Signed out: the Godot client has no session (ruling 7790574720), so the presence gate stays closed and nothing is sent.
	if live:
		source.loaded.connect(_start_presence)
	else:
		feed.follow_city(_capital(), WorldFeed.city_gate(bool(WorldSource.setting("live", false)), true, "", null, false))
		feed.follow_nation(nation_id, WorldFeed.nation_gate(bool(WorldSource.setting("live", false)), true, "", null, false))
	if test_presence_enabled(opts):
		_on_presence(test_presence_roster(nation_id))
	if test_nation_enabled(opts):
		_on_nation(test_nation_snapshot(nation_id))
	if live:
		source.loaded.connect(_refresh_settings_status)
	_refresh_settings_status()
	if live:
		source.loaded.connect(_refresh_place)
		source.loaded.connect(_start_feed)
		source.load_live(self)
	else:
		feed.start(self, WorldFeed.gate(bool(WorldSource.setting("live", false)), true, "", null))
	if test_headlines_enabled(opts):
		for event in source.events():
			_on_headline(event.get("data", {}))
	if opts.has("bench"):
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
		Engine.max_fps = 0
	last_usec = Time.get_ticks_usec()


## QA3 nit: the test-only --test-residents injection works only in debug builds, and --test-residents=false turns it off.
## Test-only, like --test-residents: queues the fixture's captured world.headline items in the ticker. Debug builds only.
static func test_headlines_enabled(opts: Dictionary, debug := OS.is_debug_build()) -> bool:
	if not debug or not opts.has("test-headlines"):
		return false
	return str(opts["test-headlines"]).strip_edges().to_lower() not in ["false", "0", "off", "no"]


func _summary_city() -> String:
	var city: String = summary.fixture.get(nation_id, {}).get("cityId", "")
	return city if city != "" else WorldFeed.city_topic_for(_capital()).trim_prefix(WorldFeed.CITY_PREFIX)


func _show_summary() -> void:
	var gate: String = CS.gate(summary_live, not summary_live, source.version_protocol, source.version_features)
	summary.show(self, source, nation_id, _summary_city(), gate)


func _on_summary(data: Dictionary) -> void:
	if summary_box == null:
		return
	var nation: Dictionary = source.nation(nation_id)
	var lines: Array = CS.lines(data, str(nation.get("name", nation_id)))
	if not lines.is_empty() and nation.has("population"):
		lines.insert(2, "%s population %s" % [str(nation.get("name", nation_id)), str(nation.population)])
	var width := ticker_text_width()
	summary_label.text = "\n".join(lines.map(func(l): return _wrap_label(summary_label, l, width)))
	summary_box.accessibility_name = "City summary: " + ", ".join(lines)
	summary_active = not lines.is_empty()
	summary_box.visible = not lines.is_empty() and not _world_open()
	summary_box.reset_size()
	_place_summary()


func _place_summary() -> void:
	if summary_box == null or not summary_box.visible:
		return
	var hint: Control = hint_label.get_parent()
	var size := Vector2(maxf(summary_box.size.x, summary_box.get_combined_minimum_size().x), maxf(summary_box.size.y, summary_box.get_combined_minimum_size().y))
	var view := get_viewport().get_visible_rect().size
	summary_box.position = Vector2(view.x - 12.0 - size.x, hint.position.y - 8.0 - size.y)


func _build_summary(layer: Node, font_size: int) -> void:
	summary_box = ticker_box.duplicate() as PanelContainer
	summary_box.name = "CitySummary"
	for child in summary_box.get_children():
		summary_box.remove_child(child)
		child.free()
	var column := VBoxContainer.new()
	column.mouse_filter = Control.MOUSE_FILTER_IGNORE
	summary_box.add_child(column)
	summary_label = _ticker_label("SummaryText", HINT_FG, font_size)
	column.add_child(summary_label)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	column.add_child(row)
	switch_prev = _switch_button("PrevCapital", "‹ Previous", "Previous capital", font_size)
	switch_next = _switch_button("NextCapital", "Next ›", "Next capital", font_size)
	row.add_child(switch_prev)
	row.add_child(switch_next)
	switch_prev.pressed.connect(switch_capital.bind(-1))
	switch_next.pressed.connect(switch_capital.bind(1))
	summary_box.accessibility_name = "City summary"
	summary_box.visible = false
	layer.add_child(summary_box)


func _switch_button(id: String, text: String, accessible: String, font_size: int) -> Button:
	var b := Button.new()
	b.name = id
	b.text = text
	b.accessibility_name = accessible
	b.focus_mode = Control.FOCUS_ALL
	b.add_theme_font_size_override("font_size", font_size)
	for state in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]:
		b.add_theme_color_override(state, HINT_FG)
	var normal := StyleBoxFlat.new()
	normal.bg_color = HINT_BG
	normal.border_color = TICKER_META
	normal.set_border_width_all(1)
	normal.content_margin_left = 8
	normal.content_margin_right = 8
	normal.content_margin_top = 2
	normal.content_margin_bottom = 2
	var focus := normal.duplicate() as StyleBoxFlat
	focus.border_color = HINT_FG
	focus.set_border_width_all(3)
	b.add_theme_stylebox_override("normal", normal)
	b.add_theme_stylebox_override("hover", normal)
	b.add_theme_stylebox_override("pressed", focus)
	b.add_theme_stylebox_override("focus", focus)
	return b


func switch_capital(step: int) -> void:
	var order: Array = summary.fixture.keys()
	if order.is_empty():
		return
	var i := order.find(nation_id)
	go_to_nation(order[posmod(i + step, order.size())] if i >= 0 else order[0], step)


## Switch the walk to a nation's capital (the capital switcher, also used by the World Overview).
func go_to_nation(target: String, step := 1) -> void:
	if target == nation_id:
		return
	nation_id = target
	ProjectSettings.set_setting("harimu/walk/nation", nation_id)
	var keep: Button = switch_prev if step < 0 else switch_next
	var focused := keep.has_focus() or (switch_next.has_focus() if step < 0 else switch_prev.has_focus())
	close_talk()
	for node in get_children():
		if node is Node3D or node is WorldEnvironment or node is DirectionalLight3D:
			remove_child(node)
			node.free()
	resident_nodes = []
	resident_rims = []
	resident_outer_rims = []
	for pill in tag_nodes:
		pill.queue_free()
	tag_nodes = []
	server_residents = null
	pose = WalkLogic.SPAWN
	x = pose.x
	z = pose.y
	yaw = 0.0
	talking = -1
	_build_world()
	_build_tags(tag_layer.get_parent(), hud_font_size)
	_refresh_place()
	_update_prompt()
	feed.follow_city(_capital(), feed.presence_reason)
	feed.follow_nation(nation_id, feed.nation_reason)
	_on_nation({})
	if test_presence_enabled(opts):
		_on_presence(test_presence_roster(nation_id))
	if test_nation_enabled(opts):
		_on_nation(test_nation_snapshot(nation_id))
	_show_summary()
	if focused:
		keep.grab_focus()


func _build_world_overview(layer: Node, font_size: int) -> void:
	world_button = _switch_button("WorldButton", "World (M)", "World overview (M)", font_size)
	world_button.pressed.connect(toggle_world_overview)
	layer.add_child(world_button)
	world_overlay = ticker_box.duplicate() as PanelContainer
	world_overlay.name = "WorldOverview"
	for child in world_overlay.get_children():
		world_overlay.remove_child(child)
		child.free()
	world_rows = VBoxContainer.new()
	world_rows.add_theme_constant_override("separation", 2)
	world_overlay.add_child(world_rows)
	world_overlay.accessibility_name = "World overview"
	world_overlay.visible = false
	layer.add_child(world_overlay)


func _overview_label(text: String, color := HINT_FG) -> Label:
	var l := _ticker_label("Row", color, hud_font_size)
	l.text = text
	world_rows.add_child(l)
	return l


func toggle_world_overview() -> void:
	if world_overlay.visible:
		_close_world_overview()
		world_button.grab_focus()
		return
	intel_tab = false
	army_tab = false
	land_tab = false
	_fill_world_overview()
	world_overlay.visible = true
	world_overlay.reset_size()
	_place_world()
	_hide_under_world()
	if not capital_buttons.is_empty():
		capital_buttons[0].grab_focus()


func show_intel_tab(intel: bool) -> void:
	show_overview_tab(1 if intel else 0)


func show_overview_tab(tab: int, keep_focus := false) -> void:
	var focused: Control = get_viewport().gui_get_focus_owner()
	var keep := ""
	if keep_focus and focused != null and world_overlay.is_ancestor_of(focused):
		keep = focused.name
	intel_tab = tab == 1
	army_tab = tab == 2
	land_tab = tab == 3
	_fill_world_overview()
	world_overlay.reset_size()
	_place_world()
	_hide_under_world()
	var again: Node = world_overlay.find_child(keep, true, false) if keep != "" else null
	if again is Control:
		(again as Control).grab_focus()
	elif not keep_focus:
		overview_tabs[tab].grab_focus()


func _fill_world_overview() -> void:
	for c in world_rows.get_children():
		world_rows.remove_child(c)
		c.queue_free()
	capital_buttons = []
	overview_tabs = []
	var tabs := HBoxContainer.new()
	tabs.add_theme_constant_override("separation", 6)
	world_rows.add_child(tabs)
	var names := ["Overview", "World Intel", "Armies & Congregations", "Territory & Jobs"]
	var current := 3 if land_tab else 2 if army_tab else 1 if intel_tab else 0
	for i in 4:
		var active := i == current
		var t := _switch_button(["TabOverview", "TabIntel", "TabArmy", "TabLand"][i], ("✓ " if active else "") + names[i], names[i] + " tab" + (", selected" if active else ""), hud_font_size)
		if active:
			var st: StyleBoxFlat = (t.get_theme_stylebox("normal") as StyleBoxFlat).duplicate()
			st.bg_color = Color("#1d3642")
			st.set_border_width_all(3)
			t.add_theme_stylebox_override("normal", st)
		for code in CONTROLS.tabs.keys:
			t.gui_input.connect(func(e: InputEvent):
				if e is InputEventKey and e.pressed and e.keycode == code:
					show_overview_tab(clampi(i + (1 if code == CONTROLS.tabs.keys[1] else -1), 0, 3))
					get_viewport().set_input_as_handled())
		t.pressed.connect(show_overview_tab.bind(i))
		tabs.add_child(t)
		overview_tabs.append(t)
	if land_tab:
		_overview_label("Territory & Jobs", TICKER_META)
		var lcols := GridContainer.new()
		lcols.columns = 2
		lcols.add_theme_constant_override("h_separation", 16)
		world_rows.add_child(lcols)
		for sec in overview.land_sections():
			var c := VBoxContainer.new()
			c.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
			lcols.add_child(c)
			for j in sec[1].size() + 1:
				var l := _ticker_label("Row", TICKER_META if j == 0 else HINT_FG, hud_font_size)
				l.text = sec[0] if j == 0 else sec[1][j - 1]
				c.add_child(l)
		world_overlay.accessibility_name = "Territory and jobs"
		return
	if army_tab:
		_overview_label("Armies & Congregations", TICKER_META)
		var acols := GridContainer.new()
		acols.columns = 3
		acols.add_theme_constant_override("h_separation", 16)
		world_rows.add_child(acols)
		for sec in overview.army_sections():
			var c := VBoxContainer.new()
			c.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
			acols.add_child(c)
			var h := _ticker_label("Row", TICKER_META, hud_font_size)
			h.text = sec[0]
			c.add_child(h)
			for line in sec[1]:
				var l := _ticker_label("Row", HINT_FG, hud_font_size)
				l.text = line
				c.add_child(l)
		world_overlay.accessibility_name = "Armies and congregations"
		return
	if intel_tab:
		_overview_label("World Intel", TICKER_META)
		var cols := GridContainer.new()
		cols.columns = 2
		cols.add_theme_constant_override("h_separation", 16)
		world_rows.add_child(cols)
		var col: VBoxContainer = null
		for line in overview.intel_lines():
			if line[1] or col == null:
				col = VBoxContainer.new()
				col.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
				cols.add_child(col)
			var l := _ticker_label("Row", TICKER_META if line[1] else HINT_FG, hud_font_size)
			l.text = line[0]
			col.add_child(l)
		world_overlay.accessibility_name = "World intel"
		return
	world_overlay.accessibility_name = "World overview"
	var parts: Dictionary = overview.lines()
	_overview_label("World overview · day %d" % int(overview.data.get("gameDay", 0)), TICKER_META)
	_overview_label("Nations and capitals")
	var grid := GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 8)
	world_rows.add_child(grid)
	for n in parts.nations:
		var b := _switch_button("Capital_" + n.id, n.text + (" (here)" if n.id == nation_id else ""), "Go to " + n.text, hud_font_size)
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.pressed.connect(_pick_capital.bind(n.id))
		grid.add_child(b)
		capital_buttons.append(b)
	_overview_label("Wars")
	for w in parts.wars:
		_overview_label(w)
	if parts.wars.is_empty() and parts.treaties.is_empty():
		_overview_label("No active wars or treaties")
	elif parts.wars.is_empty():
		_overview_label("No active wars")
	if not parts.treaties.is_empty():
		_overview_label("Treaties")
		for t in parts.treaties:
			_overview_label(t)


## Hide the competing HUD panels and name tags while the modal overlay is open.
func _hide_under_world() -> void:
	for c in [summary_box, presence_box, nation_box, talk_card, ticker_box, tag_layer, settings_box, citizen_box, citizen_button]:
		c.visible = false
	world_edge_hidden = []
	var orr := _world_rect(world_overlay)
	for c in [place_panel, hint_label.get_parent()]:
		if c.visible and orr.intersects(_world_rect(c)):
			world_edge_hidden.append(c)
			c.visible = false


func _world_rect(c: Control) -> Rect2:
	return Rect2(c.position if c.get_parent() is CanvasLayer else c.global_position, Vector2(maxf(c.size.x, c.get_combined_minimum_size().x), maxf(c.size.y, c.get_combined_minimum_size().y)))


func _world_open() -> bool:
	return world_overlay != null and world_overlay.visible


## Re-evaluate each panel from its current state, so updates that arrived while open are honoured.
func _close_world_overview() -> void:
	world_overlay.visible = false
	summary_box.visible = summary_active
	presence_box.visible = presence_active
	nation_box.visible = nation_active
	talk_card.visible = talking >= 0
	ticker_box.visible = not ticker.current.is_empty()
	tag_layer.visible = true
	_sync_settings()
	_sync_citizen()
	for c in world_edge_hidden:
		c.visible = true
	world_edge_hidden = []


func _pick_capital(id: String) -> void:
	_close_world_overview()
	go_to_nation(id)
	world_button.grab_focus()


## Button: top right. Overlay: centred, kept inside the viewport.
func _place_world() -> void:
	if world_button == null:
		return
	var view := get_viewport().get_visible_rect().size
	var bs := world_button.get_combined_minimum_size()
	world_button.size = bs
	# Top right, left of the talk card's column, so it never sits under the talk card.
	world_button.position = Vector2(view.x - 12.0 - bs.x, 12.0)
	if talk_card != null:
		var card_left := view.x - 12.0 - maxf(talk_card.size.x, talk_card.get_combined_minimum_size().x)
		world_button.position.x = minf(world_button.position.x, card_left - 8.0 - bs.x)
	if world_overlay.visible:
		var os := world_overlay.get_combined_minimum_size()
		world_overlay.size = os
		world_overlay.position = ((view - os) * 0.5).max(Vector2(8, 8))


func _on_nation(data: Dictionary) -> void:
	if nation_box == null:
		return
	nation_active = typeof(data.get("nation")) == TYPE_DICTIONARY
	last_nation = data
	if nation_active:
		var nation: Dictionary = data.nation
		var lines: Array = ["%s · day %d" % [str(nation.get("name", nation_id)), int(data.get("gameDay", 0))]]
		var wars: Array = data.get("wars", [])
		var treaties: Array = data.get("treaties", [])
		lines.append("Wars: %d · Treaties: %d" % [wars.size(), treaties.size()])
		for w in wars.slice(0, 3):
			if typeof(w) == TYPE_DICTIONARY:
				lines.append("%s vs %s · %s" % [str(w.get("attacker", "")), str(w.get("defender", "")), str(w.get("status", ""))])
		for t in treaties.slice(0, 3):
			if typeof(t) == TYPE_DICTIONARY and typeof(t.get("nations")) == TYPE_ARRAY:
				lines.append("%s · %s" % [str(t.get("kind", "")), " and ".join(t.nations.map(func(n): return str(n)))])
		var width := ticker_text_width()
		nation_label.text = "\n".join(lines.map(func(l): return _wrap_label(nation_label, l, width)))
		nation_box.accessibility_name = "Nation updates: " + ", ".join(lines)
	nation_box.visible = nation_active and not _world_open()
	nation_box.reset_size()
	_place_nation()
	_place_presence()


## Bottom left, above the city presence panel (or the walk hint when presence is hidden).
func _place_nation() -> void:
	if nation_box == null or not nation_box.visible:
		return
	var below: Control = presence_box if presence_box.visible else hint_label.get_parent()
	var h := maxf(nation_box.size.y, nation_box.get_combined_minimum_size().y)
	nation_box.position = Vector2(12, below.position.y - 8.0 - h)


## Test-only, debug builds: --test-nation shows the nation panel with this nation's entry, wars and treaties from the
## checked-in world snapshot capture (real data), since the panel is dormant while signed out.
static func test_nation_enabled(opts: Dictionary, debug := OS.is_debug_build()) -> bool:
	return debug and opts.has("test-nation") and str(opts["test-nation"]).strip_edges().to_lower() not in ["false", "0", "off", "no"]


static func test_nation_snapshot(nation: String) -> Dictionary:
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string("res://fixtures/world-snapshot.json"))
	var snap: Dictionary = parsed if typeof(parsed) == TYPE_DICTIONARY else {}
	var entry: Variant = null
	for n in snap.get("nations", []):
		if typeof(n) == TYPE_DICTIONARY and n.get("id") == nation:
			entry = n
	return {"asOf": snap.get("asOf", 0), "gameDay": snap.get("gameDay", 0), "nation": entry,
		"wars": snap.get("wars", []).filter(func(w): return typeof(w) == TYPE_DICTIONARY and nation in [w.get("attacker"), w.get("defender")]),
		"treaties": snap.get("treaties", []).filter(func(t): return typeof(t) == TYPE_DICTIONARY and nation in t.get("nations", []))}


func _capital() -> String:
	return str(source.nation(nation_id).get("capital", PlaceData.profile(nation_id).capital))


func _start_presence() -> void:
	feed.follow_city(_capital(), WorldFeed.city_gate(true, false, source.version_protocol, source.version_features, false))
	feed.follow_nation(nation_id, WorldFeed.nation_gate(true, false, source.version_protocol, source.version_features, false))


## Test-only, debug builds: --test-presence shows the panel with the capital's AI residents from the checked-in sample
## (real Notable names) as the roster, since no presence capture exists.
static func test_presence_enabled(opts: Dictionary, debug := OS.is_debug_build()) -> bool:
	return debug and opts.has("test-presence") and str(opts["test-presence"]).strip_edges().to_lower() not in ["false", "0", "off", "no"]


static func test_presence_roster(nation: String) -> Dictionary:
	var members: Array = []
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(Residents.SAMPLE)) if FileAccess.file_exists(Residents.SAMPLE) else null
	var city: Dictionary = parsed.get("cities", {}).get(nation, {}) if typeof(parsed) == TYPE_DICTIONARY else {}
	for r in city.get("residents", []):
		members.append({"name": str(r.get("name", "")), "nationId": str(r.get("nationId", nation))})
	return {"cityId": str(city.get("cityId", "")), "presenceKey": nation + ":" + str(city.get("cityId", "")), "count": members.size(), "members": members, "truncated": false}


## Lines for the panel: a count line, then up to PRESENCE_ROWS names, then "+N more" (also when the server truncated the roster).
static func presence_lines(data: Dictionary) -> Array:
	var count := int(data.get("count", 0))
	var names: Array = []
	for m in data.get("members", []):
		if typeof(m) == TYPE_DICTIONARY and str(m.get("name", "")).strip_edges() != "":
			names.append(str(m.name))
	var lines: Array = ["In the city now · %d" % count]
	lines.append_array(names.slice(0, PRESENCE_ROWS))
	var hidden := maxi(count, names.size()) - mini(names.size(), PRESENCE_ROWS)
	if hidden > 0 or bool(data.get("truncated", false)):
		lines.append("+%d more" % hidden if hidden > 0 else "and more")
	return lines


func _build_presence(layer: Node, font_size: int) -> void:
	presence_box = ticker_box.duplicate() as PanelContainer
	presence_box.name = "Presence"
	for child in presence_box.get_children():
		presence_box.remove_child(child)
		child.free()
	var column := VBoxContainer.new()
	column.mouse_filter = Control.MOUSE_FILTER_IGNORE
	presence_box.add_child(column)
	presence_title = _ticker_label("PresenceTitle", HINT_FG, font_size)
	presence_names = _ticker_label("PresenceNames", HINT_FG, font_size)
	column.add_child(presence_title)
	column.add_child(presence_names)
	presence_box.accessibility_name = "City presence"
	presence_box.visible = false
	layer.add_child(presence_box)


func _on_presence(data: Dictionary) -> void:
	if presence_box == null:
		return
	last_presence = data
	presence_active = not data.is_empty() and int(data.get("count", 0)) >= 0 and typeof(data.get("members")) == TYPE_ARRAY
	presence_box.visible = presence_active and not _world_open()
	if not presence_active:
		return
	var lines := presence_lines(data)
	var width := ticker_text_width()
	presence_title.text = _wrap_label(presence_title, lines[0], width)
	var rest: Array = lines.slice(1)
	presence_names.text = "\n".join(rest.map(func(l): return _wrap_label(presence_names, l, width)))
	presence_names.visible = not rest.is_empty()
	presence_box.accessibility_name = "City presence: " + ", ".join(lines)
	presence_box.reset_size()
	_place_presence()
	_place_summary()


## Bottom left, above the walk hint.
func _place_presence() -> void:
	if presence_box == null or not presence_box.visible:
		return
	# Bottom left, above the walk hint, so a headline never pushes it down into the resident name tags (QA3 nit on #1776).
	var hint: Control = hint_label.get_parent()
	var h := maxf(presence_box.size.y, presence_box.get_combined_minimum_size().y)
	presence_box.position = Vector2(12, hint.position.y - 8.0 - h)


func _start_feed() -> void:
	feed.http_errors = source.http_errors
	feed.set_city_chat_features(source.version_features)
	if feed.connects == 0:
		feed.start(self, WorldFeed.gate(true, false, source.version_protocol, source.version_features))


func _on_headline(item: Variant) -> void:
	ticker.push(item)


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
		# Picking body for a mouse click on the resident (the web raycasts its resident capsules).
		var pick := StaticBody3D.new()
		var shape := CollisionShape3D.new()
		var capsule := CapsuleShape3D.new()
		capsule.radius = 0.22
		capsule.height = 0.89
		shape.shape = capsule
		pick.add_child(shape)
		pick.set_meta("resident_index", i)
		node.add_child(pick)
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
	hud_font_size = font_size
	var hint := Label.new()
	hint.name = "Hint"
	hint.text = WalkLogic.walk_talk_prompt(-1, residents)
	hint_label = hint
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
	place_panel = panel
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
	_build_talk(layer, font_size)
	_build_ticker(font_size)
	_build_presence(ticker_box.get_parent(), font_size)
	nation_box = presence_box.duplicate() as PanelContainer
	nation_box.name = "NationPanel"
	for child in nation_box.get_children():
		nation_box.remove_child(child)
		child.free()
	nation_label = _ticker_label("NationText", HINT_FG, font_size)
	nation_box.add_child(nation_label)
	nation_box.accessibility_name = "Nation updates"
	nation_box.visible = false
	ticker_box.get_parent().add_child(nation_box)
	_build_summary(ticker_box.get_parent(), font_size)
	_build_world_overview(ticker_box.get_parent(), font_size)
	_build_settings(ticker_box.get_parent(), font_size)
	_build_citizen(ticker_box.get_parent(), font_size)
	_on_summary(summary.summary)
	_update_prompt()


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
	_hide_tags_under_citizen()


func _hide_tags_under_citizen() -> void:
	for panel in [citizen_box, settings_box]:
		if panel != null and panel.visible:
			for pill in tag_nodes:
				if (pill as Control).visible and _world_rect(panel).intersects((pill as Control).get_global_rect()):
					pill.visible = false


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
	if event is InputEventKey and event.pressed and not event.echo and event.keycode == CONTROLS.world.keys[0] and not event.ctrl_pressed and not event.alt_pressed and not event.meta_pressed:
		toggle_world_overview()
		get_viewport().set_input_as_handled()
		return
	if event is InputEventKey and event.pressed and not event.echo and event.keycode == CONTROLS.settings.keys[0] and not event.ctrl_pressed and not event.alt_pressed and not event.meta_pressed:
		toggle_settings()
		get_viewport().set_input_as_handled()
		return
	if citizen_enabled and event is InputEventKey and event.pressed and not event.echo and event.keycode == CONTROLS.citizen.keys[0] and not event.ctrl_pressed and not event.alt_pressed and not event.meta_pressed:
		toggle_citizen()
		get_viewport().set_input_as_handled()
		return
	if event.is_action_pressed(CONTROLS.back.actions[0]):
		# Esc closes the World Overview first, then the talk card, then the Settings drawer; otherwise it leaves the walk.
		if world_overlay != null and world_overlay.visible:
			toggle_world_overview()
			get_viewport().set_input_as_handled()
			return
		if talking < 0 and citizen_open:
			toggle_citizen()
			get_viewport().set_input_as_handled()
			return
		if talking < 0 and settings_open:
			toggle_settings()
			get_viewport().set_input_as_handled()
			return
		if talking >= 0:
			close_talk()
		else:
			get_tree().quit()
		get_viewport().set_input_as_handled()
	elif event is InputEventKey and event.pressed and not event.echo and event.physical_keycode == CONTROLS.talk.keys[0]:
		if talking < 0 and not _world_open():
			talk_to_nearest()
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			dragging = true
			press_at = event.position
			drag_moved = 0.0
		else:
			dragging = false
			if drag_moved <= CLICK_SLOP and talking < 0 and not _world_open():
				var hit := resident_at(event.position)
				if hit >= 0:
					open_talk(hit)
	elif event is InputEventMouseMotion and dragging:
		drag_moved += event.relative.length()
		yaw -= event.relative.x * 0.006


## Leaving the scene closes the realtime socket and stops reconnects and HTTPS reads (QA3 nit on #1773).
func _exit_tree() -> void:
	if feed:
		feed.stop()


func _process(delta: float) -> void:
	frames += 1
	var forward := Input.get_action_strength(CONTROLS.walk.actions[0]) - Input.get_action_strength(CONTROLS.walk.actions[2])
	var strafe := Input.get_action_strength(CONTROLS.walk.actions[3]) - Input.get_action_strength(CONTROLS.walk.actions[1])
	if opts.has("bench"):
		forward = _bench_step()
	# While the card is open the web's focus is on the card, so the walk keys do nothing.
	if talking >= 0:
		forward = 0.0
		strafe = 0.0
	var next := WalkLogic.step_walk(x, z, yaw, signf(forward), signf(strafe), plots, reach, blockers)
	x = next.x
	z = next.z
	avatar.position = Vector3(x, 0.84, z)
	avatar.rotation.y = yaw
	_place_camera()
	_update_tags()
	_update_prompt()
	if feed:
		feed.step(delta)
	_update_ticker(delta)
	_place_presence()
	_place_nation()
	_place_summary()
	_place_world()
	_refresh_intel_tab()
	_place_settings()
	_place_citizen()
	if opts.has("shot-talk") and talking < 0:
		talk_to_nearest()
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


## E-to-talk, ported from app/neighborhood-walk.tsx. The bottom hint becomes "E · Talk to <name>" while the walker is
## within 1.7 of a resident (nearestResident). E, or a click on a resident, opens that resident's card: name, kind and
## the stored working/idle status (ARC ruling point 3). Esc or the Close button closes it and returns to the walk.
## Only residents from the server resident list can be talked to, so a visitor sees no prompt and no card.
const TALK_RANGE := 1.7
const CLICK_SLOP := 4.0
var near := -1
var talking := -1
var hint_label: Label
var talk_card: PanelContainer
var talk_name: Label
var talk_badge: PanelContainer
const AI_BADGE_FG := Color("#cce9df")
const AI_BADGE_BG := Color("#234a48")
const AI_BADGE_BORDER := Color("#6c998d")
var talk_line: Label
var talk_close: Button
var press_at := Vector2.ZERO
var drag_moved := 0.0


func _build_talk(layer: CanvasLayer, font_size: int) -> void:
	talk_card = PanelContainer.new()
	talk_card.name = "TalkCard"
	var style := StyleBoxFlat.new()
	style.bg_color = HINT_BG
	style.border_color = HINT_FG
	style.set_border_width_all(2)
	style.content_margin_left = 16
	style.content_margin_right = 16
	style.content_margin_top = 12
	style.content_margin_bottom = 12
	talk_card.add_theme_stylebox_override("panel", style)
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 6)
	talk_card.add_child(column)
	var name_row := HBoxContainer.new()
	name_row.add_theme_constant_override("separation", 8)
	column.add_child(name_row)
	talk_name = Label.new()
	talk_name.name = "TalkName"
	talk_name.add_theme_color_override("font_color", HINT_FG)
	talk_name.add_theme_font_size_override("font_size", roundi(font_size * 1.25))
	name_row.add_child(talk_name)
	# docs §23.2 "AI is always visible": a separate AI badge beside the name of an AI resident, in the web's
	# .ai-badge style (#cce9df on #234a48, 1 px #6c998d border, 3 px corners). Tooltip and accessible name "AI citizen".
	talk_badge = PanelContainer.new()
	talk_badge.name = "TalkAIBadge"
	var badge_style := StyleBoxFlat.new()
	badge_style.bg_color = AI_BADGE_BG
	badge_style.border_color = AI_BADGE_BORDER
	badge_style.set_border_width_all(1)
	badge_style.set_corner_radius_all(3)
	badge_style.content_margin_left = 5
	badge_style.content_margin_right = 5
	badge_style.content_margin_top = 2
	badge_style.content_margin_bottom = 2
	talk_badge.add_theme_stylebox_override("panel", badge_style)
	talk_badge.tooltip_text = "AI citizen"
	talk_badge.mouse_filter = Control.MOUSE_FILTER_PASS
	talk_badge.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	talk_badge.accessibility_name = "AI citizen"
	var badge_label := Label.new()
	badge_label.name = "TalkAIBadgeText"
	badge_label.text = "AI"
	badge_label.add_theme_color_override("font_color", AI_BADGE_FG)
	badge_label.add_theme_font_size_override("font_size", roundi(11.0 * text_scale / 100.0))
	talk_badge.add_child(badge_label)
	talk_badge.visible = false
	name_row.add_child(talk_badge)
	talk_line = Label.new()
	talk_line.name = "TalkLine"
	talk_line.add_theme_color_override("font_color", HINT_FG)
	talk_line.add_theme_font_size_override("font_size", font_size)
	column.add_child(talk_line)
	talk_close = Button.new()
	talk_close.name = "TalkClose"
	talk_close.text = "Close"
	talk_close.add_theme_font_size_override("font_size", font_size)
	talk_close.add_theme_color_override("font_color", HINT_FG)
	talk_close.add_theme_color_override("font_hover_color", HINT_FG)
	talk_close.add_theme_color_override("font_pressed_color", HINT_FG)
	talk_close.add_theme_color_override("font_focus_color", HINT_FG)
	var normal := StyleBoxFlat.new()
	normal.bg_color = HINT_BG
	normal.border_color = HINT_FG
	normal.set_border_width_all(1)
	normal.content_margin_left = 12
	normal.content_margin_right = 12
	normal.content_margin_top = 4
	normal.content_margin_bottom = 4
	var hover := normal.duplicate()
	hover.bg_color = Color("#1d3642")
	var focus := StyleBoxFlat.new()
	focus.bg_color = Color(0, 0, 0, 0)
	focus.border_color = Color("#d0ad54")
	focus.set_border_width_all(3)
	focus.set_expand_margin_all(2)
	talk_close.add_theme_stylebox_override("normal", normal)
	talk_close.add_theme_stylebox_override("hover", hover)
	talk_close.add_theme_stylebox_override("pressed", hover)
	talk_close.add_theme_stylebox_override("focus", focus)
	talk_close.size_flags_horizontal = Control.SIZE_SHRINK_END
	talk_close.pressed.connect(close_talk)
	column.add_child(talk_close)
	talk_card.anchor_left = 1.0
	talk_card.anchor_right = 1.0
	talk_card.anchor_top = 0.0
	talk_card.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	talk_card.offset_right = -12
	talk_card.offset_top = 12
	talk_card.custom_minimum_size.x = 240
	talk_card.visible = false
	layer.add_child(talk_card)


func _update_prompt() -> void:
	if hint_label == null:
		return
	var spots := WalkLogic.resident_spots(residents.size())
	near = WalkLogic.nearest_resident(x, z, spots, TALK_RANGE, viewer_index())
	hint_label.text = WalkLogic.walk_talk_prompt(near, residents)
	if controls_grid != null and controls_shown.has("talk") != WalkLogic.has_talkable_resident(residents):
		_render_controls()
		_place_settings()


## Opens the card for resident i, as the web choose() does. Focus moves to Close, as the web focuses its Close button.
func open_talk(i: int) -> bool:
	if _world_open() or i < 0 or i >= residents.size():
		return false
	talking = i
	var person: Dictionary = residents[i]
	var card := WalkLogic.resident_card(person)
	talk_name.text = "%s%s" % [card.name, " (you)" if card.you else ""]
	talk_line.text = WalkLogic.resident_card_line(person)
	talk_badge.visible = person.get("kind") == "ai"
	talk_card.visible = true
	_sync_settings()
	_sync_citizen()
	talk_close.grab_focus()
	return true


func close_talk() -> void:
	if talking < 0:
		return
	talking = -1
	talk_card.visible = false
	talk_close.release_focus()
	_sync_settings()
	_sync_citizen()


## The viewer's own resident, as the web's `self` (people.findIndex(person => person.you)); -1 if none.
## The prompt and E skip it, as the web's nearestResident does. A click does not, also as on the web.
func viewer_index() -> int:
	for i in residents.size():
		var row: Variant = residents[i]
		if typeof(row) == TYPE_DICTIONARY and row.get("you", false) == true:
			return i
	return -1


## E: talk to the nearest resident within range.
func talk_to_nearest() -> bool:
	var spots := WalkLogic.resident_spots(residents.size())
	return open_talk(WalkLogic.nearest_resident(x, z, spots, TALK_RANGE, viewer_index()))


## Mouse click on a resident capsule opens its card, as the web raycast click does, at any distance.
func resident_at(screen: Vector2) -> int:
	var from := camera.project_ray_origin(screen)
	var dir := camera.project_ray_normal(screen)
	var space := get_world_3d().direct_space_state
	var query := PhysicsRayQueryParameters3D.create(from, from + dir * 200.0)
	var hit := space.intersect_ray(query)
	if hit.is_empty():
		return -1
	var collider: Object = hit.collider
	return int(collider.get_meta("resident_index", -1)) if collider.has_meta("resident_index") else -1


## The headline ticker: one plate on its own canvas layer above the name tags, top left under the place panel.
func _build_ticker(font_size: int) -> void:
	var layer := CanvasLayer.new()
	layer.layer = 2
	add_child(layer)
	ticker_box = PanelContainer.new()
	ticker_box.name = "Ticker"
	var style := StyleBoxFlat.new()
	style.bg_color = HINT_BG
	style.border_color = HINT_FG
	style.set_border_width_all(2)
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 8
	style.content_margin_bottom = 8
	ticker_box.add_theme_stylebox_override("panel", style)
	ticker_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ticker_box.accessibility_live = AccessibilityServer.LIVE_POLITE
	ticker_box.accessibility_name = "World headline"
	ticker_box.custom_minimum_size.x = ticker_text_width() + 24.0
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 4)
	column.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ticker_box.add_child(column)
	ticker_meta = _ticker_label("TickerMeta", TICKER_META, font_size)
	ticker_title = _ticker_label("TickerTitle", HINT_FG, roundi(font_size * 1.15))
	ticker_detail = _ticker_label("TickerDetail", HINT_FG, font_size)
	for label in [ticker_meta, ticker_title, ticker_detail]:
		column.add_child(label)
	ticker_box.visible = false
	layer.add_child(ticker_box)


func _ticker_label(id: String, color: Color, size: int) -> Label:
	var label := Label.new()
	label.name = id
	label.add_theme_color_override("font_color", color)
	label.add_theme_font_size_override("font_size", size)
	# Wrapped by hand between words (HeadlineTicker.wrap_text); the label itself never breaks a word.
	label.autowrap_mode = TextServer.AUTOWRAP_OFF
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return label


func ticker_text_width() -> float:
	return TICKER_WIDTH * text_scale / 100.0


func _show_ticker_item() -> void:
	if ticker.current.is_empty() or ticker_box == null:
		return
	var t := HeadlineTicker.text_of(ticker.current)
	var width := ticker_text_width()
	var meta: String = "World news" + (" · " + t.meta if t.meta != "" else "")
	ticker_meta.text = _wrap_label(ticker_meta, meta, width)
	ticker_title.text = _wrap_label(ticker_title, t.title, width)
	ticker_detail.text = _wrap_label(ticker_detail, t.detail, width)
	ticker_detail.visible = t.detail != ""
	ticker_box.accessibility_name = "World headline: %s. %s %s" % [t.title, t.detail, t.meta]
	ticker_box.reset_size()


func _wrap_label(label: Label, text: String, width: float) -> String:
	return HeadlineTicker.wrap_text(text, label.get_theme_font("font"), label.get_theme_font_size("font_size"), width)


func _update_ticker(delta: float) -> void:
	if ticker.step(delta):
		_show_ticker_item()
	if ticker_box == null:
		return
	ticker_box.visible = not ticker.current.is_empty() and not _world_open()
	if ticker_box.visible:
		# Fade in only (opacity over 0.2 s), no movement. The project has no reduced-motion setting, so motion stays this subtle.
		ticker_box.modulate.a = clampf(ticker.shown_for / TICKER_FADE, 0.0, 1.0) if not opts.has("shot") else 1.0
		# The place panel's laid-out height, or its minimum before the first layout pass.
		var place_h := maxf(place_panel.size.y, place_panel.get_combined_minimum_size().y)
		ticker_box.position = Vector2(12, place_panel.position.y + place_h + 8.0)

## Settings drawer: status text from GET /api/version. Online only when that read answered (a body with sha).
func _refresh_settings_status() -> void:
	var body: Dictionary = source.version_body
	var online := typeof(body.get("sha")) == TYPE_STRING
	var proto: Variant = body.get("protocol")
	var protocol := source.version_protocol
	if protocol == "" and typeof(proto) == TYPE_DICTIONARY and typeof(proto.get("max")) in [TYPE_INT, TYPE_FLOAT]:
		protocol = str(int(proto.max))
	version_status = {"online": online, "protocol": protocol, "sha": str(body.get("sha", "")), "features": source.version_features}
	_render_settings()


## Test-only, debug builds: --test-settings fills the drawer with the preview's /api/version shape (sha, protocol, features).
func set_settings_status(body: Dictionary, protocol: String) -> void:
	source.version_body = body
	source.version_protocol = protocol
	source.version_features = body.get("features")
	_refresh_settings_status()


static func test_settings_enabled(opts: Dictionary, debug := OS.is_debug_build()) -> bool:
	return debug and opts.has("test-settings")


func _render_settings() -> void:
	if settings_label == null:
		return
	var online: bool = version_status.online
	var sha := str(version_status.sha)
	var lines: Array = ["Settings", "Online · live" if online else "Offline · fixture",
		"Protocol: %s" % (version_status.protocol if online and version_status.protocol != "" else "—"),
		"Server: %s" % (sha.left(8) if online and sha != "" and sha != "unknown" else "—"), "Capabilities:"]
	settings_label.text = "\n".join(lines)
	var on: Array = SETTINGS_CAPS.filter(func(k): return WorldSource.has_feature(version_status.features, k)) if online else []
	for c in settings_caps.get_children():
		settings_caps.remove_child(c)
		c.queue_free()
	for k in (on if not on.is_empty() else ["None"]):
		var pill := PanelContainer.new()
		var st := StyleBoxFlat.new()
		st.bg_color = HINT_FG if k != "None" else HINT_BG
		st.border_color = HINT_FG
		st.set_border_width_all(1)
		st.set_corner_radius_all(999)
		st.content_margin_left = 6
		st.content_margin_right = 6
		pill.add_theme_stylebox_override("panel", st)
		var l := _ticker_label("Cap_" + k, HINT_BG if k != "None" else HINT_FG, hud_font_size)
		l.text = k
		pill.add_child(l)
		settings_caps.add_child(pill)
	_render_controls()
	_sync_settings()
	settings_box.accessibility_name = "Settings: " + ", ".join(lines.slice(1)) + ", " + (", ".join(on) if not on.is_empty() else "none")
	settings_box.reset_size()


func _build_settings(layer: Node, font_size: int) -> void:
	settings_button = _switch_button("SettingsButton", "Settings (O)", "Settings and connection status (O)", font_size)
	settings_button.pressed.connect(toggle_settings)
	layer.add_child(settings_button)
	settings_box = ticker_box.duplicate() as PanelContainer
	settings_box.name = "SettingsDrawer"
	for child in settings_box.get_children():
		settings_box.remove_child(child)
		child.free()
	settings_box.mouse_filter = Control.MOUSE_FILTER_STOP
	var tight: StyleBoxFlat = (settings_box.get_theme_stylebox("panel") as StyleBoxFlat).duplicate()
	tight.content_margin_left = 8
	tight.content_margin_right = 8
	tight.content_margin_top = 4
	tight.content_margin_bottom = 4
	settings_box.add_theme_stylebox_override("panel", tight)
	settings_box.custom_minimum_size.x = 0
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 2)
	# Controls sit beside Settings so the drawer grows sideways, not down into the city summary.
	var body := HBoxContainer.new()
	body.add_theme_constant_override("separation", 12)
	settings_box.add_child(body)
	body.add_child(column)
	body.add_child(VSeparator.new())
	var controls_box := VBoxContainer.new()
	controls_box.name = "SettingsControls"
	controls_box.add_theme_constant_override("separation", 2)
	body.add_child(controls_box)
	var controls_title := _ticker_label("ControlsTitle", HINT_FG, font_size)
	controls_title.text = "Controls"
	controls_box.add_child(controls_title)
	controls_grid = GridContainer.new()
	controls_grid.name = "ControlsList"
	controls_grid.columns = 2
	controls_grid.add_theme_constant_override("h_separation", 10)
	controls_grid.add_theme_constant_override("v_separation", 2)
	controls_box.add_child(controls_grid)
	settings_label = _ticker_label("SettingsText", HINT_FG, font_size)
	column.add_child(settings_label)
	settings_caps = HFlowContainer.new()
	settings_caps.add_theme_constant_override("h_separation", 4)
	column.add_child(settings_caps)
	var scale_title := _ticker_label("SettingsScale", HINT_FG, font_size)
	scale_title.text = "Text size"
	column.add_child(scale_title)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	column.add_child(row)
	for sc in TEXT_SCALES:
		var b := _switch_button("Scale%d" % sc, "%d%%" % sc, "Text size %d%%" % sc, font_size)
		b.pressed.connect(set_text_scale.bind(sc))
		row.add_child(b)
		scale_buttons.append(b)
	settings_box.visible = false
	layer.add_child(settings_box)
	_render_settings()
	_mark_scale()
	if test_settings_enabled(opts):
		set_settings_status({"sha": "2cb2eb5c23e1118756c4d0bed4da2844b04f5749", "protocol": {"min": 1, "max": 1},
			"features": {"worldSnapshot": true, "citySummary": true, "realtimeWorld": true, "realtimeCity": true}}, "1")


static func control_keys(id: String) -> Array:
	var c: Dictionary = CONTROLS[id]
	if c.has("keys"):
		return c.keys.duplicate()
	var result: Array = []
	for a in c.actions:
		for e in InputMap.action_get_events(a):
			if e is InputEventKey:
				var k: Key = e.physical_keycode if e.physical_keycode != KEY_NONE else e.keycode
				if k != KEY_NONE and not result.has(k):
					result.append(k)
	return result


static func control_key_text(k: Key) -> String:
	match k:
		KEY_LEFT: return "←"
		KEY_RIGHT: return "→"
		KEY_UP: return "↑"
		KEY_DOWN: return "↓"
		KEY_ESCAPE: return "Esc"
	return OS.get_keycode_string(k)


static func control_binding_text(id: String) -> String:
	if id == "walk":
		var groups: Array = []
		for a in CONTROLS.walk.actions:
			var j := 0
			for e in InputMap.action_get_events(a):
				if e is InputEventKey:
					if groups.size() <= j:
						groups.append([])
					groups[j].append(control_key_text(e.physical_keycode if e.physical_keycode != KEY_NONE else e.keycode))
					j += 1
		return "\n".join(PackedStringArray(groups.map(func(g): return " ".join(PackedStringArray(g)))))
	return " / ".join(PackedStringArray(control_keys(id).map(func(k): return control_key_text(k))))


func available_controls() -> Array:
	return CONTROLS.keys().filter(func(id): return (id != "citizen" or citizen_enabled) and (id != "talk" or WalkLogic.has_talkable_resident(residents)) and not control_keys(id).is_empty())


func _render_controls() -> void:
	if controls_grid == null:
		return
	var ids := available_controls()
	controls_shown = ids
	for c in controls_grid.get_children():
		controls_grid.remove_child(c)
		c.free()
	for id in ids:
		var key := _ticker_label("Key_" + id, TICKER_META, hud_font_size)
		key.text = control_binding_text(id)
		controls_grid.add_child(key)
		var action := _ticker_label("Action_" + id, HINT_FG, hud_font_size)
		action.text = CONTROLS[id].text
		action.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		controls_grid.add_child(action)
	if settings_box:
		settings_box.reset_size()


func _talk_open() -> bool:
	return talk_card != null and talk_card.visible


## #1787 discipline: the drawer keeps its open state; it shows only while nothing modal covers it.
func _sync_settings() -> void:
	if settings_box != null:
		settings_box.visible = settings_open and not _world_open() and not _talk_open()
		_place_settings()


func toggle_settings() -> void:
	if _world_open() or _talk_open():
		return
	settings_open = not settings_open
	if settings_open:
		citizen_open = false
		_sync_citizen()
	_sync_settings()
	_update_tags()
	if settings_open:
		scale_buttons[TEXT_SCALES.find(text_scale)].grab_focus()
	else:
		settings_button.grab_focus()


func _mark_scale() -> void:
	for i in scale_buttons.size():
		var b: Button = scale_buttons[i]
		var active: bool = TEXT_SCALES[i] == text_scale
		b.text = ("✓ %d%%" % TEXT_SCALES[i]) if active else "%d%%" % TEXT_SCALES[i]
		b.accessibility_name = "Text size %d%%%s" % [TEXT_SCALES[i], ", selected" if active else ""]
		var st: StyleBoxFlat = (b.get_theme_stylebox("normal") as StyleBoxFlat).duplicate()
		st.bg_color = Color("#1d3642") if active else HINT_BG
		st.set_border_width_all(3 if active else 1)
		b.add_theme_stylebox_override("normal", st)
		b.add_theme_stylebox_override("hover", st)


## Top right, left of World (M); the drawer sits under the buttons, right-aligned.
func _place_settings() -> void:
	if settings_button == null:
		return
	var bs := settings_button.get_combined_minimum_size()
	settings_button.size = bs
	settings_button.position = Vector2(world_button.position.x - 8.0 - bs.x, 12.0)
	if settings_box.visible:
		var ss := settings_box.get_combined_minimum_size()
		settings_box.size = ss
		var view := get_viewport().get_visible_rect().size
		settings_box.position = Vector2(view.x - 12.0 - ss.x, 12.0 + maxf(bs.y, world_button.size.y) + 8.0)


## Live text scale: fonts, wraps and layout of every HUD panel, the drawer included.
func set_text_scale(scale: int) -> void:
	if not TEXT_SCALES.has(scale):
		return
	text_scale = scale
	ProjectSettings.set_setting("harimu/accessibility/text_scale", scale)
	if settings_path != "":
		var cfg := ConfigFile.new()
		cfg.set_value("accessibility", "text_scale", scale)
		# A failed save keeps the choice for this session only.
		cfg.save(settings_path)
	hud_font_size = roundi(BASE_FONT * scale / 100.0)
	for layer in get_children():
		if layer is CanvasLayer:
			_scale_fonts(layer)
	ticker_box.custom_minimum_size.x = ticker_text_width() + 24.0
	_show_ticker_item()
	_on_presence(last_presence)
	_on_nation(last_nation)
	_on_summary(summary.summary)
	if _world_open():
		toggle_world_overview()
		toggle_world_overview()
	_render_citizen()
	_render_settings()
	_mark_scale()
	settings_box.custom_minimum_size.x = 0
	for box in [place_panel, ticker_box, presence_box, nation_box, summary_box, settings_box, world_button, settings_button]:
		(box as Control).reset_size()
	_update_tags()
	_sync_settings()
	_place_nation()
	_place_presence()
	_place_summary()
	_place_world()
	_place_settings()


static func read_text_scale(path: String) -> int:
	if path == "" or not FileAccess.file_exists(path):
		return 100
	var cfg := ConfigFile.new()
	if cfg.load(path) != OK:
		return 100
	var value: Variant = cfg.get_value("accessibility", "text_scale", 100)
	return value if typeof(value) == TYPE_INT and TEXT_SCALES.has(value) else 100


## --text-scale applies to this launch only and does not rewrite the saved choice.
static func launch_text_scale(args: Dictionary, path: String) -> int:
	if not args.has("text-scale") and path != "":
		return read_text_scale(path)
	var scale := int(args.get("text-scale", ProjectSettings.get_setting("harimu/accessibility/text_scale", 100)))
	return scale if TEXT_SCALES.has(scale) else 100


func _scale_fonts(node: Node) -> void:
	if node is Label or node is Button:
		var size := roundi(11.0 * text_scale / 100.0) if node.name == "TalkAIBadgeText" else roundi(hud_font_size * (1.25 if node.name == "TalkName" else 1.15 if node.name == "TickerTitle" else 1.0))
		node.add_theme_font_size_override("font_size", size)
	for c in node.get_children():
		_scale_fonts(c)


## Intel reads finish after load: redraw the open World Intel tab when either read settles.
func _refresh_intel_tab() -> void:
	var now: Array = [overview.intel_state.unrest, overview.intel_state.resources]
	if now != intel_seen:
		intel_seen = now
		if _world_open() and intel_tab:
			show_overview_tab(1, true)
	var army_now: Array = [overview.army_state.positions, overview.army_state.battles, overview.army_state.congregations]
	if army_now != army_seen:
		army_seen = army_now
		if _world_open() and army_tab:
			show_overview_tab(2, true)
	var land_now: Array = [overview.land_state.ownership, overview.land_state.jobs]
	if land_now != land_seen:
		land_seen = land_now
		if _world_open() and land_tab:
			show_overview_tab(3, true)


static func citizen_gate(live: bool, offline: bool, protocol: String, signed_in: bool) -> String:
	if not signed_in:
		return "signed out"
	if not live or offline:
		return "offline"
	return "" if protocol == WorldSource.PROTOCOL_VERSION else "unavailable"


func start_citizen(live: bool, offline: bool, protocol: String, signed_in: bool) -> void:
	var why := citizen_gate(live, offline, protocol, signed_in)
	if why == "signed out":
		citizen_enabled = false
		citizen_open = false
		citizen_lines = []
		_sync_citizen()
		return
	citizen_enabled = true
	if why != "":
		citizen_lines = ["Citizen profile unavailable offline" if why == "offline" else "Citizen profile unavailable"]
	elif citizen_reads == 0:
		citizen_lines = ["Loading citizen profile…"]
		_read_citizen()
	_render_citizen()
	_sync_citizen()


func _read_citizen() -> void:
	var request: Node = overview.transport.call(self) if overview.transport.is_valid() else HTTPRequest.new()
	request.timeout = source.timeout
	add_child(request)
	citizen_reads += 1
	if request.request(source.base_url + "/api/citizen", PackedStringArray(["Harimu-Protocol: 1", "Accept: application/json"])) != OK:
		request.queue_free()
		citizen_lines = ["Citizen profile unavailable"]
		_render_citizen()
		return
	var answer: Array = await request.request_completed
	request.queue_free()
	if not citizen_enabled:
		return
	if answer[0] == HTTPRequest.RESULT_SUCCESS and answer[1] == 401:
		citizen_lines = ["Citizen profile unavailable: sign in required"]
	elif answer[0] != HTTPRequest.RESULT_SUCCESS or answer[1] != 200:
		citizen_lines = ["Citizen profile unavailable"]
	else:
		var json := JSON.new()
		var parsed: Variant = json.data if json.parse((answer[3] as PackedByteArray).get_string_from_utf8()) == OK else null
		citizen_lines = citizen_profile_lines(parsed)
	_render_citizen()


## Core fields of the profile object in protocol/schemas/v1/http/citizen.json. Missing or null values are named as such.
func citizen_profile_lines(d: Variant) -> Array:
	var bad := ["Citizen profile unavailable"]
	if typeof(d) != TYPE_DICTIONARY or not d.has("profile"):
		return bad
	var p: Variant = d.profile
	if p == null:
		return ["No citizen profile yet"]
	if typeof(p) != TYPE_DICTIONARY:
		return bad
	var c: Variant = p.get("citizenship")
	if c != null and typeof(c) != TYPE_DICTIONARY:
		return bad
	var out: Array = []
	for f in [["Name", p, "displayName", "text"], ["Nation", p, "nationId", "text"], ["Capacity", p, "capacity", "int"], ["Influence", p, "influence", "int"], ["Standing", p, "standing", "text"], ["Water security", p, "waterSecurity", "pct"], ["Ward stability", p, "wardStability", "pct"], ["Enrolled", c if c != null else {}, "enrolledAt", "text"], ["Changes left", c if c != null else {}, "changesRemaining", "int"]]:
		var v: Variant = f[1].get(f[2])
		var text := "Not provided"
		if v != null:
			if f[3] == "text":
				if typeof(v) != TYPE_STRING:
					return bad
				if not (v as String).strip_edges().is_empty():
					text = overview._nation_name(v) if f[2] == "nationId" else v
					if f[2] == "enrolledAt":
						var iso := RegEx.create_from_string(r"^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$")
						if iso.search(text) != null:
							text = text.left(10)
			else:
				if typeof(v) not in [TYPE_INT, TYPE_FLOAT] or not is_finite(float(v)) or float(v) != floorf(float(v)):
					return bad
				if (f[3] == "pct" and (float(v) < 0 or float(v) > 100)) or (f[2] == "changesRemaining" and float(v) < 0):
					return bad
				text = str(int(v)) + ("%" if f[3] == "pct" else "")
		out.append("%s: %s" % [f[0], text])
	return out


func _build_citizen(layer: Node, font_size: int) -> void:
	citizen_button = _switch_button("CitizenButton", "Profile (P)", "Citizen profile (P)", font_size)
	citizen_button.pressed.connect(toggle_citizen)
	citizen_button.visible = false
	layer.add_child(citizen_button)
	citizen_box = ticker_box.duplicate() as PanelContainer
	citizen_box.name = "CitizenProfile"
	for child in citizen_box.get_children():
		citizen_box.remove_child(child)
		child.free()
	citizen_box.mouse_filter = Control.MOUSE_FILTER_STOP
	citizen_box.add_theme_stylebox_override("panel", settings_box.get_theme_stylebox("panel"))
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 4)
	citizen_box.add_child(column)
	var title := _ticker_label("CitizenTitle", TICKER_META, font_size)
	title.text = "Citizen profile"
	column.add_child(title)
	citizen_label = _ticker_label("CitizenText", HINT_FG, font_size)
	citizen_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	column.add_child(citizen_label)
	citizen_close = _switch_button("CitizenClose", "Close (Esc)", "Close citizen profile (Esc)", font_size)
	citizen_close.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	citizen_close.pressed.connect(toggle_citizen)
	column.add_child(citizen_close)
	citizen_box.accessibility_name = "Citizen profile"
	citizen_box.visible = false
	layer.add_child(citizen_box)


func _render_citizen() -> void:
	if citizen_box == null:
		return
	var font := citizen_label.get_theme_font("font")
	var fs := citizen_label.get_theme_font_size("font_size")
	var limit := 230.0 * text_scale / 100.0
	var shown: Array = []
	var widest := 0.0
	for l: String in citizen_lines:
		var line := l
		if citizen_lines.size() > 1 and font.get_string_size(line, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x > limit:
			while not line.is_empty() and font.get_string_size(line + "…", HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x > limit:
				line = line.left(line.length() - 1)
			line += "…"
		shown.append(line)
		widest = maxf(widest, font.get_string_size(line, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x)
	citizen_label.text = "\n".join(shown)
	citizen_label.custom_minimum_size.x = minf(ceilf(widest) + 2.0, limit)
	citizen_box.custom_minimum_size.x = 0
	citizen_box.accessibility_name = "Citizen profile: " + ", ".join(citizen_lines)
	citizen_box.reset_size()
	_place_citizen()


## #1787 discipline: keep the open state, and show the panel only while nothing covers it.
func _sync_citizen() -> void:
	if citizen_box == null:
		return
	citizen_button.visible = citizen_enabled and not _world_open()
	citizen_box.visible = citizen_enabled and citizen_open and not _world_open() and not _talk_open()
	if controls_grid != null and controls_shown != available_controls():
		_render_controls()
		_place_settings()
	_place_citizen()
	_update_tags()


func toggle_citizen() -> void:
	if not citizen_enabled or _world_open() or _talk_open():
		return
	citizen_open = not citizen_open
	if citizen_open:
		settings_open = false
		_sync_settings()
	_sync_citizen()
	if citizen_open:
		citizen_close.grab_focus()
	else:
		citizen_button.grab_focus()


func _place_citizen() -> void:
	if citizen_button == null or not citizen_enabled:
		return
	var bs := citizen_button.get_combined_minimum_size()
	citizen_button.size = bs
	citizen_button.position = Vector2(settings_button.position.x - 8.0 - bs.x, 12.0)
	if citizen_box.visible:
		var cs := citizen_box.get_combined_minimum_size()
		citizen_box.size = cs
		var view := get_viewport().get_visible_rect().size
		citizen_box.position = Vector2(view.x - 12.0 - cs.x, 12.0 + maxf(bs.y, world_button.size.y) + 8.0)
