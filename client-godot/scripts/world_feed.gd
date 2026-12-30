## #1729 realtime world feed (P2, Refs #1727). Off by default.
## Gate: world/live=true AND the GET /api/version response carries "Harimu-Protocol: 1" AND its features map has "realtimeWorld"
## set to the boolean true (the same map-bool rule as "world-read-pure", WorldSource.has_feature). --offline, shot and bench stay off.
## Transport (server code on dev: lib/realtime-world.ts, lib/world-realtime-do.ts, harimu-docs client-protocol-spec §7.2):
##   one WebSocket to GET /api/realtime (wss:// for https), subprotocol harimu.v1 offered (echoed, not required), no auth for topic world.
##   The server sends hello (no topic) on connect. The client sends {"v":1,"type":"subscribe","topics":["world"]}; the server answers
##   world.snapshot (topic world, seq 1) then one world.headline per current news item (seq 2..n).
##   Keepalive: the text "ping" every hello.heartbeatMs (20 s); the runtime answers the text "pong". The server closes a socket idle
##   for 5 minutes with code 4000 "idle".
## Delivery (§7.2): at most once, in order per topic. A headline whose seq is not above the last one is a duplicate and is dropped.
## A gap sends {"v":1,"type":"resync","topic":"world"} and re-reads GET /api/world/snapshot over HTTPS; the gap headline is kept.
## Reconnect with jittered backoff from 1 s, capped at 30 s. After MAX_ATTEMPTS failed connects in a row the client reads
## GET /api/world/snapshot over HTTPS, and re-reads it every 60 s while the socket is down. It keeps trying the socket.
## step() is called once a frame and never waits: WebSocketPeer and HTTPRequest are polled, so the walk never blocks.
class_name WorldFeed
extends RefCounted

signal snapshot_received(envelope: Dictionary)
signal headline_received(item: Dictionary)
## #1729 city presence: a city.presence payload for city_topic, or {} when it is cleared (socket lost, refused, stopped).
signal presence_received(data: Dictionary)

const FEATURE := "realtimeWorld"
const PATH := "/api/realtime"
const SNAPSHOT_PATH := "/api/world/snapshot"
const SUBPROTOCOL := "harimu.v1"
const TOPIC := "world"
const BACKOFF_START := 1.0
const BACKOFF_CAP := 30.0
const MAX_ATTEMPTS := 3
const HEARTBEAT_DEFAULT := 20.0
const CONNECT_TIMEOUT := 10.0
const FALLBACK_REFRESH := 60.0
const HEADLINES_KEEP := 64
## City presence (ARC rulings 7790574720, 7788690170): topic city:<bare lowercase slug>, gated on realtimeCity, never realtimePresence.
const CITY_FEATURE := "realtimeCity"
const CITY_PREFIX := "city:"
## Members kept from a roster (the server caps it at 50).
const PRESENCE_KEEP := 50

## off, connecting, open (subscribed, waiting for the snapshot), live, waiting (backoff before the next connect).
var state := "off"
var off_reason := ""
var lost_reason := ""
## Set by stop(); a stopped feed does not connect, reconnect or read over HTTPS.
var stopped := false
var base_url := WorldSource.DEFAULT_BASE_URL
var timeout := WorldSource.DEFAULT_TIMEOUT
## Test seams. socket_factory: Callable() -> a WebSocketPeer or a stub with the same methods. http_transport: Callable(host) -> an
## HTTPRequest or a stub. jitter: Callable(seconds) -> seconds. Empty means the real thing.
var socket_factory := Callable()
var http_transport := Callable()
var http_errors: RefCounted = load("res://scripts/http_errors.gd").new()
var jitter := Callable()
var socket: Variant = null
var snapshot: Dictionary = {}
## "socket" or "http": where the current snapshot came from.
var snapshot_origin := ""
## The last HEADLINES_KEEP socket headlines, oldest first (bounded, QA3 nit on #1773).
var headlines: Array = []
var last_seq := 0
var have_snapshot := false
var heartbeat := HEARTBEAT_DEFAULT
var attempts := 0
var connects := 0
var wait_left := 0.0
var since_ping := 0.0
var connect_elapsed := 0.0
var duplicates := 0
var gaps := 0
var resyncs := 0
var before_snapshot := 0
var skipped := 0
var fallback_active := false
var fallback_left := 0.0
var http_reads := 0
var http_ok := 0
var http_error := ""
var last_error := ""
var _http_busy := false
var _host: Node = null
## "" until follow_city() opens the presence gate. presence_reason says why it stays off.
var city_topic := ""
var presence_reason := "presence off"
var presence_refused := ""
var city_seq := 0
## #1729 U3: chat on the same city topic, only when features.realtimeCityChat is the boolean true. Off by default.
signal chat_received(envelope: Dictionary)
signal chat_reread_needed(topic: String)
var city_chat_enabled := false
var city_chat: RefCounted = load("res://scripts/city_chat.gd").new()
var city_subscribed := false
var presence: Dictionary = {}
## #1729 nation:<slug> (lib/realtime-nation.ts, #1785): public nation.snapshot {asOf, gameDay, nation, wars, treaties}.
signal nation_received(data: Dictionary)
const NATION_SLUGS := ["kindle", "korund", "aurelle", "fulmara", "meridian", "confluence", "ilmar", "hoarvale", "veldwood", "varkand"]
var nation_topic := ""
var nation_reason := "nation off"
var nation_refused := ""
var nation_seq := 0
var nation_subscribed := false
var nation_data: Dictionary = {}


## Why city presence stays off, or "" when it may subscribe: world/live, not offline, Harimu-Protocol: 1, a signed-in session
## (the Godot client has none today, so it stays off) and features.realtimeCity == true (strict bool).
static func city_gate(live: bool, offline: bool, protocol: String, features: Variant, signed_in: bool) -> String:
	var world := gate(live, offline, protocol, {"realtimeWorld": true})
	if world != "":
		return world.replace("realtime off", "presence off")
	if not signed_in:
		return "presence off (signed out)"
	if not WorldSource.has_feature(features, CITY_FEATURE):
		return "presence off (features lack realtimeCity: true)"
	return ""


## city:<bare lowercase slug> from the capital's name, as lib/cities.ts slug(): lower case, runs of other characters become "-".
static func city_topic_for(capital: String) -> String:
	var slug := ""
	for c in capital.to_lower():
		if (c >= "a" and c <= "z") or (c >= "0" and c <= "9"):
			slug += c
		elif not slug.ends_with("-"):
			slug += "-"
	slug = slug.trim_suffix("-")
	return CITY_PREFIX + slug if slug != "" and slug.length() <= 64 else ""


## Why nation updates stay off, or "" when it may subscribe: same gates as city presence, with features.realtimeNation == true.
static func nation_gate(live: bool, offline: bool, protocol: String, features: Variant, signed_in: bool) -> String:
	var city := city_gate(live, offline, protocol, {"realtimeCity": true}, signed_in).replace("presence", "nation")
	if city != "":
		return city
	if not WorldSource.has_feature(features, "realtimeNation"):
		return "nation off (features lack realtimeNation: true)"
	return ""


func follow_nation(nation: String, gate_reason: String) -> void:
	nation_reason = gate_reason
	var next := "nation:" + nation if gate_reason == "" and nation in NATION_SLUGS else ""
	if next != nation_topic:
		# Nation switch: leave the old topic (nation unsubscribe is supported and sends nothing back) and drop its state.
		if nation_topic != "" and nation_subscribed and state in ["open", "live"]:
			_send({"v": 1, "type": "unsubscribe", "topics": [nation_topic]})
		nation_subscribed = false
		nation_refused = ""
		_clear_nation()
	nation_topic = next
	if nation_topic != "" and state in ["open", "live"]:
		_subscribe_nation()


func _subscribe_nation() -> void:
	nation_seq = 0
	nation_subscribed = true
	_send({"v": 1, "type": "subscribe", "topics": [nation_topic]})


func _clear_nation() -> void:
	nation_subscribed = false
	if not nation_data.is_empty():
		nation_data = {}
		nation_received.emit(nation_data)


func _on_nation_snapshot(envelope: Dictionary, seq: int) -> void:
	var data: Variant = envelope.data
	if envelope.get("topic") != nation_topic or nation_topic == "" or nation_refused != "" or typeof(data) != TYPE_DICTIONARY \
			or typeof(data.get("nation")) != TYPE_DICTIONARY or typeof(data.get("wars")) != TYPE_ARRAY or typeof(data.get("treaties")) != TYPE_ARRAY:
		skipped += 1
		return
	if seq <= nation_seq:
		duplicates += 1
		return
	nation_seq = seq
	nation_data = data.duplicate()
	nation_received.emit(nation_data)


## Opens the presence gate for the capital's city. Subscribes now if the socket is open, otherwise when it next opens.
func follow_city(capital: String, gate_reason: String) -> void:
	presence_reason = gate_reason
	var next := "" if gate_reason != "" else city_topic_for(capital)
	# Capital switch: leave the old city topic before following the new one (lib/realtime-city.ts).
	if next != city_topic:
		if city_topic != "" and city_subscribed and state in ["open", "live"]:
			_send({"v": 1, "type": "unsubscribe", "topics": [city_topic]})
		city_chat.set_city(next.trim_prefix(CITY_PREFIX))
		city_subscribed = false
		presence_refused = ""
		_clear_presence()
	city_topic = next
	if city_topic != "" and state in ["open", "live"]:
		_subscribe_city()


func _subscribe_city() -> void:
	city_seq = 0
	city_subscribed = true
	_send({"v": 1, "type": "subscribe", "topics": [city_topic]})


func set_city_chat_features(features: Variant) -> void:
	city_chat_enabled = WorldSource.has_feature(features, "realtimeCityChat")


func _city_chat_resync() -> void:
	gaps += 1
	resyncs += 1
	city_chat.begin_read()
	_send({"v": 1, "type": "resync", "topic": city_topic})
	chat_reread_needed.emit(city_topic)


func _on_city_chat(envelope: Dictionary, seq: Variant) -> void:
	var data: Variant = envelope.data
	if not city_chat_enabled or city_topic == "" or presence_refused != "" or envelope.get("topic") != city_topic \
			or typeof(data) != TYPE_DICTIONARY or typeof(data.get("cityId")) != TYPE_STRING \
			or envelope.get("topic") != CITY_PREFIX + str(data.get("cityId")) \
			or not (typeof(seq) in [TYPE_FLOAT, TYPE_INT]) or float(seq) < 1.0 or float(envelope.v) != 1.0:
		skipped += 1
		return
	var n := int(seq)
	if n <= city_seq:
		duplicates += 1
		return
	var gap := n > city_seq + 1
	city_seq = n
	var topic := city_topic
	if gap:
		_city_chat_resync()
		if city_topic != topic or presence_refused != "":
			return
	city_chat.apply(envelope)
	if city_topic == topic and presence_refused == "":
		chat_received.emit(envelope)


func _clear_presence() -> void:
	city_subscribed = false
	if not presence.is_empty():
		presence = {}
		presence_received.emit(presence)


func _on_city_presence(envelope: Dictionary, seq: int) -> void:
	var data: Variant = envelope.data
	if envelope.get("topic") != city_topic or city_topic == "" or presence_refused != "" or typeof(data) != TYPE_DICTIONARY \
			or typeof(data.get("members")) != TYPE_ARRAY or not (typeof(data.get("count")) in [TYPE_FLOAT, TYPE_INT]):
		skipped += 1
		return
	if seq <= city_seq:
		duplicates += 1
		return
	# A roster is full state, so a gap only means missed updates: keep the newest.
	if city_chat_enabled and seq > city_seq + 1:
		city_seq = seq
		_city_chat_resync()
		if city_topic != envelope.get("topic") or presence_refused != "":
			return
	city_seq = seq
	presence = data.duplicate()
	presence.members = presence.members.filter(func(m): return typeof(m) == TYPE_DICTIONARY).slice(0, PRESENCE_KEEP)
	presence_received.emit(presence)


static func from_settings() -> WorldFeed:
	var feed := WorldFeed.new()
	feed.base_url = str(WorldSource.setting("base_url", WorldSource.DEFAULT_BASE_URL)).trim_suffix("/")
	feed.timeout = float(WorldSource.setting("timeout_seconds", WorldSource.DEFAULT_TIMEOUT))
	return feed


## Why realtime stays off, or "" when the gate is open. protocol is the version response's Harimu-Protocol header ("" if none).
static func gate(live: bool, offline: bool, protocol: String, features: Variant) -> String:
	if not live:
		return "realtime off (world/live=false)"
	if offline:
		return "realtime off (offline, shot or bench)"
	if protocol != WorldSource.PROTOCOL_VERSION:
		return "realtime off (version response has no Harimu-Protocol: 1 header)"
	if not WorldSource.has_feature(features, FEATURE):
		return "realtime off (features lack realtimeWorld: true)"
	return ""


static func socket_url(base: String) -> String:
	if base.begins_with("https://"):
		return "wss://" + base.substr(8) + PATH
	if base.begins_with("http://"):
		return "ws://" + base.substr(7) + PATH
	return base + PATH


## Delay before connect attempt n+1 after n failures in a row, before jitter: 1, 2, 4, 8, 16, 30, 30 ...
static func backoff(failures: int) -> float:
	return minf(BACKOFF_CAP, BACKOFF_START * pow(2.0, maxi(failures, 1) - 1))


func start(host: Node, gate_reason: String) -> void:
	_host = host
	stopped = false
	if gate_reason != "":
		state = "off"
		off_reason = gate_reason
		return
	off_reason = ""
	_connect()


## Closes the socket and stops reconnecting and the HTTPS fallback. The scene calls it when it leaves the tree.
func stop() -> void:
	stopped = true
	if socket != null:
		socket.close(1000, "bye")
	socket = null
	state = "off"
	fallback_active = false
	_clear_presence()
	_clear_nation()


func _connect() -> void:
	socket = socket_factory.call() if socket_factory.is_valid() else WebSocketPeer.new()
	socket.supported_protocols = PackedStringArray([SUBPROTOCOL])
	socket.handshake_headers = PackedStringArray([WorldSource.PROTOCOL_HEADER + ": " + WorldSource.PROTOCOL_VERSION])
	connects += 1
	connect_elapsed = 0.0
	# A new subscription starts the topic at seq 1, with the snapshot first.
	have_snapshot = false
	last_seq = 0
	state = "connecting"
	var error: int = socket.connect_to_url(socket_url(base_url))
	if error != OK:
		_on_lost("connect error %d" % error)


## Once a frame. Never waits.
func step(delta: float) -> void:
	if stopped:
		return
	match state:
		"connecting", "open", "live":
			_poll_socket(delta)
		"waiting":
			wait_left -= delta
			if wait_left <= 0.0:
				_connect()
	if fallback_active and state != "off":
		fallback_left -= delta
		if fallback_left <= 0.0:
			read_snapshot()


func _poll_socket(delta: float) -> void:
	socket.poll()
	var ready: int = socket.get_ready_state()
	if ready == WebSocketPeer.STATE_OPEN:
		if state == "connecting":
			state = "open"
			since_ping = 0.0
			_send({"v": 1, "type": "subscribe", "topics": [TOPIC]})
			if city_topic != "" and presence_refused == "":
				_subscribe_city()
			if nation_topic != "" and nation_refused == "":
				_subscribe_nation()
		while socket != null and socket.get_available_packet_count() > 0:
			var packet: PackedByteArray = socket.get_packet()
			_on_text(packet.get_string_from_utf8())
		if socket == null:
			return
		since_ping += delta
		if since_ping >= heartbeat:
			since_ping = 0.0
			socket.send_text("ping")
	elif ready == WebSocketPeer.STATE_CONNECTING:
		connect_elapsed += delta
		if connect_elapsed >= CONNECT_TIMEOUT:
			socket.close(1000, "timeout")
			_on_lost("connect timeout")
	elif ready == WebSocketPeer.STATE_CLOSED:
		_on_lost("closed %d" % socket.get_close_code())


func _send(message: Dictionary) -> void:
	if socket != null:
		socket.send_text(JSON.stringify(message))


func _on_lost(reason: String) -> void:
	# A socket that delivered a snapshot was a working connection: the failure count starts again.
	if have_snapshot:
		attempts = 0
	socket = null
	have_snapshot = false
	_clear_presence()
	_clear_nation()
	attempts += 1
	lost_reason = reason
	if attempts >= MAX_ATTEMPTS and not fallback_active:
		fallback_active = true
		read_snapshot()
	var delay := backoff(attempts)
	wait_left = jitter.call(delay) if jitter.is_valid() else delay * randf_range(0.75, 1.0)
	state = "waiting"


## One text frame from the server. Unknown types, a newer major and frames that are not §7.2 envelopes are skipped (#1750).
func _on_text(text: String) -> void:
	if text == "pong":
		return
	var parsed: Variant = JSON.parse_string(text)
	if typeof(parsed) != TYPE_DICTIONARY or not parsed.has("v") or not parsed.has("data") or typeof(parsed.get("type")) != TYPE_STRING:
		skipped += 1
		return
	var v: Variant = parsed.v
	var seq: Variant = parsed.get("seq")
	if not (typeof(v) in [TYPE_FLOAT, TYPE_INT]) or float(v) < 1.0 or float(v) > WorldSource.SUPPORTED_MAJOR:
		skipped += 1
		return
	match parsed.type:
		"hello":
			var data: Variant = parsed.data
			if typeof(data) == TYPE_DICTIONARY and typeof(data.get("heartbeatMs")) in [TYPE_FLOAT, TYPE_INT]:
				heartbeat = clampf(float(data.heartbeatMs) / 1000.0, 5.0, 60.0)
		"pong":
			pass
		"error":
			var data: Variant = parsed.data
			last_error = str(data.get("error", "")) if typeof(data) == TYPE_DICTIONARY else "error"
			# unauthorized / forbidden on the city subscribe: stop following the city quietly. No retry, no reconnect.
			# #1791: with realtimeErrorTopic on, an error about one requested topic carries that topic at the top level.
			# A city:/nation: topic refuses only that topic, and only if it is the one followed now (a stale slug is ignored).
			# No topic, an empty or non-string topic, or another topic (world) keeps the old behaviour: refuse both.
			var et: Variant = parsed.get("topic")
			var scoped: bool = typeof(et) == TYPE_STRING and (et.begins_with("city:") or et.begins_with("nation:"))
			if city_subscribed and typeof(data) == TYPE_DICTIONARY and data.get("reason") in ["unauthorized", "forbidden"] and (not scoped or et == city_topic):
				presence_refused = str(data.reason)
				_clear_presence()
			if nation_subscribed and typeof(data) == TYPE_DICTIONARY and data.get("reason") in ["unauthorized", "forbidden"] and (not scoped or et == nation_topic):
				nation_refused = str(data.reason)
				_clear_nation()
		"resync":
			if parsed.get("topic") == TOPIC:
				_resync()
		"nation.snapshot":
			if not (typeof(seq) in [TYPE_FLOAT, TYPE_INT]) or float(seq) < 1.0:
				skipped += 1
			else:
				_on_nation_snapshot(parsed, int(seq))
		"city.presence":
			if not (typeof(seq) in [TYPE_FLOAT, TYPE_INT]) or float(seq) < 1.0:
				skipped += 1
			else:
				_on_city_presence(parsed, int(seq))
		"chat.message", "chat.deleted":
			_on_city_chat(parsed, seq)
		"world.snapshot", "world.headline":
			if parsed.get("topic") != TOPIC or not (typeof(seq) in [TYPE_FLOAT, TYPE_INT]) or float(seq) < 1.0:
				skipped += 1
			elif parsed.type == "world.snapshot":
				_on_snapshot(parsed)
			else:
				_on_headline(parsed, int(seq))
		_:
			skipped += 1


## The snapshot is recognised by its type, not its seq (§7.2), and sets the topic's baseline seq.
func _on_snapshot(envelope: Dictionary) -> void:
	have_snapshot = true
	last_seq = int(envelope.seq)
	snapshot = envelope
	snapshot_origin = "socket"
	attempts = 0
	fallback_active = false
	state = "live"
	snapshot_received.emit(envelope)


func _on_headline(envelope: Dictionary, seq: int) -> void:
	if not have_snapshot:
		# §7.2: the snapshot is the first message on topic world after a subscribe.
		before_snapshot += 1
		return
	if seq <= last_seq:
		duplicates += 1
		return
	if seq > last_seq + 1:
		gaps += 1
		_resync()
	last_seq = seq
	if typeof(envelope.data) == TYPE_DICTIONARY:
		headlines.append(envelope.data)
		while headlines.size() > HEADLINES_KEEP:
			headlines.pop_front()
		headline_received.emit(envelope.data)


func _resync() -> void:
	resyncs += 1
	_send({"v": 1, "type": "resync", "topic": TOPIC})
	read_snapshot()


## GET /api/world/snapshot with Harimu-Protocol: 1. Accepted only with a 200, a "Harimu-Protocol: 1" response header and the
## World Dashboard snapshot shape {asOf, news[] ...}; then it becomes the snapshot and its news[] items go to headline_received.
func read_snapshot() -> void:
	if stopped:
		return
	var wait: float = http_errors.remaining(base_url + SNAPSHOT_PATH)
	if wait > 0.0:
		# Resumed by the existing fallback loop after the wait; no extra timer.
		fallback_left = wait
		return
	fallback_left = FALLBACK_REFRESH
	if _http_busy or _host == null or not is_instance_valid(_host):
		return
	_http_busy = true
	http_reads += 1
	var request: Node = http_transport.call(_host) if http_transport.is_valid() else HTTPRequest.new()
	request.timeout = timeout
	request.request_completed.connect(_on_snapshot_read.bind(request))
	if request.get_parent() == null:
		_host.add_child(request)
	var error: int = request.request(base_url + SNAPSHOT_PATH, PackedStringArray([WorldSource.PROTOCOL_HEADER + ": " + WorldSource.PROTOCOL_VERSION, "Accept: application/json"]))
	if error != OK:
		_http_busy = false
		http_error = "snapshot request error %d" % error
		request.queue_free()


static func snapshot_refusal(result: int, code: int, headers: PackedStringArray, body: PackedByteArray) -> String:
	if result != HTTPRequest.RESULT_SUCCESS:
		return "snapshot request failed (result %d)" % result
	if code != 200:
		return "snapshot HTTP %d" % code
	if WorldSource.response_protocol(headers) != WorldSource.PROTOCOL_VERSION:
		return "snapshot response has no Harimu-Protocol: 1 header"
	var parsed: Variant = JSON.parse_string(body.get_string_from_utf8())
	if typeof(parsed) != TYPE_DICTIONARY or typeof(parsed.get("news")) != TYPE_ARRAY or not (typeof(parsed.get("asOf")) in [TYPE_FLOAT, TYPE_INT]):
		return "snapshot bad shape"
	return ""


func _on_snapshot_read(result: int, code: int, headers: PackedStringArray, body: PackedByteArray, request: Node) -> void:
	_http_busy = false
	if stopped:
		if is_instance_valid(request):
			request.queue_free()
		return
	if is_instance_valid(request):
		request.queue_free()
	http_errors.record(base_url + SNAPSHOT_PATH, result, code, headers, body)
	var refusal := snapshot_refusal(result, code, headers, body)
	if refusal != "":
		http_error = refusal
		return
	var data: Dictionary = JSON.parse_string(body.get_string_from_utf8())
	http_ok += 1
	http_error = ""
	# Wrapped as the world.snapshot envelope the socket would send. The topic's seq is not changed by an HTTPS read.
	var envelope := {"v": 1, "type": "world.snapshot", "topic": TOPIC, "seq": 1, "at": data.asOf, "data": data}
	if not have_snapshot:
		snapshot = envelope
		snapshot_origin = "http"
	snapshot_received.emit(envelope)
	for item in data.news:
		if typeof(item) == TYPE_DICTIONARY:
			headline_received.emit(item)
