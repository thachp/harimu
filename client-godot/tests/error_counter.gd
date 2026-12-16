## Counts SCRIPT ERROR lines logged during the test run, so the suite fails if any happens (QA3 nit).
extends Logger

var script_errors := 0
var messages: Array[String] = []


func _log_error(function: String, file: String, line: int, code: String, rationale: String, editor_notify: bool, error_type: int, script_backtraces: Array[ScriptBacktrace]) -> void:
	if error_type == Logger.ERROR_TYPE_SCRIPT:
		script_errors += 1
		messages.append("%s:%d %s %s" % [file, line, code, rationale])
