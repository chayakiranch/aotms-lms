"""Check generated assets before any live catalogue changes."""
import importlib.util
import io
import re
import subprocess
from pathlib import Path

import imageio_ffmpeg
from PIL import Image, ImageChops, ImageStat

spec = importlib.util.spec_from_file_location("builder", Path(__file__).with_name("build-catalogue-media.py"))
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)
ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
for slug, title, category, level, prereq, source, lessons in builder.data.COURSES:
    folder = builder.ROOT / slug
    with Image.open(folder / "cover.png") as cover:
        assert cover.size == (960, 540)
    pdf = (folder / "workbook.pdf").read_bytes()
    assert pdf.startswith(b"%PDF-") and len(re.findall(rb"/Type\s*/Page\b", pdf)) >= 5
    for i in range(1, 4):
        lesson = folder / f"lesson-{i}"
        video = lesson / "lesson.mp4"
        info = subprocess.run([ffmpeg, "-i", str(video)], capture_output=True, text=True).stderr
        assert "Video: h264" in info and "Audio: aac" in info, (slug, i)
        durations = [float(x) for x in re.findall(r"duration ([\d.]+)", (lesson / "slides.txt").read_text())]
        assert len(durations) == 6
        elapsed = 0
        for j, duration in enumerate(durations):
            data = subprocess.check_output([ffmpeg, "-v", "error", "-ss", str(elapsed + duration / 2),
                "-i", str(video), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"])
            with Image.open(io.BytesIO(data)) as actual, Image.open(lesson / f"frame-{j}.png") as expected:
                diff = ImageChops.difference(actual.convert("RGB"), expected.convert("RGB"))
                assert sum(ImageStat.Stat(diff).mean) / 3 < 8, (slug, i, j)
            elapsed += duration
    print("Verified", title, flush=True)
