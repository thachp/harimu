## #1729. The only place the client gets world data.
## Live (off by default, world/live): on scene load, GET <base_url>/api/version with `Harimu-Protocol: 1`, then one
## GET <base_url>/api/world only if the version response carries `Harimu-Protocol: 1` and its features map has "world-read-pure": true.
## Offline fallback: the checked-in fixture (one capture of GET /api/world, wrapped as protocol messages).
## Messages use the harimu-docs#42 §7.2 envelope `{ v, type, topic, seq, at, data }` (Architect ruling on #1750).
## The checked-in fixture is still in the spike's placeholder shape and is adapted on load.
## The scene calls load_live(host), snapshot(), nation(), events(), poll(), is_offline() and status_text().
## The version response's Harimu-Protocol header and features map are kept (version_protocol, version_features) for the realtime
## gate in WorldFeed, which needs "realtimeWorld": true in the same map.
class_name WorldSource
extends RefCounted

signal loaded

const FIXTURE := "res://fixtures/world-visitor.json"
## Message types this client understands, and the highest protocol major (`v`) it supports.
const KNOWN := ["world.snapshot", "world.headline"]
const SUPPORTED_MAJOR := 1
## §7.2 topic for world data: "world" (world clock tick, global changes).
const WORLD_TOPIC := "world"
const WORLD_PATH := "/api/world"
const VERSION_PATH := "/api/version"
## The server feature that says GET /api/world is a pure read (does not advance the clock). Listed in GET /api/version `features`.
const PURE_READ_FEATURE := "world-read-pure"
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
## Fixture messages that were in the placeholder shape and were adapted on load.
var adapted := 0
## "fixture" until a live read succeeds; then "live".
var origin := "fixture"
var fallback_reason := ""
## load_live calls (at most one runs), and requests actually sent to /api/world (at most one).
var requests := 0
var world_requests := 0
var version_requests := 0
var _settled := false
## From the GET /api/version response: its Harimu-Protocol header ("" if none) and its features value (null if none or bad JSON).
var version_protocol := ""
var version_features: Variant = null
## The GET /api/version JSON body ({} if none or bad JSON): sha, builtAt, and protocol/features while the header flag is on.
var version_body: Dictionary = {}
var base_url := DEFAULT_BASE_URL
var timeout := DEFAULT_TIMEOUT
var _request: Node
## Test seam: a Callable(host) -> HTTPRequest. Empty means a real HTTPRequest. Tests pass a stub, so no network.
var transport := Callable()
## Shared by the public reads of this scene: parsed HTTP errors and per-URL refetch waits.
var http_errors: RefCounted = load("res://scripts/http_errors.gd").new()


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


## Live load, only when world/live is on (default off). First GET /api/version with `Harimu-Protocol: 1`;
## GET /api/world follows only if that response carries `Harimu-Protocol: 1` and its features map has "world-read-pure": true.
## Otherwise the fixture stays. Never repeated by a timer: there is no polling loop.
func load_live(host: Node) -> void:
	if requests > 0:
		return
	requests += 1
	if not bool(setting("live", false)):
		_fallback("live reads are off (world/live=false)")
		return
	await _send(host, VERSION_PATH, _on_version)
	# Returns only once the outcome (live or fallback) is settled.
	if not _settled:
		await loaded


func _send(host: Node, path: String, handler: Callable) -> void:
	if http_errors.blocked(base_url + path):
		_fallback("%s waiting before refetch" % path)
		return
	_request = transport.call(host) if transport.is_valid() else HTTPRequest.new()
	_request.timeout = timeout
	_request.request_completed.connect(handler)
	host.add_child(_request)
	# HTTPRequest only works inside the tree. A host still setting up its children takes the request deferred.
	if not _request.is_inside_tree():
		await get_tree_ready(host)
	if path == VERSION_PATH:
		version_requests += 1
	else:
		world_requests += 1
	var error: int = _request.request(base_url + path, PackedStringArray([PROTOCOL_HEADER + ": " + PROTOCOL_VERSION, "Accept: application/json"]))
	if error != OK:
		if is_instance_valid(_request):
			_request.queue_free()
		_fallback("%s request error %d" % [path, error])


func get_tree_ready(host: Node) -> void:
	if _request.get_parent() == null:
		host.add_child.call_deferred(_request)
	if is_instance_valid(_request) and not _request.is_inside_tree():
		await _request.tree_entered


## Why the version response does not allow a world read, or "" when it does.
static func version_refusal(result: int, code: int, headers: PackedStringArray, body: PackedByteArray) -> String:
	if result != HTTPRequest.RESULT_SUCCESS:
		return "version request failed (result %d)" % result
	if code != 200:
		return "version HTTP %d" % code
	if response_protocol(headers) != PROTOCOL_VERSION:
		return "version response has no Harimu-Protocol: 1 header"
	var parsed: Variant = JSON.parse_string(body.get_string_from_utf8())
	if typeof(parsed) != TYPE_DICTIONARY:
		return "version bad JSON"
	if not has_pure_read(parsed.get("features")):
		return "version features lack world-read-pure"
	return ""


## `features` is the server's map of names to booleans (#1749, lib/protocol-header.ts protocolFeatures).
## Only a map with "world-read-pure" set to the boolean true allows a live read. A list, a string, a number, null,
## a missing key, or a truthy non-boolean value ("true", 1) does not.
static func has_pure_read(features: Variant) -> bool:
	return has_feature(features, PURE_READ_FEATURE)


## The map-bool rule for any feature key: true only for a map whose key is the boolean true.
static func has_feature(features: Variant, key: String) -> bool:
	if typeof(features) != TYPE_DICTIONARY:
		return false
	# Check the type before comparing: "true", 1 or an object would raise a SCRIPT ERROR in `== true` (QA3 nit 1 on #1759).
	var value: Variant = features.get(key, false)
	return typeof(value) == TYPE_BOOL and value


func _on_version(result: int, code: int, headers: PackedStringArray, body: PackedByteArray) -> void:
	http_errors.record(base_url + VERSION_PATH, result, code, headers, body)
	var host: Node = _request.get_parent() if is_instance_valid(_request) else null
	if is_instance_valid(_request):
		_request.queue_free()
	if result == HTTPRequest.RESULT_SUCCESS and code == 200:
		version_protocol = response_protocol(headers)
		var parsed: Variant = JSON.parse_string(body.get_string_from_utf8())
		version_features = parsed.get("features") if typeof(parsed) == TYPE_DICTIONARY else null
		version_body = parsed if typeof(parsed) == TYPE_DICTIONARY else {}
	var refusal := version_refusal(result, code, headers, body)
	if refusal != "" or host == null:
		_fallback(refusal if refusal != "" else "no host for the world read")
		return
	await _send(host, WORLD_PATH, _on_completed)


func _on_completed(result: int, code: int, headers: PackedStringArray, body: PackedByteArray) -> void:
	http_errors.record(base_url + WORLD_PATH, result, code, headers, body)
	if is_instance_valid(_request):
		_request.queue_free()
	if result != HTTPRequest.RESULT_SUCCESS:
		_fallback("request failed (result %d)" % result)
		return
	var version := response_protocol(headers)
	# Once live is enabled, a missing Harimu-Protocol header is no longer accepted.
	if code == 426 or version != PROTOCOL_VERSION:
		_fallback("missing or unsupported protocol version %s (HTTP %d)" % [version if version != "" else "none", code])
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
	origin = "live"
	fallback_reason = ""
	_settled = true
	loaded.emit()


## The `Harimu-Protocol` response header, trimmed, or "" when the server does not send one (GRAY 133 off).
static func response_protocol(headers: PackedStringArray) -> String:
	for line in headers:
		var at := line.find(":")
		if at > 0 and line.left(at).strip_edges().to_lower() == PROTOCOL_HEADER.to_lower():
			return line.substr(at + 1).strip_edges()
	return ""


## Maps a raw GET /api/world body into §7.2 envelopes: one world.snapshot v1 plus world.headline v1 events.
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
	# §7.2 envelope. seq starts at 1 and the snapshot is seq 1 (Architect ruling on #1727); headlines follow from 2.
	var snapshot := {"v": 1.0, "type": "world.snapshot", "topic": WORLD_TOPIC, "seq": 1.0, "at": at, "data": {"clock": kept_clock, "nations": nations}}
	var events: Array = []
	var rows: Variant = world.get("worldEvents", [])
	if typeof(rows) == TYPE_ARRAY:
		for row in rows:
			if typeof(row) == TYPE_DICTIONARY:
				events.append({"v": 1.0, "type": "world.headline", "topic": WORLD_TOPIC, "seq": float(events.size() + 2), "at": at, "data": row})
	return {"snapshot": snapshot, "events": events}


func _fallback(reason: String) -> void:
	fallback_reason = reason
	origin = "fixture"
	_settled = true
	loaded.emit()


## Adapts one stored message to the §7.2 envelope `{ v, type, topic, seq, at, data }`.
## Accepts the §7.2 shape as is, and the spike's placeholder `{ type, version, seq, at, payload }` (#1747 fixture),
## where `version` becomes `v`, `payload` becomes `data`, and `seq` moves up by one: the placeholder numbered the snapshot 0,
## and Architect's ruling on #1727 (issuecomment-7780007164) makes the snapshot seq 1, with headlines from 2. Returns {} if it is neither.
static func to_envelope(message: Variant) -> Dictionary:
	if typeof(message) != TYPE_DICTIONARY or typeof(message.get("type")) != TYPE_STRING:
		return {}
	var out := {"type": message.type, "seq": message.get("seq", 0), "at": message.get("at", 0)}
	if message.has("v") and message.has("data"):
		out["v"] = message.v
		out["data"] = message.data
		if message.has("topic"):
			out["topic"] = message.topic
		return out
	if message.has("version") and message.has("payload"):
		out["v"] = message.version
		out["data"] = message.payload
		out["seq"] = float(message.get("seq", 0)) + 1.0
		out["topic"] = WORLD_TOPIC
		out["_placeholder"] = true
		return out
	return {}


## #1750 skip-unknown rule: an unknown type, or a `v` above the supported major, is skipped and never guessed at.
## A message that is not an envelope at all is skipped as malformed.
func _accept(message: Variant) -> void:
	var envelope := to_envelope(message)
	if envelope.is_empty():
		skipped.append({"message": message, "reason": "malformed"})
		return
	if envelope.has("_placeholder"):
		envelope.erase("_placeholder")
		adapted += 1
	var major := float(envelope.v) if typeof(envelope.v) in [TYPE_FLOAT, TYPE_INT] else -1.0
	if major > SUPPORTED_MAJOR or major < 1.0:
		skipped.append({"message": envelope, "reason": "newer_major" if major > SUPPORTED_MAJOR else "malformed"})
		return
	if not KNOWN.has(envelope.type):
		skipped.append({"message": envelope, "reason": "unknown_type"})
		return
	if envelope.type == "world.snapshot":
		_snapshot = envelope
	else:
		_events.append(envelope)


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
	for item in _snapshot.get("data", {}).get("nations", []):
		if item.get("id") == id:
			return item
	return {}


## Realtime hook. Nothing is queued until a socket client replaces this file.
func poll() -> Array:
	return []
