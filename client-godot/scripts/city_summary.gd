## #1729 live city summary card (ARC ruling 7792379703). Off by default; the checked-in fixture is used otherwise.
## Gate for a live read: world/live=true, not --offline, the GET /api/version response carries "Harimu-Protocol: 1", and its
## features map has "citySummary" set to the boolean true. Then GET /api/cities/summary?cityId=<slug> (public, no auth; 404 when
## HARIMU_CITY_ID_SUMMARY_ENABLED is off). The payload has no population: cityId, nationId, presenceKey, name, capital, role, kind,
## tier, tierName, districtSlots, districts. A failed or malformed read keeps the fixture.
class_name CitySummary
extends RefCounted

signal changed(summary: Dictionary)

const FIXTURE := "res://fixtures/city-summaries.json"
const FEATURE := "citySummary"
const PATH := "/api/cities/summary?cityId="

var fixture: Dictionary = {}
var summary: Dictionary = {}
var city_id := ""
var live_ok := false
var reason := "summary fixture (live reads off)"
var reads := 0
var transport := Callable()


static func from_fixture() -> CitySummary:
	var s := CitySummary.new()
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(FIXTURE))
	if typeof(parsed) == TYPE_DICTIONARY and typeof(parsed.get("cities")) == TYPE_DICTIONARY:
		s.fixture = parsed.cities
	return s


static func gate(live: bool, offline: bool, protocol: String, features: Variant) -> String:
	if not live:
		return "summary fixture (world/live=false)"
	if offline:
		return "summary fixture (offline, shot or bench)"
	if protocol != WorldSource.PROTOCOL_VERSION:
		return "summary fixture (version response has no Harimu-Protocol: 1 header)"
	if not WorldSource.has_feature(features, FEATURE):
		return "summary fixture (features lack citySummary: true)"
	return ""


func show(host: Node, source: WorldSource, nation: String, city: String, gate_reason: String) -> void:
	city_id = city
	reason = gate_reason
	live_ok = false
	summary = fixture.get(nation, {})
	changed.emit(summary)
	if gate_reason == "" and city != "":
		_read(host, source)


func _read(host: Node, source: WorldSource) -> void:
	var want := city_id
	var url: String = source.base_url + PATH + want.uri_encode()
	var retry: RefCounted = source.http_errors
	if retry.blocked(url):
		reason = "summary fixture (live read failed)"
		return
	var request: Node = transport.call(host) if transport.is_valid() else HTTPRequest.new()
	request.timeout = source.timeout
	host.add_child(request)
	reads += 1
	var error: int = request.request(url, PackedStringArray(["Harimu-Protocol: 1", "Accept: application/json"]))
	if error != OK:
		request.queue_free()
		reason = "summary fixture (request error)"
		return
	var answer: Array = await request.request_completed
	request.queue_free()
	retry.record(url, answer[0], answer[1], answer[2], answer[3])
	if want != city_id:
		return
	var parsed: Variant = JSON.parse_string((answer[3] as PackedByteArray).get_string_from_utf8()) if answer[0] == HTTPRequest.RESULT_SUCCESS and answer[1] == 200 else null
	if valid(parsed) and parsed.cityId == want:
		summary = parsed
		live_ok = true
		reason = "summary live"
	else:
		reason = "summary fixture (live read failed)"
	changed.emit(summary)


static func valid(data: Variant) -> bool:
	return typeof(data) == TYPE_DICTIONARY and typeof(data.get("cityId")) == TYPE_STRING and typeof(data.get("name")) == TYPE_STRING \
		and typeof(data.get("nationId")) == TYPE_STRING and typeof(data.get("districts")) == TYPE_ARRAY


static func lines(data: Dictionary, nation_name: String) -> Array:
	if data.is_empty():
		return []
	var out: Array = [str(data.get("name", ""))]
	out.append("%s · %s" % [nation_name, str(data.get("role", ""))])
	if data.has("tier"):
		out.append("Tier %d · %s" % [int(data.tier), str(data.get("tierName", ""))])
	var districts: Array = data.get("districts", [])
	out.append("%d districts: %s" % [int(data.get("districtSlots", districts.size())), ", ".join(districts.map(func(d): return str(d)))])
	return out
