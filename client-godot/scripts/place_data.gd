## #1729. Static tables copied from the TS (tools/sync-data.mjs keeps them in step).
class_name PlaceData
extends RefCounted

static var _cache := {}


static func table(name: String) -> Dictionary:
	if not _cache.has(name):
		_cache[name] = JSON.parse_string(FileAccess.get_file_as_string("res://data/%s.json" % name))
	return _cache[name]


static func profile(id: String) -> Dictionary:
	var all := table("capital_profiles")
	return all.get(id, all["kindle"])


static func kit(id: String) -> Dictionary:
	var all: Dictionary = table("place_kits")["kits"]
	return all.get(id, all["kindle"])


static func crest(id: String) -> Dictionary:
	var all: Dictionary = table("nation_crests")["crests"]
	return all.get(id, all["kindle"])


static func blockers() -> Array:
	var t := table("place_kits")
	return [t["landmarkBlock"], t["poleBlock"]]
