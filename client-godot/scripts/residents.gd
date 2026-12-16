## #1729 residents follow-up. The walk's residents.
##
## ARC ruling on #1762 (Dec 16): residents are shown only when the server returns them, in the signed-in GET /api/city
## shape (`coResidents`: rows {key, name, nationId, kind, status, you}). There is no new public read and the /api/city 401
## stays. The Godot client cannot sign in yet, so the running client has no resident list and shows none, the same as the
## signed-out web walk.
##
## fixtures/residents-ai-sample.json is test input only. tools/build-residents-fixture.mjs builds it from the web roster
## lib/city-location.ts aiCoResidents(nationId, capitalCityId, now): the capital's AI residents (the nation's Notables,
## real names). Tests inject it to check the rendering. The scene never loads it by itself.
class_name Residents
extends RefCounted

const SAMPLE := "res://fixtures/residents-ai-sample.json"


## The CoResident rows of a GET /api/city response body. Anything that is not a dictionary with a coResidents array
## gives no residents. Rows that are not dictionaries, or lack a name or kind, are dropped rather than guessed at.
static func from_city_account(body: Variant) -> Array:
	if typeof(body) != TYPE_DICTIONARY or typeof(body.get("coResidents")) != TYPE_ARRAY:
		return []
	return clean(body.coResidents)


static func clean(rows: Array) -> Array:
	var out: Array = []
	for row in rows:
		if typeof(row) == TYPE_DICTIONARY and row.has("name") and row.has("kind"):
			out.append(row)
	return out


## Test input: the AI sample for each capital, keyed by nation id.
static func sample_cities(path := SAMPLE) -> Dictionary:
	var data: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
	if typeof(data) != TYPE_DICTIONARY:
		push_error("Residents: cannot read %s" % path)
		return {}
	return data


## Test input: the sample rows for a nation's capital, in web order.
static func sample_for(nation_id: String, path := SAMPLE) -> Array:
	var cities: Dictionary = sample_cities(path).get("cities", {})
	var rows: Variant = cities.get(nation_id, {}).get("residents", [])
	return clean(rows) if typeof(rows) == TYPE_ARRAY else []
