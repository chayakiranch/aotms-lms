import pytest
from fastapi import HTTPException

from courses import publication_data, practice_questions
from final_exams import exam_rules


def course_with_bank(count=3):
    bank = [{"id": f"q{i}", "text": f"Question {i}", "choices": ["A", "B"], "correct": 0}
            for i in range(5)]
    return {
        "title": "Course", "intro": "Introduction", "access": "free", "enrollment": "open",
        "questionBank": bank,
        "curriculum": [{"id": "module", "title": "Module", "lessons": [{
            "id": "exam", "title": "Final exam", "type": "exam",
            "assessment": {"bankMode": "course", "count": count, "questions": []}
        }]}]
    }


def test_exam_publishes_entire_current_bank_and_configured_count():
    version = publication_data(course_with_bank())
    lesson = version["curriculum"][0]["lessons"][0]
    assert len(practice_questions(lesson)) == 5
    assert exam_rules(lesson, practice_questions)["count"] == 3


@pytest.mark.parametrize("count", [0, -1, 6, True, "3"])
def test_invalid_exam_count_is_rejected(count):
    with pytest.raises(HTTPException) as error:
        publication_data(course_with_bank(count))
    assert error.value.status_code == 422


def test_duplicate_bank_ids_are_rejected():
    version = course_with_bank()
    version["questionBank"][1]["id"] = "q0"
    with pytest.raises(HTTPException):
        publication_data(version)
