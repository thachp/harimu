## #1729. Stub WebSocketPeer for WorldFeed tests: same methods and properties the feed uses, no network.
## A test sets ready_state, pushes server frames with push(), and reads what the client sent from sent.
extends RefCounted

var supported_protocols := PackedStringArray()
var handshake_headers := PackedStringArray()
var url := ""
var connect_result := OK
var ready_state := WebSocketPeer.STATE_CLOSED
var close_code := -1
var closed_with := -1
var inbox: Array = []
var sent: Array = []
var polls := 0


func connect_to_url(p_url: String, _tls: Variant = null) -> Error:
	url = p_url
	if connect_result == OK:
		ready_state = WebSocketPeer.STATE_CONNECTING
	return connect_result


func poll() -> void:
	polls += 1


func get_ready_state() -> int:
	return ready_state


func get_available_packet_count() -> int:
	return inbox.size() if ready_state == WebSocketPeer.STATE_OPEN else 0


func get_packet() -> PackedByteArray:
	return str(inbox.pop_front()).to_utf8_buffer()


func send_text(text: String) -> Error:
	sent.append(text)
	return OK


func close(code := 1000, _reason := "") -> void:
	closed_with = code
	ready_state = WebSocketPeer.STATE_CLOSED


func get_close_code() -> int:
	return close_code


## A server text frame: a String as is, anything else as JSON.
func push(message: Variant) -> void:
	inbox.append(message if typeof(message) == TYPE_STRING else JSON.stringify(message))
