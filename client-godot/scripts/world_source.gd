## #1729. The only place the client gets world data.
## Live: one GET <base_url>/api/world with the request header `Harimu-Protocol: 1` (#1744), on scene load only.
## Safe to read only while the server's GRAY 132 (HARIMU_SCHEDULED_WORLD_TICK_ENABLED, #1742) is on; then reads do not advance the clock.
## Offline fallback: the checked-in fixture (one capture of GET /api/world, wrapped as protocol messages).
## SDE4's protocol envelope is adopted later, once it lands; until then this file maps /api/world into the fixture's shape.
## The scene calls load_live(host), snapshot(), nation(), events(), poll(), is_offline() and status_text().
class_name WorldSource
extends RefCounted

signal loaded

const FIXTURE := "res://fixtures/world-visitor.json"
## Message types and the highest version this client understands.
const KNOWN := {"world.snapshot": 1, "world.headline": 1}
const WORLD_PATH := "/api/world"
const PROTOCOL_HEADER := "Harimu-Protocol"
const PROTOCOL_VERSION := "1"
const DEFAULT_BASE_URL := "https://preview.harimu.com"
const DEFAULT_TIMEOUT := 8.0
## The nation fields the snapshot keeps, in the fixture's order.
const NATION_FIELDS := ["id", "name", "shortName", "capital", "population", "populationBand", "color", "softColor", "motto", "government"]
const CLOCK_FIELDS := ["gameDay", "nowSeconds", "latestTick", "cadenceSeconds", "compression"]

var _snapshot: Dictionary = {}
var _events: Array = []
var _source: Dictionary = {}
var skipped: Array = []
## "fixture" until a live read succeeds; then "live".
var origin := "fixture"
var fallback_reason := ""
var requests := 0
var base_url := DEFAULT_BASE_URL
var timeout := DEFAULT_TIMEOUT
var _request: Node
## Test seam: a Callable(host) -> HTTPRequest. Empty means a real HTTPRequest. Tests pass a stub, so no network.
var transport := Callable()


static func setting(key: String, fallback: Variant) -> Variant:
	return ProjectSettings.get_setting("harimu/world/" + key, fallback)


static func from_fixture(path := FIXTURE) -> WorldSource:
	var source := WorldSource.new()
	source.base_url = str(setting("base_url", DEFAULT_BASE_URL)).trim_suffix("/")
	source.timeout = float(setting("timeout_seconds", DEFAULT_TIMEOUT))
	var data: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
	if typeof(data) != TYPE_DICTIONARY:
		push_error("WorldSource: cannot read %s" % path)
		return source
	source._source = data.get("source", {})
	source._accept(data.get("snapshot", {}))
	for message in data.get("events", []):
		source._accept(message)
	return source


## One read. Never repeated by a timer: there is no polling loop.
func load_live(host: Node) -> void:
	if requests > 0:
		return
	requests += 1
	_request = transport.call(host) if transport.is_valid() else HTTPRequest.new()
	_request.timeout = timeout
	host.add_child(_request)
	_request.request_completed.connect(_on_completed)
	# HTTPRequest only works inside the tree; a host added this frame may not be yet.
	if not _request.is_inside_tree():
		await _request.tree_entered
	var error: int = _request.request(base_url + WORLD_PATH, PackedStringArray([PROTOCOL_HEADER + ": " + PROTOCOL_VERSION, "Accept: application/json"]))
	if error != OK:
		_fallback("request error %d" % error)


func _on_completed(result: int, code: int, headers: PackedStringArray, body: PackedByteArray) -> void:
	if is_instance_valid(_request):
		_request.queue_free()
	if result != HTTPRequest.RESULT_SUCCESS:
		_fallback("request failed (result %d)" % result)
		return
	var version := response_protocol(headers)
	if code == 426 or (version != "" and version != PROTOCOL_VERSION):
		_fallback("unsupported protocol version %s (HTTP %d)" % [version if version != "" else "?", code])
		return
	if code != 200:
		_fallback("HTTP %d" % code)
		return
	var world: Variant = JSON.parse_string(body.get_string_from_utf8())
	var mapped := map_world(world)
	if mapped.is_empty():
		_fallback("bad JSON")
		return
	_snapshot = mapped.snapshot
	_events = mapped.events
	skipped = []
	origin = "live"
	fallback_reason = ""
	loaded.emit()


## The `Harimu-Protocol` response header, trimmed, or "" when the server does not send one (GRAY 133 off).
static func response_protocol(headers: PackedStringArray) -> String:
	for line in headers:
		var at := line.find(":")
		if at > 0 and line.left(at).strip_edges().to_lower() == PROTOCOL_HEADER.to_lower():
			return line.substr(at + 1).strip_edges()
	return ""


## Maps a raw GET /api/world body into the fixture's messages: one world.snapshot v1 plus world.headline v1 events.
## Returns {} when the body is not the expected shape.
static func map_world(world: Variant) -> Dictionary:
	if typeof(world) != TYPE_DICTIONARY or typeof(world.get("nations")) != TYPE_ARRAY:
		return {}
	var simulation: Variant = world.get("simulation")
	if typeof(simulation) != TYPE_DICTIONARY or typeof(simulation.get("clock")) != TYPE_DICTIONARY:
		return {}
	var clock: Dictionary = simulation.clock
	if not clock.has("nowSeconds") or not clock.has("gameDay"):
		return {}
	var nations: Array = []
	for nation in world.nations:
		if typeof(nation) != TYPE_DICTIONARY or not nation.has("id"):
			return {}
		var kept := {}
		for field in NATION_FIELDS:
			if nation.has(field):
				kept[field] = nation[field]
		nations.append(kept)
	var kept_clock := {}
	for field in CLOCK_FIELDS:
		if clock.has(field):
			kept_clock[field] = clock[field]
	var at := float(clock.nowSeconds)  # JSON numbers are floats; keeps the live snapshot equal to the fixture
	var snapshot := {"type": "world.snapshot", "version": 1.0, "seq": 0.0, "at": at, "payload": {"clock": kept_clock, "nations": nations}}
	var events: Array = []
	var rows: Variant = world.get("worldEvents", [])
	if typeof(rows) == TYPE_ARRAY:
		for row in rows:
			if typeof(row) == TYPE_DICTIONARY:
				events.append({"type": "world.headline", "version": 1.0, "seq": float(events.size() + 1), "at": at, "payload": row})
	return {"snapshot": snapshot, "events": events}


func _fallback(reason: String) -> void:
	fallback_reason = reason
	origin = "fixture"
	loaded.emit()


## Applies one protocol message. Unknown types or newer versions are kept aside, never guessed at.
func _accept(message: Dictionary) -> void:
	var kind: String = message.get("type", "")
	var version := int(message.get("version", 0))
	if not KNOWN.has(kind) or version < 1 or version > KNOWN[kind]:
		skipped.append(message)
		return
	if kind == "world.snapshot":
		_snapshot = message
	else:
		_events.append(message)


func is_fixture() -> bool:
	return origin == "fixture"


func is_offline() -> bool:
	return origin != "live"


func captured_at() -> String:
	return _source.get("capturedAt", "")


## The visitor-visible source line in the place panel.
func status_text() -> String:
	if origin == "live":
		return "Visitor · live"
	return "Visitor · offline snapshot %s" % captured_at().left(10)


func snapshot() -> Dictionary:
	return _snapshot


func events() -> Array:
	return _events


func nation(id: String) -> Dictionary:
	for item in _snapshot.get("payload", {}).get("nations", []):
		if item.get("id") == id:
			return item
	return {}


## Realtime hook. Nothing is queued until a socket client replaces this file.
func poll() -> Array:
	return []
