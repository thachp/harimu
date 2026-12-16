## #1729. Stub transport for WorldSource.load_live: records the request and answers later with a canned response. No network.
extends Node

signal request_completed(result: int, response_code: int, headers: PackedStringArray, body: PackedByteArray)

var timeout := 0.0
var calls := 0
var url := ""
var headers := PackedStringArray()
var reply := {}


func request(p_url: String, custom_headers := PackedStringArray(), _method := 0, _body := "") -> Error:
	calls += 1
	url = p_url
	headers = custom_headers
	if not reply.is_empty():
		_answer.call_deferred()
	return OK


func answer(result: int, code: int, response_headers: PackedStringArray, body: String) -> void:
	reply = {"result": result, "code": code, "headers": response_headers, "body": body}
	if calls > 0:
		_answer.call_deferred()


func _answer() -> void:
	request_completed.emit(reply.result, reply.code, reply.headers, reply.body.to_utf8_buffer())
