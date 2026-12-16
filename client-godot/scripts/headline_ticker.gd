## #1729 headline ticker queue for the walk HUD (UX). Pure: no nodes, no clock of its own; the scene calls step(delta).
## Items are world.headline data {kind, headline, detail, location, occurredAt}. Each is shown once (same kind, headline, location and
## occurredAt is a repeat, so a re-subscribe or an HTTPS re-read does not show it again), in arrival order, long enough to read:
## 3 s plus 60 ms per character (about 200 words a minute), at least 6 s and at most 14 s, then a 0.6 s pause before the next.
## At most MAX_QUEUE wait; when full, the oldest waiting item is dropped so the newest news is kept.
class_name HeadlineTicker
extends RefCounted

const MAX_QUEUE := 12
## Repeats are recognised among the last SEEN_KEEP headlines.
const SEEN_KEEP := 64
const BASE_SECONDS := 3.0
const SECONDS_PER_CHAR := 0.06
const MIN_SECONDS := 6.0
const MAX_SECONDS := 14.0
const GAP_SECONDS := 0.6

var queue: Array = []
var seen := {}
var current: Dictionary = {}
var left := 0.0
var shown_for := 0.0
var gap_left := 0.0
var shown := 0
var dropped := 0


static func key(item: Dictionary) -> String:
	return "%s|%s|%s|%s" % [item.get("kind", ""), item.get("headline", ""), item.get("location", ""), item.get("occurredAt", "")]


static func valid(item: Variant) -> bool:
	return typeof(item) == TYPE_DICTIONARY and typeof(item.get("headline")) == TYPE_STRING and item.headline.strip_edges() != ""


## {meta, title, detail}: "Work · Forgehaven · Today · 20:00", the headline, the detail.
static func text_of(item: Dictionary) -> Dictionary:
	var meta: Array[String] = []
	for field in ["kind", "location", "occurredAt"]:
		var value: Variant = item.get(field)
		if typeof(value) == TYPE_STRING and value.strip_edges() != "":
			meta.append(value.strip_edges())
	var detail: Variant = item.get("detail")
	return {"meta": " · ".join(meta), "title": str(item.headline).strip_edges(), "detail": detail.strip_edges() if typeof(detail) == TYPE_STRING else ""}


static func seconds_for(item: Dictionary) -> float:
	var t := text_of(item)
	var chars: int = t.meta.length() + t.title.length() + t.detail.length()
	return clampf(BASE_SECONDS + chars * SECONDS_PER_CHAR, MIN_SECONDS, MAX_SECONDS)


## Word wrap by hand at max_width pixels: breaks only between words, never inside one. A single word wider than the line stays whole.
static func wrap_text(text: String, font: Font, font_size: int, max_width: float) -> String:
	var lines: Array[String] = []
	var current_line := ""
	for word in text.split(" ", false):
		var trial := word if current_line == "" else current_line + " " + word
		if current_line != "" and font.get_string_size(trial, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x > max_width:
			lines.append(current_line)
			current_line = word
		else:
			current_line = trial
	if current_line != "":
		lines.append(current_line)
	return "\n".join(lines)


## Queues a headline. false for a repeat or an item without a headline.
func push(item: Variant) -> bool:
	if not valid(item):
		return false
	var k := key(item)
	if seen.has(k):
		return false
	seen[k] = true
	# Bounded: remember only the last SEEN_KEEP keys, oldest first (QA3 nit on #1773).
	while seen.size() > SEEN_KEEP:
		seen.erase(seen.keys()[0])
	queue.append(item)
	while queue.size() > MAX_QUEUE:
		queue.pop_front()
		dropped += 1
	return true


## Advances the clock. true when the shown item changed (a new one, or the current one ended).
func step(delta: float) -> bool:
	if not current.is_empty():
		left -= delta
		shown_for += delta
		if left <= 0.0:
			current = {}
			gap_left = GAP_SECONDS
			return true
		return false
	if gap_left > 0.0:
		gap_left -= delta
		if gap_left > 0.0:
			return false
	if queue.is_empty():
		return false
	current = queue.pop_front()
	left = seconds_for(current)
	shown_for = 0.0
	shown += 1
	return true
