from compiler import visible_result
from courses import requires_pass


def test_requires_pass_includes_tested_code_lessons():
    version = {"completion": {}}
    assert requires_pass(version, {"type": "quiz"}) is True
    assert requires_pass(version, {"type": "exam"}) is True
    assert requires_pass(version, {"type": "article"}) is False
    assert requires_pass(version, {"type": "code", "code": {"language": "python"}}) is False
    assert requires_pass(
        version,
        {"type": "code", "code": {"language": "python", "sampleTests": [{"input": "", "expected": "1"}]}},
    ) is True
    assert requires_pass(
        {"completion": {"code": False}},
        {"type": "code", "code": {"language": "python", "sampleTests": [{"input": "", "expected": "1"}]}},
    ) is False


def test_visible_result_includes_time_and_memory():
    row = {
        "status": {"description": "Accepted"},
        "stdout": "aGVsbG8K",
        "stderr": "",
        "compile_output": "",
        "time": "0.012",
        "memory": 4096,
    }
    res = visible_result(row)
    assert res["status"] == "Accepted"
    assert res["stdout"] == "hello\n"
    assert res["time"] == "0.012"
    assert res["memory"] == 4096
