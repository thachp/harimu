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
	var url: String = source.base_url + PATH
	var retry: RefCounted = source.http_errors
	if retry.blocked(url):
		return
	var request: Node = transport.call(host) if transport.is_valid() else HTTPRequest.new()
	request.timeout = source.timeout
	host.add_child(request)
	reads += 1
	if request.request(url, PackedStringArray(["Harimu-Protocol: 1", "Accept: application/json"])) != OK:
		request.queue_free()
		return
	var answer: Array = await request.request_completed
	request.queue_free()
	retry.record(url, answer[0], answer[1], answer[2], answer[3])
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


## #1729 World Intel tab: GET /api/world/unrest and GET /api/world/resources (HARIMU_MAP_OVERLAYS_ENABLED, features.mapOverlays).
## Public reads, no query params. Each is read independently; a failed read leaves that part unavailable.
const INTEL_PATHS := {"unrest": "/api/world/unrest", "resources": "/api/world/resources"}
## Each: {} until read, then the body; state "" (not read), "live", or "unavailable".
var intel := {"unrest": {}, "resources": {}}
var intel_state := {"unrest": "", "resources": ""}
var intel_reads := 0
var intel_gate := "offline"


static func intel_gate_reason(live: bool, offline: bool, protocol: String, features: Variant) -> String:
	if not live or offline:
		return "offline"
	if protocol != WorldSource.PROTOCOL_VERSION or not WorldSource.has_feature(features, "mapOverlays"):
		return "unavailable"
	return ""


static func valid_intel(kind: String, d: Variant) -> bool:
	if typeof(d) != TYPE_DICTIONARY or typeof(d.get("cells")) != TYPE_ARRAY:
		return false
	if kind == "unrest":
		return typeof(d.get("nations")) == TYPE_ARRAY and typeof(d.get("unpublished")) == TYPE_ARRAY
	return typeof(d.get("totals")) == TYPE_ARRAY


func load_intel(host: Node, source: WorldSource, gate_reason: String) -> void:
	intel_gate = gate_reason
	if gate_reason != "":
		return
	for kind in INTEL_PATHS:
		_read_intel(host, source, kind)


func _read_intel(host: Node, source: WorldSource, kind: String) -> void:
	var url: String = source.base_url + INTEL_PATHS[kind]
	var retry: RefCounted = source.http_errors
	if retry.blocked(url):
		return
	var request: Node = transport.call(host) if transport.is_valid() else HTTPRequest.new()
	request.timeout = source.timeout
	host.add_child(request)
	intel_reads += 1
	if request.request(url, PackedStringArray(["Harimu-Protocol: 1", "Accept: application/json"])) != OK:
		request.queue_free()
		intel_state[kind] = "unavailable"
		return
	var answer: Array = await request.request_completed
	request.queue_free()
	retry.record(url, answer[0], answer[1], answer[2], answer[3])
	var parsed: Variant = JSON.parse_string((answer[3] as PackedByteArray).get_string_from_utf8()) if answer[0] == HTTPRequest.RESULT_SUCCESS and answer[1] == 200 else null
	if valid_intel(kind, parsed):
		intel[kind] = parsed
		intel_state[kind] = "live"
	else:
		intel_state[kind] = "unavailable"


func _nation_name(id: String) -> String:
	for n in data.get("nations", []):
		if typeof(n) == TYPE_DICTIONARY and str(n.get("id", "")) == id:
			return str(n.get("name", id))
	return id


## World Intel lines: [text, is_heading]. Truthful fallback text when not live.
func intel_lines() -> Array:
	var out: Array = [["Unrest by nation", true]]
	if intel_state.unrest == "live":
		var u: Dictionary = intel.unrest
		for n in u.nations:
			if typeof(n) == TYPE_DICTIONARY:
				out.append(["%s · %s · unrest %d" % [_nation_name(str(n.get("nationId", ""))), str(n.get("band", "")), int(n.get("unrest", 0))], false])
		for id in u.unpublished:
			out.append(["%s · not published" % _nation_name(str(id)), false])
		if u.nations.is_empty() and u.unpublished.is_empty():
			out.append(["No unrest reported", false])
	else:
		out.append(["Unrest unavailable offline" if intel_gate == "offline" else "Unrest unavailable", false])
	out.append(["Resources · squares", true])
	if intel_state.resources == "live":
		var totals: Array = intel.resources.totals.filter(func(t): return typeof(t) == TYPE_DICTIONARY)
		for t in totals:
			out.append(["%s · %d" % [str(t.get("resource", "")).capitalize(), int(t.get("squares", 0))], false])
		if totals.is_empty():
			out.append(["No resources reported", false])
	else:
		out.append(["Resources unavailable offline" if intel_gate == "offline" else "Resources unavailable", false])
	return out


## #1729 Armies & Congregations tab: GET /api/army/positions (HARIMU_ARMY_MAP_ENABLED), GET /api/army/battles
## (HARIMU_ARMY_BATTLES_ENABLED) and GET /api/congregations (public panel; enabled=false while HARIMU_FAITH_ENABLED is off).
## None of these flags is in /api/version features, so a flag-off 404 shows as unavailable. Each read is independent.
const ARMY_PATHS := {"positions": "/api/army/positions", "battles": "/api/army/battles", "congregations": "/api/congregations"}
const ARMY_KEYS := {"positions": "units", "battles": "battles", "congregations": "congregations"}
var army := {"positions": {}, "battles": {}, "congregations": {}}
var army_state := {"positions": "", "battles": "", "congregations": ""}
var army_reads := 0
var army_gate := "offline"


static func army_gate_reason(live: bool, offline: bool, protocol: String) -> String:
	if not live or offline:
		return "offline"
	return "" if protocol == WorldSource.PROTOCOL_VERSION else "unavailable"


static func valid_army(kind: String, d: Variant) -> bool:
	if typeof(d) != TYPE_DICTIONARY or typeof(d.get(ARMY_KEYS[kind])) != TYPE_ARRAY:
		return false
	return kind != "congregations" or typeof(d.get("enabled")) == TYPE_BOOL


func load_army(host: Node, source: WorldSource, gate_reason: String) -> void:
	army_gate = gate_reason
	if gate_reason != "":
		return
	for kind in ARMY_PATHS:
		_read_army(host, source, kind)


func _read_army(host: Node, source: WorldSource, kind: String) -> void:
	var url: String = source.base_url + ARMY_PATHS[kind]
	var retry: RefCounted = source.http_errors
	if retry.blocked(url):
		return
	var request: Node = transport.call(host) if transport.is_valid() else HTTPRequest.new()
	request.timeout = source.timeout
	host.add_child(request)
	army_reads += 1
	if request.request(url, PackedStringArray(["Harimu-Protocol: 1", "Accept: application/json"])) != OK:
		request.queue_free()
		army_state[kind] = "unavailable"
		return
	var answer: Array = await request.request_completed
	request.queue_free()
	retry.record(url, answer[0], answer[1], answer[2], answer[3])
	var parsed: Variant = JSON.parse_string((answer[3] as PackedByteArray).get_string_from_utf8()) if answer[0] == HTTPRequest.RESULT_SUCCESS and answer[1] == 200 else null
	if valid_army(kind, parsed):
		army[kind] = parsed
		army_state[kind] = "live"
	else:
		army_state[kind] = "unavailable"


func _fallback(kind: String, what: String) -> Array:
	return [] if army_state[kind] == "live" else ["%s unavailable offline" % what if army_gate == "offline" else "%s unavailable" % what]


## Armies & Congregations sections: one [heading, lines] per column. Lists longer than 6 show 5 lines and "+N more".
func army_sections() -> Array:
	var pos: Array = _fallback("positions", "Army positions")
	var units: Array = army.positions.get("units", []) if army_state.positions == "live" else []
	for u in units:
		if typeof(u) == TYPE_DICTIONARY:
			var toward := str(u.get("towardNationId")) if u.get("towardNationId") != null else ""
			pos.append("%s · %s%s" % [str(u.get("name", "")), str(u.get("status", "")), " toward " + _nation_name(toward) if toward != "" else ""])
	if army_state.positions == "live" and units.is_empty():
		pos.append("No army units")
	var bat: Array = _fallback("battles", "Battles")
	var battles: Array = army.battles.get("battles", []) if army_state.battles == "live" else []
	for b in battles:
		if typeof(b) == TYPE_DICTIONARY:
			bat.append("%s vs %s · %s" % [_nation_name(str(b.get("attackerNationId", ""))), _nation_name(str(b.get("defenderNationId", ""))), str(b.get("status", "")).replace("_", " ")])
	if army_state.battles == "live" and battles.is_empty():
		bat.append("No active battles")
	var con: Array = _fallback("congregations", "Congregations")
	var list: Array = army.congregations.get("congregations", []) if army_state.congregations == "live" else []
	for c in list:
		if typeof(c) == TYPE_DICTIONARY:
			var off: Variant = c.get("officiant")
			var who := str(off.get("name")) if typeof(off) == TYPE_DICTIONARY and off.get("name") != null else ""
			con.append("%s · %s · %d member%s%s" % [str(c.get("faithName", "")), str(c.get("cityName", "")), int(c.get("members", 0)), "" if int(c.get("members", 0)) == 1 else "s", " · officiant " + who if who != "" else ""])
	if army_state.congregations == "live" and not army.congregations.get("enabled", false):
		con = ["Congregations are off"]
	elif army_state.congregations == "live" and list.is_empty():
		con.append("No congregations")
	var out: Array = []
	for sec in [["Army positions", pos], ["Battles", bat], ["Congregations", con]]:
		var lines: Array = sec[1]
		out.append([sec[0], lines.slice(0, 5) + ["+%d more" % (lines.size() - 5)] if lines.size() > 6 else lines])
	return out


## #1729 Territory & Jobs tab: GET /api/world/ownership (behind HARIMU_MAP_OVERLAYS_ENABLED, features.mapOverlays; contested and
## occupied only while HARIMU_WAR_ENABLED is on) and GET /api/jobs/types (behind HARIMU_MVP_JOB_TYPES_ENABLED, features.mvpJobTypes).
## Each read is independent; a flag-off 404 shows as unavailable.
const LAND_PATHS := {"ownership": "/api/world/ownership", "jobs": "/api/jobs/types"}
const LAND_KEYS := {"ownership": "totals", "jobs": "jobTypes"}
const LAND_FLAGS := {"ownership": "mapOverlays", "jobs": "mvpJobTypes"}
var land := {"ownership": {}, "jobs": {}}
var land_state := {"ownership": "", "jobs": ""}
var land_reads := 0
var land_gate := "offline"


static func land_gate_reason(live: bool, offline: bool, protocol: String, features: Variant) -> String:
	if not live or offline:
		return "offline"
	return "" if protocol == WorldSource.PROTOCOL_VERSION and typeof(features) == TYPE_DICTIONARY else "unavailable"


func load_land(host: Node, source: WorldSource, gate_reason: String) -> void:
	land_gate = gate_reason
	if gate_reason != "":
		return
	for kind in LAND_PATHS:
		if WorldSource.has_feature(source.version_features, LAND_FLAGS[kind]):
			_read_land(host, source, kind)
		else:
			land_state[kind] = "unavailable"


func _read_land(host: Node, source: WorldSource, kind: String) -> void:
	var url: String = source.base_url + LAND_PATHS[kind]
	var retry: RefCounted = source.http_errors
	if retry.blocked(url):
		return
	var request: Node = transport.call(host) if transport.is_valid() else HTTPRequest.new()
	request.timeout = source.timeout
	host.add_child(request)
	land_reads += 1
	if request.request(url, PackedStringArray(["Harimu-Protocol: 1", "Accept: application/json"])) != OK:
		request.queue_free()
		land_state[kind] = "unavailable"
		return
	var answer: Array = await request.request_completed
	request.queue_free()
	retry.record(url, answer[0], answer[1], answer[2], answer[3])
	var parsed: Variant = JSON.parse_string((answer[3] as PackedByteArray).get_string_from_utf8()) if answer[0] == HTTPRequest.RESULT_SUCCESS and answer[1] == 200 else null
	if typeof(parsed) == TYPE_DICTIONARY and typeof(parsed.get(LAND_KEYS[kind])) == TYPE_ARRAY:
		land[kind] = parsed
		land_state[kind] = "live"
	else:
		land_state[kind] = "unavailable"


## Territory & Jobs sections: [heading, lines] for Territory and for Jobs. Lists longer than 6 show 5 lines and "+N more".
func land_sections() -> Array:
	var ter: Array = [] if land_state.ownership == "live" else ["Territory unavailable offline" if land_gate == "offline" else "Territory unavailable"]
	var totals: Array = land.ownership.get("totals", []) if land_state.ownership == "live" else []
	for t in totals:
		if typeof(t) == TYPE_DICTIONARY:
			var n := int(t.get("squares", 0))
			ter.append("%s · %d square%s" % [_nation_name(str(t.get("nationId", ""))), n, "" if n == 1 else "s"])
	if land_state.ownership == "live" and totals.is_empty():
		ter.append("No territory reported")
	for k in ["contested", "occupied"]:
		if land_state.ownership == "live" and typeof(land.ownership.get(k)) == TYPE_ARRAY:
			var m: int = land.ownership[k].size()
			ter.append("%d %s square%s" % [m, k, "" if m == 1 else "s"])
	var jobs: Array = [] if land_state.jobs == "live" else ["Jobs unavailable offline" if land_gate == "offline" else "Jobs unavailable"]
	var types: Array = land.jobs.get("jobTypes", []) if land_state.jobs == "live" else []
	for t in types:
		if typeof(t) == TYPE_DICTIONARY:
			var list: Array = t.get("jobs", []) if typeof(t.get("jobs")) == TYPE_ARRAY else []
			var nations: Array = []
			for j in list:
				if typeof(j) == TYPE_DICTIONARY and not nations.has(_nation_name(str(j.get("nation", "")))):
					nations.append(_nation_name(str(j.get("nation", ""))))
			jobs.append("%s · %s%s" % [str(t.get("name", "")), "playable" if t.get("playable") == true else "planned", " · " + ", ".join(nations) if not nations.is_empty() else ""])
	if land_state.jobs == "live" and types.is_empty():
		jobs.append("No job types")
	var out: Array = []
	for sec in [["Territory", ter], ["Jobs", jobs]]:
		var lines: Array = sec[1]
		out.append([sec[0], lines.slice(0, 5) + ["+%d more" % (lines.size() - 5)] if lines.size() > 6 else lines])
	return out
