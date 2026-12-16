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
