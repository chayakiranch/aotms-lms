"""Create a real LMS media test course using the local backend routes.

Requires the project dependencies and imageio-ffmpeg. Run explicitly with
--apply to upload assets, create the course, and archive the old test course.
The new course is published briefly for verification, then returned to draft.
"""
import argparse
import io
import os
import subprocess
import sys
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request as URLRequest, urlopen
from uuid import uuid4

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
from dotenv import load_dotenv
load_dotenv(root / "backend" / ".env")

from PIL import Image, ImageDraw, ImageFont
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient
from admin_authoring import register_admin_authoring
from courses import course_cursor, course_read_cursor, learning_version, register_course_routes
from lesson_videos import register_lesson_videos
from media_storage import r2_enabled

OLD = "test-course-web-development-basics"
SLUG = "python-data-analysis-r2-lab"
ACTOR = {"id": "r2-course-test", "email": "R2 course integration test"}
STUDENT_ID = str(uuid4())
BG = "#111a30"
MINT = "#47e4b1"
BLUE = "#75a7ff"
WHITE = "#f2f6ff"


def font(size, bold=False):
    path = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / ("segoeuib.ttf" if bold else "segoeui.ttf")
    return ImageFont.truetype(str(path), size) if path.exists() else ImageFont.load_default(size=size)


def card(kicker, title, lines, index=0):
    image = Image.new("RGB", (960, 540), BG)
    d = ImageDraw.Draw(image)
    d.rectangle((0, 0, 10, 540), fill=MINT)
    d.text((44, 27), "AOTMS  /  DATA LAB", font=font(19, True), fill=MINT)
    d.text((44, 77), kicker.upper(), font=font(17, True), fill=BLUE)
    d.text((44, 110), title, font=font(38, True), fill=WHITE)
    for i, line in enumerate(lines):
        y = 205 + i * 63
        d.rounded_rectangle((44, y, 916, y + 50), radius=12, fill="#22314c")
        d.text((60, y + 8), line, font=font(24), fill=WHITE)
    d.text((44, 492), "PRACTICAL PYTHON  /  ORIGINAL TEST MEDIA", font=font(15, True), fill=MINT)
    d.rectangle((590, 503, 590 + min(index + 1, 3) * 100, 510), fill=MINT)
    return image


LESSONS = [
    ("Read a CSV safely", [
        ("01 / Input", "Inspect the file", ["Use csv.DictReader to map each row to column names.", "Open files with encoding='utf-8' and newline=''."]),
        ("02 / Validate", "Check the schema", ["Require the columns date, product and revenue.", "Reject missing headers before processing rows."]),
        ("03 / Clean", "Convert and handle errors", ["Convert revenue with float(row['revenue']).", "Catch ValueError and record the row number."]),
    ]),
    ("Summarize and validate results", [
        ("01 / Group", "Aggregate by product", ["Use a dictionary keyed by product.", "totals[name] = totals.get(name, 0) + revenue"]),
        ("02 / Verify", "Check the totals", ["Sum all valid revenue values independently.", "Compare that sum with sum(totals.values())."]),
        ("03 / Report", "Present a clear result", ["Sort products by total revenue, descending.", "Report rejected rows alongside the summary."]),
    ]),
]


def make_video(path, slides):
    import imageio_ffmpeg
    command = [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "rawvideo",
               "-pixel_format", "rgb24", "-video_size", "960x540", "-framerate", "12",
               "-i", "-", "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "24",
               "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(path)]
    process = subprocess.Popen(command, stdin=subprocess.PIPE)
    for i, (kicker, title, lines) in enumerate(slides):
        frame = card(kicker, title, lines, i).tobytes()
        for _ in range(12 * 8):
            process.stdin.write(frame)
    process.stdin.close()
    if process.wait():
        raise RuntimeError("Video encoding failed")
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(path),
                    "-f", "null", "-"], check=True, stdout=subprocess.DEVNULL)


def make_pdf(path):
    pages = []
    content = [
        ("CSV inspection checklist", ["1. Confirm date, product and revenue headers.",
         "2. Open the file with UTF-8 encoding and newline=''.", "3. Convert revenue to a number.",
         "4. Record invalid rows with their line numbers."]),
        ("Worked example", ["Input: Tea 12.50, Coffee 8.00, Tea 7.50",
         "Group totals: Tea 20.00, Coffee 8.00", "Independent sum: 12.50 + 8.00 + 7.50 = 28.00",
         "Check: 20.00 + 8.00 = 28.00."]),
        ("Practice exercise", ["Add a row: Coffee 2.00. Predict the new totals.",
         "Expected totals: Tea 20.00, Coffee 10.00.", "Expected grand total: 30.00.",
         "Try an invalid revenue value and explain how to handle it."]),
    ]
    for title, lines in content:
        page = Image.new("RGB", (1100, 1450), "white")
        d = ImageDraw.Draw(page)
        d.rectangle((0, 0, 1100, 170), fill=BG)
        d.text((60, 55), "AOTMS  /  DATA LAB WORKBOOK", font=font(32, True), fill=MINT)
        d.text((60, 225), title, font=font(42, True), fill=BG)
        for i, line in enumerate(lines):
            y = 330 + i * 145
            d.rounded_rectangle((55, y, 1045, y + 105), radius=14, fill="#edf3ff")
            d.text((77, y + 25), line, font=font(27), fill=BG)
        pages.append(page)
    pages[0].save(path, "PDF", save_all=True, append_images=pages[1:], resolution=120)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if not args.apply:
        print("Use --apply to create the live test course and archive the old test course.")
        return
    if not r2_enabled():
        raise RuntimeError("R2 is not enabled")
    with course_read_cursor() as c:
        c.execute("select id, revision, archived_at from lms.courses where id in (%s,%s)", (OLD, SLUG))
        rows = {r[0]: r for r in c.fetchall()}
    if SLUG in rows:
        raise RuntimeError("The new test course already exists; no changes made")
    if OLD not in rows:
        raise RuntimeError("The original test course was not found")

    def admin():
        return ACTOR

    def verify(token):
        if token not in {"admin", "student"}:
            raise HTTPException(401)
        return {"id": STUDENT_ID if token == "student" else "admin"}

    def current(request: Request):
        return verify(request.headers.get("authorization", "").removeprefix("Bearer "))

    app = FastAPI()
    invalidate = register_course_routes(app, current, admin)
    register_admin_authoring(app, admin, course_cursor, invalidate)
    register_lesson_videos(app, current, admin, verify, lambda u: u["id"] == "admin", learning_version)
    http = TestClient(app)
    folder = root / "backend" / ".venv" / "r2-course-assets"
    folder.mkdir(parents=True, exist_ok=True)
    cover = card("COURSE / 01", "Python Data Analysis Lab",
                 ["Read CSV files", "Validate and summarize data", "Practice with a guided workbook"])
    cover_path = folder / "cover.png"
    cover.save(cover_path)
    pdf_path = folder / "data-lab-workbook.pdf"
    make_pdf(pdf_path)
    videos = []
    for i, (_, slides) in enumerate(LESSONS):
        path = folder / f"lesson-{i+1}.mp4"
        make_video(path, slides)
        videos.append(path)
    print("Original cover, workbook and two playable videos generated.")

    def upload(path, endpoint, mime):
        response = http.post(endpoint, content=path.read_bytes(), headers={"content-type": mime})
        if response.status_code not in (200, 201):
            raise RuntimeError(f"Upload failed with HTTP {response.status_code}")
        return response.json()

    cover_url = upload(cover_path, "/api/v1/admin/authoring/course-cover", "image/png")["featuredImage"]
    pdf_id = upload(pdf_path, "/api/v1/private-video/documents/uploads", "application/pdf")["id"]
    video_ids = [upload(path, "/api/v1/private-video/uploads", "video/mp4")["id"] for path in videos]
    info = {
        "revision": 0, "title": "Python Data Analysis Lab — R2 Test", "slug": SLUG,
        "subtitle": "A hands-on CSV workflow", "intro": "Learn to read, validate and summarize sales data with Python.",
        "description": "Work through a small sales dataset from raw CSV rows to verified product totals. "
                       "Use the videos, workbook and knowledge check to practice each step.",
        "featuredImage": cover_url, "imageAlt": "Python data lab course cover with a workflow overview",
        "categoryIds": [], "access": "free", "enrollment": "closed", "accessPeriod": "lifetime",
        "level": "Beginner", "language": "en", "outcomes": [
            "Validate CSV headers and numeric values", "Calculate and verify grouped totals"],
        "audience": ["Beginning Python programmers"], "requirements": "Basic Python variables, loops and dictionaries.",
        "topics": ["Python", "CSV", "Data analysis"],
    }
    response = http.post("/api/v1/admin/authoring/courses", json=info)
    if response.status_code != 201:
        raise RuntimeError(f"Course creation failed with HTTP {response.status_code}")
    record = response.json()
    draft = record["draft"]
    draft["curriculum"] = [
        {"id": "input", "title": "1. Prepare the data", "lessons": [
            {"id": "csv-video", "title": LESSONS[0][0], "type": "video", "minutes": 1,
             "sample": True, "privateVideoId": video_ids[0],
             "description": "Inspect and validate CSV input."},
            {"id": "workbook", "title": "Data lab workbook", "type": "pdf", "minutes": 5,
             "resources": [{"label": "CSV practice workbook", "privateDocumentId": pdf_id, "mode": "read"}]},
        ]},
        {"id": "analysis", "title": "2. Summarize and verify", "lessons": [
            {"id": "summary-video", "title": LESSONS[1][0], "type": "video", "minutes": 1,
             "privateVideoId": video_ids[1], "description": "Group sales and verify totals."},
            {"id": "reading", "title": "Review the validation workflow", "type": "article", "minutes": 3,
             "text": "Validate the CSV headers, convert each revenue value, and record invalid rows. "
                     "Group valid amounts by product. Compare the sum of group totals with the sum "
                     "of valid input values before sharing the report."},
            {"id": "check", "title": "Knowledge check", "type": "quiz", "minutes": 3,
             "assessment": {"questions": [
                 {"id": "q1", "text": "What should you check before reading rows?",
                  "choices": ["Required column names", "Chart colors", "File size alone"], "correct": 0},
                 {"id": "q2", "text": "Tea has values 12.50 and 7.50. What is its total?",
                  "choices": ["19.00", "20.00", "21.00"], "correct": 1},
                 {"id": "q3", "text": "How can you verify grouped totals?",
                  "choices": ["Compare their sum with valid input revenue", "Count product names only"], "correct": 0},
             ]}},
        ]},
    ]
    response = http.put(f"/api/v1/admin/courses/{SLUG}/draft",
                        json={"revision": record["revision"], "version": draft})
    if response.status_code != 200:
        raise RuntimeError(f"Draft save failed with HTTP {response.status_code}")
    record = response.json()
    response = http.post(f"/api/v1/admin/courses/{SLUG}/publish", json={"revision": record["revision"]})
    if response.status_code != 200:
        raise RuntimeError(f"Publication validation failed with HTTP {response.status_code}")
    published = response.json()
    try:
        # Verify real signed delivery and byte ranges against the published snapshot.
        for lesson, asset_id in zip(("csv-video", "summary-video"), video_ids):
            endpoint = f"/api/v1/private-video/courses/{SLUG}/lessons/{lesson}"
            assert http.post(endpoint, headers={"authorization": "Bearer visitor"}).status_code == 401
            response = http.post(endpoint, headers={"authorization": "Bearer student"})
            # Closed enrollment intentionally has no student enrollment.
            assert response.status_code == 403
            ticket = http.post("/api/v1/private-video/preview/" + asset_id,
                               headers={"authorization": "Bearer admin"})
            assert ticket.status_code == 200
        for asset_id, local in zip(video_ids, videos):
            from media_storage import signed_read
            from urllib.request import Request as URLRequest
            from media_storage import RemoteAsset
            url = signed_read(RemoteAsset(f"videos/{asset_id}.mp4"))
            with urlopen(URLRequest(url, headers={"Range": "bytes=0-1023", "Origin": "http://localhost:8001",
                                                  "User-Agent": "Mozilla/5.0"}), timeout=20) as remote:
                assert remote.status == 206 and remote.read() == local.read_bytes()[:1024]
                print("Video byte range: PASS; local CORS:", bool(remote.headers.get("Access-Control-Allow-Origin")))
        response = http.post("/api/v1/private-video/documents/preview/" + pdf_id,
                             headers={"authorization": "Bearer admin"})
        assert response.status_code == 200
        print("Course publication, private previews and enrollment denial: PASS")
    finally:
        response = http.post(f"/api/v1/admin/courses/{SLUG}/unpublish", json={"revision": published["revision"]})
        if response.status_code != 200:
            raise RuntimeError("Could not return course to draft")
    old = rows[OLD]
    if old[2] is None:
        response = http.post(f"/api/v1/admin/courses/{OLD}/archive", json={"revision": old[1]})
        if response.status_code != 200:
            raise RuntimeError("Could not archive the original test course")
    print("New course saved as draft:", SLUG)
    print("Original test course archived; activity retained.")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("Course test failed:", type(error).__name__)
        sys.exit(1)
