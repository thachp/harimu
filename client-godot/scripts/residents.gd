## #1729 residents follow-up. Visitor-mode residents of the capital's neighborhood.
## Source: fixtures/residents-visitor.json, built by tools/build-residents-fixture.mjs from the web roster
## lib/city-location.ts aiCoResidents(nationId, capitalCityId, now). No sign-in and no GET /api/city, so there are no
## human residents; the AI residents are the nation's Notables (real names). Nations without Notables have none.
class_name Residents
extends RefCounted

const FIXTURE := "res://fixtures/residents-visitor.json"

var _cities: Dictionary = {}
var source: Dictionary = {}


static func from_fixture(path := FIXTURE) -> Residents:
	var out := Residents.new()
	var data: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
	if typeof(data) != TYPE_DICTIONARY:
		push_error("Residents: cannot read %s" % path)
		return out
	out.source = data.get("source", {})
	out._cities = data.get("cities", {})
	return out


## The CoResident rows {key, name, nationId, kind, status, you} for a nation's capital, in web order.
## Rows that are not dictionaries, or lack a name or kind, are dropped rather than guessed at.
func residents_for(nation_id: String) -> Array:
	var out: Array = []
	for row in _cities.get(nation_id, {}).get("residents", []):
		if typeof(row) == TYPE_DICTIONARY and row.has("name") and row.has("kind"):
			out.append(row)
	return out


func city_id(nation_id: String) -> String:
	return _cities.get(nation_id, {}).get("cityId", "")


func nations() -> Array:
	return _cities.keys()
