import pytest
from fastapi import HTTPException

from courses import lesson_summary, publication_data


def version(kind, sample):
    return {
        "title": "Course", "intro": "Introduction", "access": "free", "enrollment": "open",
        "curriculum": [{"id": "module", "title": "Module", "lessons": [
            {"id": "lesson", "title": "Lesson", "type": kind, "sample": sample}
        ]}]
    }


@pytest.mark.parametrize("kind", ["article", "pdf", "code", "quiz", "exam"])
def test_non_video_cannot_be_published_as_free_preview(kind):
    with pytest.raises(HTTPException) as error:
        publication_data(version(kind, True))
    assert error.value.status_code == 422


def test_video_preview_is_allowed():
    assert publication_data(version("video", True))["curriculum"][0]["lessons"][0]["sample"]


def test_legacy_non_video_preview_is_hidden_from_public_summary():
    lesson = publication_data(version("article", False))["curriculum"][0]["lessons"][0]
    lesson["sample"] = True
    assert lesson_summary(lesson)["sample"] is False
