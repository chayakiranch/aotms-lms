from contextlib import contextmanager
from datetime import date
from json import loads

from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from course_certificates import certificate_requirements, issue_certificate, register_certificates
from courses import requires_pass


def test_demo_certificate_verification_and_download():
    from course_certificates import DEMO_CERTIFICATE_CODE

    def unavailable_database():
        raise AssertionError("Demo certificates do not use student records")

    app = FastAPI()
    register_certificates(app, lambda: {}, unavailable_database, requires_pass, lambda: {})
    client = TestClient(app)
    path = "/api/v1/certificates/" + DEMO_CERTIFICATE_CODE
    assert client.get(path).json()["demo"] is True
    assert client.get(path + "/png").content.startswith(b"\x89PNG")
    assert client.get(path + "/pdf").content.startswith(b"%PDF")
    assert client.get(path + "/invalid").status_code == 404


def test_course_completion_and_verification():
    version = {
        "title": "Python for Beginners",
        "completion": {"certificate": True},
        "curriculum": [{"title": "Intro", "lessons": [
            {"id": "reading", "title": "Read", "type": "article"},
            {"id": "quiz", "title": "Try it", "type": "quiz"},
            {"id": "extra", "title": "Extra", "type": "video", "requiredForCertificate": False},
        ]}],
    }
    assert [item["id"] for item in certificate_requirements(version, requires_pass)] == ["reading", "quiz"]

    class Cursor:
        progress = []
        records = {}
        revoked = set()

        def execute(self, query, args):
            query = query.lower()
            self.rows = []
            if "set_config" in query:
                return
            if "select c.published" in query:
                if args not in self.records:
                    self.rows = [(version, "Student Name", "fallback")]
            elif "from lms.lesson_progress" in query:
                self.rows = self.progress
            elif "insert into lms.issued_certificates" in query:
                code, owner, course, title, kind, name, issued, template, revision = args
                self.records.setdefault((owner, course), (code, title, kind, name, issued, loads(template), revision))
            elif "where user_id=%s::uuid and code=%s" in query:
                self.rows = [row for (owner, _), row in self.records.items() if (owner, row[0]) == args and row[0] not in self.revoked]
            elif query.startswith("update"):
                revoke, _, reason, code = args
                for row in self.records.values():
                    if row[0] == code:
                        if revoke:
                            self.revoked.add(code)
                        else:
                            self.revoked.discard(code)
                        self.rows = [(code, row[1], row[3], row[4], revoke)]
            elif "limit %s offset %s" in query:
                self.rows = [(row[0], row[1], row[3], row[4], row[0] in self.revoked)
                             for row in self.records.values()]
            elif "where code=%s" in query:
                self.rows = [(*row, row[0] in self.revoked) for row in self.records.values() if row[0] == args[0]]
            elif "where user_id=%s::uuid" in query:
                self.rows = [row for (owner, _), row in self.records.items() if owner == args[0] and row[0] not in self.revoked]
            else:
                raise AssertionError(query)

        def fetchone(self):
            return self.rows[0] if self.rows else None

        def fetchall(self):
            return self.rows

    cursor = Cursor()

    @contextmanager
    def database():
        yield cursor

    def current_user(authorization: str | None = Header(default=None)):
        if authorization not in ("Bearer student", "Bearer other"):
            raise HTTPException(401)
        return {"id": authorization.split()[1]}

    def require_admin(authorization: str | None = Header(default=None)):
        if authorization != "Bearer admin":
            raise HTTPException(403)
        return {"id": "admin"}

    app = FastAPI()
    register_certificates(app, current_user, database, requires_pass, require_admin)
    client = TestClient(app)
    owner = {"Authorization": "Bearer student"}
    for progress in ([], [("reading", True, False), ("quiz", True, False)]):
        cursor.progress = progress
        issue_certificate(cursor, "student", "python", requires_pass)
        assert client.get("/api/v1/me/certificates", headers=owner).json() == []

    cursor.progress[-1] = ("quiz", True, True)
    issue_certificate(cursor, "student", "python", requires_pass)
    issue_certificate(cursor, "student", "python", requires_pass)
    record, = client.get("/api/v1/me/certificates", headers=owner).json()
    assert record["completed"] == date.fromisoformat(record["completed"]).isoformat()
    version["title"] = "Renamed after issuance"
    code = record["id"]
    path = f"/api/v1/me/certificates/{code}"
    assert client.get(path + "/pdf", headers=owner).content.startswith(b"%PDF")
    assert client.get(path + "/png", headers=owner).content.startswith(b"\x89PNG")
    assert client.get(path + "/pdf").status_code == 401
    assert client.get(path + "/pdf", headers={"Authorization": "Bearer other"}).status_code == 404
    verified = client.get(f"/api/v1/certificates/{code}").json()
    assert verified == {"id": code, "course": "Python for Beginners", "recipient": "Student Name",
                        "completed": record["completed"]}
    public_file = f"/api/v1/certificates/{code}"
    assert client.get(public_file + "/png").content.startswith(b"\x89PNG")
    assert client.get(public_file + "/pdf").content.startswith(b"%PDF")
    assert client.get(public_file + "/pdf").headers["content-disposition"].startswith("attachment")
    admin = {"Authorization": "Bearer admin"}
    management = "/api/v1/admin/certificates"
    assert client.get(management, headers=owner).status_code == 403
    assert client.get(management, headers=admin).json()[0]["status"] == "Issued"
    action = f"{management}/{code}"
    assert client.patch(action, headers=owner, json={"revoked": True}).status_code == 403
    assert client.patch(action, headers=admin, json={"revoked": True}).status_code == 422
    assert client.patch(action, headers=admin, json={"revoked": True, "reason": "Verification test"}).json()["status"] == "Revoked"
    assert client.get(public_file + "/png").status_code == 404
    assert client.get(public_file + "/pdf").status_code == 404
    assert client.get(path + "/pdf", headers=owner).status_code == 404
    assert client.get("/api/v1/me/certificates", headers=owner).json() == []
    issue_certificate(cursor, "student", "python", requires_pass)
    assert len(cursor.records) == 1
    assert client.get(f"/api/v1/certificates/{code}").json() == {"id": code, "status": "revoked"}
    assert client.patch(action, headers=admin, json={"revoked": False}).json()["status"] == "Issued"
    assert client.get(f"/api/v1/certificates/{code}").json() == verified
