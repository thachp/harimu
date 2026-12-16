## #1729. The only place the client gets world data. Today it reads the checked-in fixture
## (one capture of GET /api/world, wrapped as protocol messages). A P1 client replaces this file:
## WebSocket to the city/region Durable Object for realtime messages, HTTPS for commands.
## The scene only calls snapshot(), nation(), events() and poll().
class_name WorldSource
extends RefCounted

const FIXTURE := "res://fixtures/world-visitor.json"
## Message types and the highest version this client understands.
const KNOWN := {"world.snapshot": 1, "world.headline": 1}

var _snapshot: Dictionary = {}
var _events: Array = []
var _source: Dictionary = {}
var skipped: Array = []


static func from_fixture(path := FIXTURE) -> WorldSource:
	var source := WorldSource.new()
	var text := FileAccess.get_file_as_string(path)
	var data: Variant = JSON.parse_string(text)
	if typeof(data) != TYPE_DICTIONARY:
		push_error("WorldSource: cannot read %s" % path)
		return source
	source._source = data.get("source", {})
	source._accept(data.get("snapshot", {}))
	for message in data.get("events", []):
		source._accept(message)
	return source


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
	return not _source.is_empty()


func captured_at() -> String:
	return _source.get("capturedAt", "")


func snapshot() -> Dictionary:
	return _snapshot


func events() -> Array:
	return _events


func nation(id: String) -> Dictionary:
	for item in _snapshot.get("payload", {}).get("nations", []):
		if item.get("id") == id:
			return item
	return {}


## Realtime hook. The fixture never changes, so there is nothing new; a socket client returns queued messages.
func poll() -> Array:
	return []
