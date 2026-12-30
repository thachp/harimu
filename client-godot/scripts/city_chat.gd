## #1729 U3. Holds one city's chat messages, oldest first. No panel and no network: the caller passes HTTP bodies and events.
## Contract: protocol/schemas/v1/http/city-chat.json, chat.message.json and chat.deleted.json.
extends RefCounted

signal changed

const KEEP := 50
var city_id := ""
var nation_id := ""
var messages: Array = []
var reports_enabled := false
## Deleted ids stay deleted until the city changes, even when an older read or event brings them back.
var deleted := {}
## Live messages received before the first HTTP read, or while a read is pending.
var _buffering := true
var _pending: Array = []


func set_city(next_city: String, next_nation: String = "") -> void:
	if next_city == city_id and (next_nation == "" or next_nation == nation_id):
		return
	city_id = next_city
	nation_id = next_nation
	messages = []
	deleted = {}
	reports_enabled = false
	_buffering = true
	_pending = []
	changed.emit()


static func _integer(v: Variant) -> bool:
	return typeof(v) in [TYPE_FLOAT, TYPE_INT] and is_finite(float(v)) and floor(float(v)) == float(v)


static func _valid(m: Variant) -> bool:
	if typeof(m) != TYPE_DICTIONARY:
		return false
	for key in ["id", "handle", "body"]:
		if typeof(m.get(key)) != TYPE_STRING:
			return false
	return _integer(m.get("postedAt")) and typeof(m.get("mine")) == TYPE_BOOL


func _same_city(data: Variant) -> bool:
	return city_id != "" and typeof(data) == TYPE_DICTIONARY and typeof(data.get("cityId")) == TYPE_STRING \
		and data.cityId == city_id and typeof(data.get("nationId")) == TYPE_STRING \
		and (nation_id == "" or data.nationId == nation_id)


static func _before(a: Dictionary, b: Dictionary) -> bool:
	if float(a.postedAt) != float(b.postedAt):
		return float(a.postedAt) < float(b.postedAt)
	return str(a.id) < str(b.id)


func _store(by_id: Dictionary) -> void:
	var out: Array = []
	for id in by_id:
		if not deleted.has(id):
			out.append(by_id[id])
	out.sort_custom(_before)
	messages = out.slice(maxi(0, out.size() - KEEP))


## Call before starting a GET /api/city-chat read, so live messages arriving during that read survive its response.
func begin_read() -> void:
	_buffering = true


## A GET /api/city-chat body replaces the view, which also drops messages removed by retention or by a missed deletion.
func load_body(body: Variant) -> bool:
	if not _same_city(body) or typeof(body.get("messages")) != TYPE_ARRAY or typeof(body.get("reportsEnabled")) != TYPE_BOOL:
		return false
	var by_id := {}
	for m in body.messages:
		if not _valid(m):
			return false
		by_id[m.id] = m.duplicate()
	for m in _pending:
		if not by_id.has(m.id):
			by_id[m.id] = m
	nation_id = body.nationId
	reports_enabled = body.reportsEnabled
	_pending = []
	_buffering = false
	_store(by_id)
	changed.emit()
	return true


## A chat.message or chat.deleted envelope from the city topic.
func apply(envelope: Variant) -> bool:
	if typeof(envelope) != TYPE_DICTIONARY or not _integer(envelope.get("v")) or float(envelope.v) != 1.0:
		return false
	var data: Variant = envelope.get("data")
	if not _same_city(data) or envelope.get("topic") != "city:" + city_id:
		return false
	var by_id := {}
	for m in messages:
		by_id[m.id] = m
	if envelope.get("type") == "chat.message":
		var m: Variant = data.get("message")
		if not _valid(m) or deleted.has(m.id) or by_id.has(m.id):
			return false
		by_id[m.id] = m.duplicate()
		if _buffering:
			_pending.append(m.duplicate())
			_pending.sort_custom(_before)
			_pending = _pending.slice(maxi(0, _pending.size() - KEEP))
	elif envelope.get("type") == "chat.deleted":
		if typeof(data.get("id")) != TYPE_STRING:
			return false
		deleted[data.id] = true
		_pending = _pending.filter(func(p): return p.id != data.id)
	else:
		return false
	nation_id = data.nationId
	_store(by_id)
	changed.emit()
	return true
