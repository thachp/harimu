## #1729 World Overview overlay data. Fixture: fixtures/world-snapshot.json (preview GET /api/world/snapshot capture).
## Live read only when world/live=true, not offline/shot/bench, Harimu-Protocol: 1, and features.worldSnapshot === true.
class_name WorldOverview
extends RefCounted

const FIXTURE := "res://fixtures/world-snapshot.json"
const PATH := "/api/world/snapshot"

var data: Dictionary = {}
var live_ok := false
var reads := 0
var transport := Callable()


static func from_fixture() -> WorldOverview:
	var w := WorldOverview.new()
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(FIXTURE))
	if valid(parsed):
		w.data = parsed
	return w


static func valid(d: Variant) -> bool:
	return typeof(d) == TYPE_DICTIONARY and typeof(d.get("nations")) == TYPE_ARRAY


static func gate(live: bool, offline: bool, protocol: String, features: Variant) -> String:
	if not live:
		return "overview fixture (world/live=false)"
	if offline:
		return "overview fixture (offline, shot or bench)"
	if protocol != WorldSource.PROTOCOL_VERSION:
		return "overview fixture (version response has no Harimu-Protocol: 1 header)"
	if not WorldSource.has_feature(features, "worldSnapshot"):
		return "overview fixture (features lack worldSnapshot: true)"
	return ""


func load_live(host: Node, source: WorldSource, gate_reason: String) -> void:
	if gate_reason != "":
		return
	var request: Node = transport.call(host) if transport.is_valid() else HTTPRequest.new()
	request.timeout = source.timeout
	host.add_child(request)
	reads += 1
	if request.request(source.base_url + PATH, PackedStringArray(["Harimu-Protocol: 1", "Accept: application/json"])) != OK:
		request.queue_free()
		return
	var answer: Array = await request.request_completed
	request.queue_free()
	var parsed: Variant = JSON.parse_string((answer[3] as PackedByteArray).get_string_from_utf8()) if answer[0] == HTTPRequest.RESULT_SUCCESS and answer[1] == 200 else null
	if valid(parsed):
		data = parsed
		live_ok = true


## Overlay sections: nations with capitals, then wars and treaties exactly as the snapshot lists them.
func lines() -> Dictionary:
	var names := {}
	var nations: Array = []
	for n in data.get("nations", []):
		if typeof(n) == TYPE_DICTIONARY:
			names[str(n.get("id", ""))] = str(n.get("name", n.get("id", "")))
			nations.append({"id": str(n.get("id", "")), "text": "%s · %s" % [str(n.get("name", "")), str(n.get("capital", ""))]})
	var wars: Array = []
	for w in data.get("wars", []) if typeof(data.get("wars")) == TYPE_ARRAY else []:
		if typeof(w) == TYPE_DICTIONARY:
			wars.append("%s vs %s · %s" % [names.get(str(w.get("attacker", "")), str(w.get("attacker", ""))), names.get(str(w.get("defender", "")), str(w.get("defender", ""))), str(w.get("status", ""))])
	var treaties: Array = []
	for t in data.get("treaties", []) if typeof(data.get("treaties")) == TYPE_ARRAY else []:
		if typeof(t) == TYPE_DICTIONARY and typeof(t.get("nations")) == TYPE_ARRAY:
			var pair: Array = t.nations.map(func(id): return str(names.get(str(id), str(id))))
			treaties.append("%s · %s" % [str(t.get("kind", "")).capitalize(), " and ".join(pair)])
	return {"nations": nations, "wars": wars, "treaties": treaties}
