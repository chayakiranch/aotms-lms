from fastapi.testclient import TestClient

from main import app


def test_missing_student_page_returns_branded_404():
    # FIX: QA-002 — missing documents retain a real HTTP 404.
    client = TestClient(app)
    for path in ("/student/html/missing-page.html", "/student/missing-page"):
        response = client.get(path)
        assert response.status_code == 404
        assert response.headers["content-type"].startswith("text/html")
        assert "Page not found" in response.text


def test_missing_api_and_assets_keep_json_errors():
    # FIX: QA-002 — do not rewrite API or asset errors as HTML.
    client = TestClient(app)
    for path in ("/api/v1/qa-missing", "/student/js/qa-missing.js"):
        response = client.get(path)
        assert response.status_code == 404
        assert response.headers["content-type"].startswith("application/json")


def test_unknown_student_document_with_extension():
    # FIX: QA-002 — browser document navigation also handles unfamiliar suffixes.
    response = TestClient(app).get("/student/unknown.page", headers={"Accept": "text/html"})
    assert response.status_code == 404
    assert response.headers["content-type"].startswith("text/html")
