import base64
import json
import os
import time
from threading import BoundedSemaphore
from typing import Annotated
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from courses import CourseId, LessonId, course_cursor, learning_version, requires_pass
from course_certificates import issue_certificate

slots = BoundedSemaphore(3)
languages = {"python": 71, "javascript": 63, "c": 50, "cpp": 54, "java": 62}
labels = {"python": "Python", "javascript": "JavaScript", "c": "C", "cpp": "C++", "java": "Java"}


class Program(BaseModel):
    language: str
    source: Annotated[str, Field(min_length=1, max_length=16000)]
    stdin: Annotated[str, Field(max_length=4000)] = ""


class ExerciseRun(Program):
    mode: Annotated[str, Field(pattern="^(sample|submit)$")]


def request_judge(path, body=None):
    base = os.getenv("JUDGE0_URL", "").rstrip("/")
    parsed = urlsplit(base)
    if not parsed.hostname or parsed.scheme not in ("https", "http") or (
        parsed.scheme == "http" and parsed.hostname not in ("localhost", "127.0.0.1", "::1")
    ):
        raise HTTPException(503, "The code runner is not configured.")
    headers = {"Content-Type": "application/json"}
    if token := os.getenv("JUDGE0_API_KEY"):
        headers["X-RapidAPI-Key"] = token
        headers["X-RapidAPI-Host"] = parsed.hostname
    if token := os.getenv("JUDGE0_AUTH_TOKEN"):
        headers["X-Auth-Token"] = token
    try:
        with urlopen(Request(base + path, data=json.dumps(body).encode() if body is not None else None,
                             headers=headers), timeout=6) as response:
            return json.loads(response.read(512000))
    except HTTPError as error:
        if error.code == 429:
            raise HTTPException(429, "The code runner is busy. Try again shortly.") from None
        raise HTTPException(503, "The code runner could not accept the request.") from None
    except (URLError, TimeoutError, ValueError):
        raise HTTPException(503, "The code runner is temporarily unavailable.") from None


def encode(text):
    return base64.b64encode(text.encode()).decode()


def decode(value):
    return base64.b64decode(value or "").decode(errors="replace")


def execute(program, inputs):
    if program.language not in languages:
        raise HTTPException(422, "Choose a supported language.")
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "All code runners are busy. Try again shortly.")
    try:
        submissions = [{"source_code": encode(program.source), "language_id": languages[program.language],
                        "stdin": encode(stdin), "enable_network": False, "cpu_time_limit": 2,
                        "wall_time_limit": 5, "memory_limit": 128000, "max_file_size": 128} for stdin in inputs]
        queued = request_judge("/submissions/batch?base64_encoded=true", {"submissions": submissions})
        if not isinstance(queued, list) or len(queued) != len(inputs) or any(not row.get("token") for row in queued):
            raise HTTPException(503, "The code runner could not queue these tests.")
        tokens = [row["token"] for row in queued]
        query = urlencode({"tokens": ",".join(tokens), "base64_encoded": "true",
                           "fields": "token,status,stdout,stderr,compile_output,time,memory"})
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline:
            results = request_judge("/submissions/batch?" + query).get("submissions", [])
            by_token = {row["token"]: row for row in results if row.get("status", {}).get("id", 0) >= 3}
            if all(token in by_token for token in tokens):
                return [by_token[token] for token in tokens]
            time.sleep(.4)
        raise HTTPException(504, "The code runner did not finish in time.")
    finally:
        slots.release()


def visible_result(row):
    return {"status": row["status"]["description"], "stdout": decode(row.get("stdout"))[:8000],
            "stderr": decode(row.get("stderr"))[:8000], "compilerOutput": decode(row.get("compile_output"))[:8000],
            "time": row.get("time"), "memory": row.get("memory")}


def register_compiler(app, current_user):
    router = APIRouter(prefix="/api/v1", tags=["Compiler"])

    @router.get("/compiler/languages", dependencies=[Depends(current_user)])
    def compiler_languages():
        return [{"id": key, "name": name} for key, name in labels.items()]

    @router.post("/compiler/run", dependencies=[Depends(current_user)])
    def run(program: Program, response: Response):
        response.headers["Cache-Control"] = "no-store"
        return visible_result(execute(program, [program.stdin])[0])

    @router.get("/courses/{course_id}/lessons/{lesson_id}/submission")
    def latest_submission(course_id: CourseId, lesson_id: LessonId, response: Response, user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        _, enrolled, _ = learning_version(course_id, user["id"])
        if not enrolled:
            raise HTTPException(403, "Enroll in this course to view your submission.")
        with course_cursor() as cursor:
            cursor.execute(
                """select source_code, language, passed, total, created_at
                   from lms.coding_submissions
                   where user_id = %s::uuid and course_id = %s and lesson_id = %s
                   order by created_at desc, id desc limit 1""",
                (user["id"], course_id, lesson_id),
            )
            row = cursor.fetchone()
        if not row:
            return {"submission": None}
        return {"submission": {"sourceCode": row[0], "language": row[1], "passed": row[2], "total": row[3], "createdAt": row[4]}}

    @router.post("/courses/{course_id}/lessons/{lesson_id}/judge")
    def judge(course_id: CourseId, lesson_id: LessonId, program: ExerciseRun, response: Response,
              user=Depends(current_user)):
        response.headers["Cache-Control"] = "no-store"
        version, enrolled, published_at = learning_version(course_id, user["id"])
        if not enrolled:
            raise HTTPException(403, "Enroll in this course to grade an exercise.")
        lesson = next((item for module in version["curriculum"] for item in module["lessons"]
                       if item["id"] == lesson_id), None)
        if lesson is None or not (lesson["type"] == "code" or "code" in lesson.get("supportingTypes", [])):
            raise HTTPException(404, "Coding exercise not found.")
        config = lesson.get("code") or {}
        if program.language != config.get("language", "python"):
            raise HTTPException(422, "Use the exercise language.")
        samples = config.get("sampleTests") or []
        if not samples and config.get("expected"):
            samples = [{"input": config.get("input", ""), "expected": config["expected"]}]
        tests = samples + (config.get("hiddenTests") or [] if program.mode == "submit" else [])
        if not tests:
            raise HTTPException(422, "The instructor has not configured tests for this exercise.")
        results = execute(program, [case["input"] for case in tests])
        if any(row["status"]["id"] in (13, 14) for row in results):
            raise HTTPException(503, "The runner could not grade this attempt.")
        checks = [row["status"]["id"] == 3 and decode(row.get("stdout")).rstrip() == case["expected"].rstrip()
                  for row, case in zip(results, tests)]
        passed = sum(checks)
        if program.mode == "submit":
            with course_cursor() as cursor:
                cursor.execute(
                    """insert into lms.coding_submissions (user_id,course_id,lesson_id,published_at,passed,total,lesson_title,source_code,language,test_results)
                       select e.user_id,e.course_id,%s,c.published_at,%s,%s,%s,%s,%s,%s::jsonb
                       from lms.enrollments e join lms.courses c on c.id=e.course_id
                       where e.user_id=%s::uuid and e.course_id=%s and c.published_at=%s
                       and (e.expires_at is null or e.expires_at > now()) returning id""",
                    (lesson_id, passed, len(tests), lesson["title"], program.source, program.language,
                     json.dumps([{"number": i+1, "hidden": i>=len(samples), "passed": checks[i],
                                  "status": row["status"]["description"],
                                  **(visible_result(row) if i<len(samples) else {})} for i,row in enumerate(results)]),
                     user["id"], course_id, published_at),
                )
                if cursor.fetchone() is None:
                    raise HTTPException(409, "The course or enrollment changed. Reload and try again.")
                if passed == len(tests):
                    cursor.execute(
                        """insert into lms.lesson_progress (user_id, course_id, lesson_id, done, passed)
                           values (%s::uuid, %s, %s, true, true)
                           on conflict (user_id, course_id, lesson_id) do update set done = true, passed = true""",
                        (user["id"], course_id, lesson_id),
                    )
                    if (version.get("completion") or {}).get("certificate") is True:
                        issue_certificate(cursor, user["id"], course_id, requires_pass)
        return {"passed": passed, "total": len(tests), "allPassed": passed == len(tests),
                "samples": [{**visible_result(row), "passed": checks[index]}
                            for index, row in enumerate(results[:len(samples)])]}

    app.include_router(router)
