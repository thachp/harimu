## #1727 §8.1 HTTP errors: parse the envelope and hold public-read refetches until the computed wait ends.
## This object never starts a request itself; the caller keeps its current data while a refetch is held.
extends RefCounted

const BACKOFF_START := 1.0
const BACKOFF_CAP := 30.0
const MONTHS := ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

## Test seams: Callable() -> seconds. Monotonic clock for waits; wall clock only for HTTP-date headers.
var clock := Callable()
var wall_clock := Callable()
## Full URL -> {failures, until, error}.
var entries := {}


func now() -> float:
	return float(clock.call()) if clock.is_valid() else Time.get_ticks_msec() / 1000.0


static func header(headers: PackedStringArray, wanted: String) -> String:
	for line in headers:
		var at := line.find(":")
		if at > 0 and line.left(at).strip_edges().to_lower() == wanted.to_lower():
			return line.substr(at + 1).strip_edges()
	return ""


func _header_wait(raw: String) -> Variant:
	var s := raw.strip_edges()
	if s == "":
		return null
	var digits := true
	for ch in s:
		if ch < "0" or ch > "9":
			digits = false
			break
	if digits:
		var seconds := float(s)
		return seconds if is_finite(seconds) else null
	# RFC 9110 IMF-fixdate, for example "Wed, 21 Oct 2015 07:28:00 GMT".
	var p := s.split(" ", false)
	if p.size() == 6 and p[0].length() == 4 and p[0].ends_with(",") and p[5] == "GMT":
		var month := MONTHS.find(p[2])
		var t := p[4].split(":")
		if month >= 0 and p[1].is_valid_int() and p[3].is_valid_int() and t.size() == 3 and t[0].is_valid_int() and t[1].is_valid_int() and t[2].is_valid_int():
			var date := {"year": int(p[3]), "month": month + 1, "day": int(p[1]), "hour": int(t[0]), "minute": int(t[1]), "second": int(t[2])}
			var wall := float(wall_clock.call()) if wall_clock.is_valid() else Time.get_unix_time_from_system()
			return maxf(0.0, float(Time.get_unix_time_from_datetime_dict(date)) - wall)
	return null


func parse(status: int, headers: PackedStringArray, body: Variant) -> Dictionary:
	var text: String = (body as PackedByteArray).get_string_from_utf8() if body is PackedByteArray else str(body)
	var out := {"status": status, "error": "", "code": "", "reason": "", "requestId": "", "retryAfter": null}
	var json := JSON.new()
	var data: Variant = null
	if text.strip_edges() != "" and json.parse(text) == OK:
		data = json.data
	if typeof(data) == TYPE_DICTIONARY:
		var d: Dictionary = data
		var e: Variant = d.get("error")
		if typeof(e) == TYPE_DICTIONARY:
			# Tolerate a nested legacy error object.
			var nested: Dictionary = e
			e = nested.get("message", nested.get("error", ""))
			for k in ["code", "reason", "requestId", "retryAfter"]:
				if not d.has(k) and nested.has(k):
					d[k] = nested[k]
		if typeof(e) != TYPE_STRING or e == "":
			e = d.get("message", "")
		out.error = e if typeof(e) == TYPE_STRING else ""
		for k in ["code", "reason", "requestId"]:
			if typeof(d.get(k)) == TYPE_STRING:
				out[k] = d[k]
		var retry: Variant = d.get("retryAfter")
		if typeof(retry) in [TYPE_INT, TYPE_FLOAT] and is_finite(float(retry)) and float(retry) >= 0.0:
			out.retryAfter = float(retry)
	elif typeof(data) == TYPE_STRING:
		out.error = data
	else:
		out.error = text.strip_edges()
	if out.error == "":
		out.error = "HTTP %d" % status
	if out.requestId == "":
		out.requestId = header(headers, "X-Request-Id")
	if out.retryAfter == null:
		out.retryAfter = _header_wait(header(headers, "Retry-After"))
	return out


static func wait_seconds(info: Dictionary, attempt := 1) -> float:
	var status: int = info.get("status", 0)
	if status == 429 or status == 503:
		if info.get("retryAfter") != null:
			return float(info.retryAfter)
	elif status < 500 or status > 599:
		return 0.0
	# 429/503 without a valid delay also backs off.
	return minf(BACKOFF_CAP, BACKOFF_START * pow(2.0, clampi(attempt - 1, 0, 5)))


func remaining(url: String) -> float:
	if not entries.has(url):
		return 0.0
	return maxf(0.0, float(entries[url].until) - now())


func blocked(url: String) -> bool:
	return remaining(url) > 0.0


func record(url: String, result: int, status: int, headers: PackedStringArray, body: PackedByteArray) -> void:
	if result != HTTPRequest.RESULT_SUCCESS:
		return
	if status < 400:
		# A concurrent success must not cancel a wait imposed by another response.
		if not blocked(url):
			entries.erase(url)
		return
	var info := parse(status, headers, body)
	var failures: int = int(entries[url].failures) + 1 if entries.has(url) else 1
	var until := now() + wait_seconds(info, failures)
	if entries.has(url):
		until = maxf(until, float(entries[url].until))
	entries[url] = {"failures": failures, "until": until, "error": info}
