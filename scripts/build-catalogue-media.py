"""Build original narrated slide videos, cover images and PDF workbooks locally."""
import importlib.util
import json
import os
import subprocess
import textwrap
import wave
from pathlib import Path
from xml.sax.saxutils import escape

import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak

spec = importlib.util.spec_from_file_location("curriculum", Path(__file__).with_name("catalogue-curriculum.py"))
data = importlib.util.module_from_spec(spec)
spec.loader.exec_module(data)
example_spec = importlib.util.spec_from_file_location("examples", Path(__file__).with_name("catalogue-examples.py"))
examples = importlib.util.module_from_spec(example_spec)
example_spec.loader.exec_module(examples)
ROOT = Path(__file__).resolve().parents[1] / "backend" / ".venv" / "catalogue-build"
PALETTES = {
    "python-programming": "#32d6ad", "web-development": "#72aaff",
    "databases": "#f8b45c", "software-engineering": "#b6a1ff", "application-security": "#ff8998",
}


def font(size, bold=False):
    path = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / ("segoeuib.ttf" if bold else "segoeui.ttf")
    return ImageFont.truetype(str(path), size) if path.exists() else ImageFont.load_default(size=size)


def frame(path, category, title, eyebrow, body, index=0, cover=False):
    accent = PALETTES[category]
    image = Image.new("RGB", (960, 540), "#101a30")
    d = ImageDraw.Draw(image)
    d.rectangle((0, 0, 9, 540), fill=accent)
    d.text((42, 25), "AOTMS  /  LEARNING STUDIO", font=font(18, True), fill=accent)
    d.text((42, 70), eyebrow.upper(), font=font(16, True), fill="#a9bbda")
    def lines(text, face, width):
        result, line = [], ""
        for word in text.split():
            test = (line + " " + word).strip()
            if line and d.textlength(test, font=face) > width:
                result.append(line)
                line = word
            else:
                line = test
        if line:
            result.append(line)
        return result
    y = 109
    for line in lines(title, font(38, True), 850):
        d.text((42, y), line, font=font(38, True), fill="white")
        y += 49
    y = max(y + 20, 205)
    for line in lines(body, font(26), 814):
        d.text((50, y), line, font=font(26), fill="#e2ebfa")
        y += 38
    if y > 480:
        raise ValueError(f"Slide text overflows: {title}")
    d.line((42, 490, 916, 490), fill="#344563", width=2)
    d.text((42, 503), "COURSE COVER" if cover else "LESSON NOTES  /  " + str(index + 1),
           font=font(15, True), fill=accent)
    d.rectangle((735, 510, min(915, 735 + (index + 1) * 30) if not cover else 915, 516), fill=accent)
    image.save(path)


def workbook(path, course):
    slug, title, category, level, prereq, source, lessons = course
    styles = getSampleStyleSheet()
    doc = SimpleDocTemplate(str(path), title=title + " Workbook", author="AOTMS Learning Studio",
                            rightMargin=54, leftMargin=54, topMargin=54, bottomMargin=54)
    p = lambda s, style="BodyText": Paragraph(escape(s), styles[style])
    story = [p(title, "Title"), p("Practice workbook", "Heading2"), p("Level: " + level),
             p("Prerequisites: " + prereq), Spacer(1, 18),
             p("Complete each exercise before consulting the answer guide. Use the reference for further reading."),
             p(source), PageBreak()]
    for i, (name, points, exercise, answer, *_rest) in enumerate(lessons, 1):
        story.extend([p(f"Lesson {i} · {name}", "Heading1"), p("Key ideas", "Heading2")])
        for point in points:
            story.extend([p("• " + point), Spacer(1, 8)])
        story.extend([p("Worked example", "Heading2"), p(examples.EXAMPLES[slug][i-1])])
        story.extend([p("Practice", "Heading2"), p(exercise), Spacer(1, 35),
                      p("Write your answer and explain your reasoning."), PageBreak()])
    story.append(p("Answer guide", "Heading1"))
    for i, (name, points, exercise, answer, *_rest) in enumerate(lessons, 1):
        story.extend([p(f"{i}. {name}", "Heading2"), p(answer), Spacer(1, 10)])
    def footer(canvas, _doc):
        canvas.setFont("Helvetica", 9)
        canvas.setFillColor(colors.HexColor("#52627a"))
        canvas.drawString(54, 30, "AOTMS Learning Studio")
        canvas.drawRightString(558, 30, str(canvas.getPageNumber()))
    doc.build(story, onFirstPage=footer, onLaterPages=footer)


def make_video(folder, slide_count):
    wavs = [folder / f"speech-{i}.wav" for i in range(slide_count)]
    concat = folder / "slides.txt"
    combined = folder / "narration.wav"
    entries = []
    with wave.open(str(wavs[0]), "rb") as first:
        params = first.getparams()
    with wave.open(str(combined), "wb") as output:
        output.setparams(params)
        for i, path in enumerate(wavs):
            with wave.open(str(path), "rb") as audio:
                if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (
                        params.nchannels, params.sampwidth, params.framerate):
                    raise ValueError("Inconsistent speech format")
                count = audio.getnframes()
                output.writeframes(audio.readframes(count))
                silence = int(params.framerate * .35)
                output.writeframes(b"\0" * silence * params.sampwidth * params.nchannels)
                duration = (count + silence) / params.framerate
                entries.extend([f"file '{(folder / f'frame-{i}.png').as_posix()}'", f"duration {duration:.6f}"])
    entries.append(f"file '{(folder / f'frame-{slide_count-1}.png').as_posix()}'")
    concat.write_text("\n".join(entries) + "\n", encoding="utf-8")
    with wave.open(str(combined), "rb") as audio:
        total = audio.getnframes() / audio.getframerate()
    target = folder / "lesson.mp4"
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-xerror", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(concat), "-i", str(combined),
        "-t", f"{total:.6f}", "-r", "10", "-c:v", "libx264", "-preset", "ultrafast",
        "-crf", "25", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k",
        "-movflags", "+faststart", str(target)], check=True)
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(target),
                    "-f", "null", "-"], check=True, stdout=subprocess.DEVNULL)
    return total


def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    manifest = []
    for slug, title, category, level, prereq, source, lessons in data.COURSES:
        base = ROOT / slug
        base.mkdir(exist_ok=True)
        frame(base / "cover.png", category, title, category.replace("-", " "),
              level + "  |  Three lessons and a practice workbook", cover=True)
        workbook(base / "workbook.pdf", next(c for c in data.COURSES if c[0] == slug))
        for i, (name, points, exercise, answer, *_rest) in enumerate(lessons):
            folder = base / f"lesson-{i+1}"
            folder.mkdir(exist_ok=True)
            slides = [*points, "Pause and try this exercise. " + exercise,
                      examples.EXAMPLES[slug][i], "Answer guide. " + answer]
            for j, text in enumerate(slides):
                frame(folder / f"frame-{j}.png", category, name,
                      f"Lesson {i+1} / " + ("Practice" if j == 3 else "Example" if j == 4 else "Answer" if j == 5 else "Concept"),
                      text, j)
                manifest.append({"path": str(folder / f"speech-{j}.wav"), "text": text})
    path = ROOT / "speech-manifest.json"
    path.write_text(json.dumps(manifest), encoding="utf-8")
    subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                    "-File", str(Path(__file__).with_name("synthesize-catalogue.ps1")),
                    "-Manifest", str(path)], check=True)
    for slug, title, category, level, prereq, source, lessons in data.COURSES:
        durations = []
        for i, lesson in enumerate(lessons, 1):
            folder = ROOT / slug / f"lesson-{i}"
            durations.append(make_video(folder, 6))
        print(title, "video seconds", [round(t) for t in durations], flush=True)


if __name__ == "__main__":
    main()
