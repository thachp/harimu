## #1729. GDScript port of the pure walk logic. Pinned to the TypeScript by tests/vectors.json.
## stepWalk, houseSlots, residentSpots (lib/neighborhood-walk.ts); housePlot, plotReach, landmarkPieces (lib/place-kits.ts).
class_name WalkLogic
extends RefCounted

const STEP := 0.16
const BOUND := 14.0
const SPAWN := Vector2(0.0, -2.0)
## Visitor mode has no "E talk" (no residents) and Esc leaves the walk.
const HINT := "W A S D walk · drag to look · Esc back"


## Returns {x, z}. `houses` are {x, z} plots; `blockers` are {x, z, reach}.
static func step_walk(x: float, z: float, yaw: float, forward: float, strafe: float, houses: Array, reach := 1.35, blockers: Array = []) -> Dictionary:
	var nx := clampf(x + (sin(yaw) * forward - cos(yaw) * strafe) * STEP, -BOUND, BOUND)
	var nz := clampf(z + (cos(yaw) * forward + sin(yaw) * strafe) * STEP, -BOUND, BOUND)
	for house in houses:
		var pushed := _push(nx, nz, house.x, house.z, reach)
		nx = pushed[0]
		nz = pushed[1]
	for block in blockers:
		var pushed := _push(nx, nz, block.x, block.z, block.reach)
		nx = pushed[0]
		nz = pushed[1]
	return {"x": nx, "z": nz}


## Returns [x, z] as 64-bit floats. Not Vector2: that is 32-bit and breaks the 1e-6 match with the TS.
static func _push(nx: float, nz: float, bx: float, bz: float, reach: float) -> PackedFloat64Array:
	var dx := nx - bx
	var dz := nz - bz
	var length := sqrt(dx * dx + dz * dz)
	if length >= reach:
		return PackedFloat64Array([nx, nz])
	if length == 0.0:
		return PackedFloat64Array([bx + reach, bz])
	return PackedFloat64Array([bx + dx / length * reach, bz + dz / length * reach])


static func house_slots(count: int) -> Array:
	var n := maxi(4, count)
	var out: Array = []
	for i in n:
		var a := TAU * i / n
		out.append({"x": cos(a) * 8.0, "z": sin(a) * 8.0})
	return out



## residentSpots(count): a ring of radius 3.2 turned by -PI/2, so the first resident stands at (0, -3.2), toward the spawn.
static func resident_spots(count: int) -> Array:
	var out: Array = []
	for i in maxi(0, count):
		var a := TAU * i / count - PI / 2.0
		out.append({"x": cos(a) * 3.2, "z": sin(a) * 3.2})
	return out


## Kit is a place_kits.json entry. Returns the HouseShape dictionary the web uses.
static func house_plot(house: Dictionary, kit: Dictionary) -> Dictionary:
	var w: float = kit.width
	var wall_h: float = 1.3 * kit.height
	var wall := [1.7 * w, wall_h, 1.5 * w]
	var top := 0.1 + wall_h
	var x: float = house.x * kit.spacing
	var z: float = house.z * kit.spacing
	var base := {"x": x, "z": z, "wall": wall, "wallY": 0.1 + wall_h / 2.0}
	if kit.roof == "dome":
		var sy := 0.72 * w
		base.merge({"roof": [1.0, 1.0, 1.0], "roofY": top + sy * 0.2, "sphere": [1.2 * w, sy, 1.05 * w]})
		return base
	var rh := 0.64 if kit.roof == "gable" else (0.26 if kit.roof == "stepped" else 0.2)
	var roof := [0.72 * w, rh, 1.75 * w] if kit.roof == "gable" else ([1.45 * w, rh, 1.25 * w] if kit.roof == "stepped" else [1.95 * w, rh, 1.75 * w])
	base.merge({"roof": roof, "roofY": top + rh / 2.0, "sphere": null})
	return base


static func plot_reach(shape: Dictionary) -> float:
	var span_x: float
	var span_z: float
	if shape.sphere != null:
		span_x = shape.sphere[0]
		span_z = shape.sphere[2]
	else:
		span_x = maxf(shape.wall[0], shape.roof[0])
		span_z = maxf(shape.wall[2], shape.roof[2])
	return maxf(1.35, sqrt(span_x * span_x / 4.0 + span_z * span_z / 4.0) + 0.22)


## Pieces are {shape, sx, sy, sz, x, y, z, color}; color is the palette string it came from.
static func landmark_pieces(landmark: String, stone: Variant, trim: Variant) -> Array:
	match landmark:
		"fountain":
			return [_cyl(0.58, 0.58, 0.22, 0.0, 0.11, stone), _cyl(0.05, 0.05, 1.28, 0.0, 0.86, trim)]
		"spire":
			return [_box(0.5, 0.28, 0.5, 0.14, stone), _cyl(0.02, 0.14, 1.2, 0.0, 0.88, trim)]
		"forum":
			return [_cyl(0.08, 0.08, 1.38, -0.28, 0.69, stone), _cyl(0.08, 0.08, 1.38, 0.28, 0.69, stone), _box(0.72, 0.12, 0.2, 1.44, trim)]
	return [_box(0.46, 0.4, 0.46, 0.2, stone), _cyl(0.12, 0.12, 1.1, 0.0, 0.95, trim)]


static func _box(sx: float, sy: float, sz: float, y: float, color: Variant) -> Dictionary:
	return {"shape": "box", "sx": sx, "sy": sy, "sz": sz, "x": 0.0, "y": y, "z": 0.0, "color": color}


## Same argument order as the TS: cyl(sx, sz, sy, x, y, color). sx is the top radius, sz the bottom.
static func _cyl(sx: float, sz: float, sy: float, x: float, y: float, color: Variant) -> Dictionary:
	return {"shape": "cylinder", "sx": sx, "sy": sy, "sz": sz, "x": x, "y": y, "z": 0.0, "color": color}


## #1714 name tags. The capsule centre is 0.7 and the mesh is 0.45 tall plus two 0.22 caps; the pill sits on that top.
const TAG_Y := 0.7 + (0.45 + 0.44) / 2.0


## walkTagText: "<name> · AI citizen", "<name> · Citizen", with " (you)" on the viewer's own resident.
static func walk_tag_text(resident: Dictionary) -> String:
	var kind := "AI citizen" if resident.get("kind") == "ai" else "Citizen"
	var you := " (you)" if resident.get("you", false) == true else ""
	return "%s%s · %s" % [resident.get("name", "—"), you, kind]


## walkTagPositions. `camera` is {x, y, z, lx, ly, lz, fov}; returns one {x, y, show, depth} per resident, in layer pixels.
## Behind the camera, or outside the layer, is hidden. All maths is 64-bit float.
static func walk_tag_positions(camera: Dictionary, spots: Array, count: int, width: float, height: float) -> Array:
	var aspect := width / maxf(height, 1.0)
	var fx: float = camera.lx - camera.x
	var fy: float = camera.ly - camera.y
	var fz: float = camera.lz - camera.z
	var fl := sqrt(fx * fx + fy * fy + fz * fz)
	if fl == 0.0:
		fl = 1.0
	fx /= fl
	fy /= fl
	fz /= fl
	var rx := -fz
	var rz := fx
	var rl := sqrt(rx * rx + rz * rz)
	if rl < 1e-8:
		rx = 1.0
		rz = 0.0
		rl = 1.0
	rx /= rl
	rz /= rl
	var ux := -fy * rz
	var uy := -fz * rx + fx * rz
	var uz := fy * rx
	var focal := 1.0 / tan(camera.fov * PI / 180.0 / 2.0)
	var out: Array = []
	for index in count:
		if index >= spots.size() or not (width > 0.0) or not (height > 0.0):
			out.append({"x": 0.0, "y": 0.0, "show": false, "depth": INF})
			continue
		var spot: Dictionary = spots[index]
		var dx: float = spot.x - camera.x
		var dy: float = TAG_Y - camera.y
		var dz: float = spot.z - camera.z
		var cx := dx * rx + dz * rz
		var cy: float = dx * ux + dy * uy + dz * uz
		var cz: float = dx * fx + dy * fy + dz * fz
		if cz <= 1e-4:
			out.append({"x": 0.0, "y": 0.0, "show": false, "depth": cz})
			continue
		var ndc_x: float = (cx / cz) * (focal / aspect)
		var ndc_y: float = (cy / cz) * focal
		out.append({"x": (ndc_x * 0.5 + 0.5) * width, "y": (-ndc_y * 0.5 + 0.5) * height, "show": ndc_x >= -1.0 and ndc_x <= 1.0 and ndc_y >= -1.0 and ndc_y <= 1.0, "depth": cz})
	return out


## walkTagHidden (#1714 T3). Indices of shown pills that overlap a nearer shown pill. `rects` are Rect2 or null.
static func walk_tag_hidden(placed: Array, rects: Array) -> Dictionary:
	var order: Array = []
	for i in placed.size():
		if placed[i].show and i < rects.size() and rects[i] != null:
			order.append(i)
	# Stable sort by depth, as the JS sort is stable.
	order.sort_custom(func(a, b): return placed[a].depth < placed[b].depth if placed[a].depth != placed[b].depth else a < b)
	var kept: Array = []
	var hidden := {}
	for i in order:
		var a: Rect2 = rects[i]
		var overlaps := false
		for j in kept:
			var b: Rect2 = rects[j]
			if not (a.end.x <= b.position.x or b.end.x <= a.position.x or a.end.y <= b.position.y or b.end.y <= a.position.y):
				overlaps = true
				break
		if overlaps:
			hidden[i] = true
		else:
			kept.append(i)
	return hidden


## lib/neighborhood-walk.ts nearestResident: index of the nearest spot within range (1.7), ties keep the earlier one; -1 none.
static func nearest_resident(x: float, z: float, spots: Array, range := 1.7, skip := -1) -> int:
	var best := -1
	var best_d := range * range
	for i in spots.size():
		if i == skip:
			continue
		var d: float = pow(float(spots[i].x) - x, 2.0) + pow(float(spots[i].z) - z, 2.0)
		if d <= best_d:
			best_d = d
			best = i
	return best


## lib/neighborhood-walk.ts walkHint and walkTalkPrompt. The Godot hint keeps "Esc back" (the Godot Esc leaves the walk).
const WALK_HINT := "W A S D walk · drag to look · E talk · Esc back"
## UX decision (QA3 on #1766): "E talk" shows only when the scene has at least one talkable resident.
const WALK_HINT_NO_TALK := HINT


## A resident is talkable unless it is the viewer's own (the web's nearestResident skips self).
static func has_talkable_resident(residents: Array) -> bool:
	for r in residents:
		if r is Dictionary and r.get("you") != true:
			return true
	return false


static func walk_talk_prompt(index: int, residents: Array) -> String:
	if index >= 0 and index < residents.size() and residents[index] is Dictionary and residents[index].has("name"):
		return "E · Talk to %s" % str(residents[index].name)
	return WALK_HINT if has_talkable_resident(residents) else WALK_HINT_NO_TALK


## lib/neighborhood-walk.ts residentCard.
static func resident_card(resident: Dictionary) -> Dictionary:
	return {
		"name": str(resident.get("name", "")),
		"status": str(resident.get("status", "")),
		"kind": "AI citizen" if resident.get("kind") == "ai" else "Citizen",
		"you": resident.get("you") == true,
	}


## lib/neighborhood-talk.ts residentStatusLabel: the stored status with its first letter capitalised.
static func resident_status_label(status: String) -> String:
	if status.is_empty():
		return status
	return status[0].to_upper() + status.substr(1)


## The card's second line: "AI citizen · Working", as the web talk card shows it.
static func resident_card_line(resident: Dictionary) -> String:
	var card := resident_card(resident)
	return "%s%s · %s" % [card.kind, " (you)" if card.you else "", resident_status_label(card.status)]
