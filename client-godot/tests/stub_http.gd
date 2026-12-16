## #1729. Stub transport for WorldSource: one stub per request, records the URL and headers, answers later with a canned response. No network.
## With a reply_map, a new stub is made for every request, so the version check and the world read can answer differently.
extends Node

signal request_completed(result: int, response_code: int, headers: PackedStringArray, body: PackedByteArray)

var timeout := 0.0
var calls := 0
var url := ""
var headers := PackedStringArray()
var reply := {}
## Shared across the stubs of one case: path suffix -> reply, and the list of URLs requested.
var reply_map := {}
var log: Array = []
var made: Array = []


func request(p_url: String, custom_headers := PackedStringArray(), _method := 0, _body := "") -> Error:
	calls += 1
	url = p_url
	headers = custom_headers
	log.append(p_url)
	if not reply_map.is_empty():
		for suffix in reply_map:
			if p_url.ends_with(suffix):
				reply = reply_map[suffix]
	if not reply.is_empty():
		_answer.call_deferred()
	return OK


func answer(result: int, code: int, response_headers: PackedStringArray, body: String) -> void:
	reply = {"result": result, "code": code, "headers": response_headers, "body": body}
	if calls > 0:
		_answer.call_deferred()


func _answer() -> void:
	request_completed.emit(reply.result, reply.code, reply.headers, reply.body.to_utf8_buffer())
