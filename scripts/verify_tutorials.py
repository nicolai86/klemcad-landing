#!/usr/bin/env python3
"""Static verifier for klemcad-landing/public/tutorial/ pages and media assets.

Called by build-blog.py --verify to keep build-blog.py well below 2,000 lines.
Checks:
  - Every tutorial HTML file is < 2,000 lines
  - Zero em-dashes, ' -- ' substitutes, banned buzzwords, or internal jargon
  - Exactly 1 <h1> and valid JSON-LD <script type="application/ld+json">
  - Every <img src>, <source srcset|src>, and <video poster> resolves on disk
  - Every <video> has muted, playsinline, preload="none", width, height, poster
  - Video byte budgets: .mp4 <= 2.5 MB, .webm <= 1.8 MB, total dir <= 40 MB
"""

from __future__ import annotations

import json
import re
from html.parser import HTMLParser
from pathlib import Path

BANNED_BUZZWORDS = (
    "revolutionary",
    "next-gen",
    "seamlessly",
    "unleash",
    "empower",
    "delve",
    "elevate",
    "cutting-edge",
    "game-changing",
    "supercharge",
    "frictionless",
    "robust",
)

BANNED_JARGON = (
    "Protobuf",
    "PassManager",
    "WBOIT",
    "HTMX",
    "fixed-point integer",
    "zero-cgo",
    "canonical hash",
    "worker RPC",
)

MAX_MP4_BYTES = int(2.5 * 1024 * 1024)
MAX_WEBM_BYTES = int(1.8 * 1024 * 1024)
MAX_TOTAL_VIDEO_BYTES = int(40 * 1024 * 1024)
REQUIRED_VIDEO_ATTRS = ("muted", "playsinline", "width", "height", "poster")


class _MediaParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.imgs: list[dict[str, str | None]] = []
        self.sources: list[dict[str, str | None]] = []
        self.videos: list[dict[str, str | None]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        d = {k.lower(): v for k, v in attrs}
        if tag == "img":
            self.imgs.append(d)
        elif tag == "source":
            self.sources.append(d)
        elif tag == "video":
            self.videos.append(d)


def _is_local_ref(url: str | None) -> bool:
    if not url:
        return False
    u = url.strip()
    if u.startswith(("http://", "https://", "data:", "#")):
        return False
    return True


def _resolve_local(public_dir: Path, page_dir: Path, ref: str) -> Path:
    clean = ref.split("?", 1)[0].split("#", 1)[0].strip()
    if clean.startswith("/"):
        return public_dir / clean.lstrip("/")
    return (page_dir / clean).resolve()


def _check_media_ref(
    public_dir: Path, page_path: Path, label: str, ref: str | None, errors: list[str]
) -> None:
    if not _is_local_ref(ref):
        return
    assert ref is not None
    # Handle srcset comma-separated candidates with optional descriptors.
    candidates = [part.strip().split()[0] for part in ref.split(",") if part.strip()]
    for cand in candidates:
        if not _is_local_ref(cand):
            continue
        resolved = _resolve_local(public_dir, page_path.parent, cand)
        if not resolved.exists():
            errors.append(f"{page_path}: missing {label} target {cand!r} (expected {resolved})")


def verify_all(public_dir: Path) -> list[str]:
    errors: list[str] = []
    tut_root = public_dir / "tutorial"
    if not tut_root.exists():
        errors.append(f"{tut_root}: tutorial directory missing")
        return errors

    html_files = sorted(tut_root.rglob("*.html"))
    if len(html_files) < 18:
        errors.append(f"{tut_root}: expected at least 18 tutorial HTML files, found {len(html_files)}")

    for path in html_files:
        text = path.read_text(encoding="utf-8")
        lines = text.splitlines()
        if len(lines) >= 2000:
            errors.append(f"{path}: exceeds 2,000-line limit ({len(lines)} lines)")

        for bad in ("\u2014", "&mdash;", "&#8212;"):
            if bad in text:
                errors.append(f"{path}: contains forbidden em-dash token {bad!r}")
        no_comments = re.sub(r"<!--.*?-->", "", text, flags=re.DOTALL)
        if " -- " in no_comments:
            errors.append(f"{path}: contains ' -- ' em-dash substitute")

        visible = re.sub(r"<script[^>]*>.*?</script>", " ", no_comments, flags=re.DOTALL)
        visible = re.sub(r"<[^>]+>", " ", visible)
        for word in BANNED_BUZZWORDS:
            if re.search(rf"\b{re.escape(word)}\b", visible, flags=re.IGNORECASE):
                errors.append(f"{path}: contains banned marketing word {word!r}")
        for jargon in BANNED_JARGON:
            if re.search(rf"\b{re.escape(jargon)}\b", visible):
                errors.append(f"{path}: contains banned internal jargon {jargon!r}")

        h1_count = len(re.findall(r"<h1\b", text))
        if h1_count != 1:
            errors.append(f"{path}: expected 1 <h1>, found {h1_count}")

        for ld_match in re.finditer(
            r'<script type="application/ld\+json">\s*(.*?)\s*</script>',
            text,
            flags=re.DOTALL,
        ):
            try:
                json.loads(ld_match.group(1))
            except json.JSONDecodeError as exc:
                errors.append(f"{path}: invalid JSON-LD ({exc})")

        parser = _MediaParser()
        parser.feed(no_comments)

        for img in parser.imgs:
            _check_media_ref(public_dir, path, "img[src]", img.get("src"), errors)
        for src in parser.sources:
            _check_media_ref(public_dir, path, "source[src]", src.get("src"), errors)
            _check_media_ref(public_dir, path, "source[srcset]", src.get("srcset"), errors)
        for vid in parser.videos:
            for attr in REQUIRED_VIDEO_ATTRS:
                if attr not in vid:
                    errors.append(f"{path}: <video> missing required attribute {attr!r}")
            if (vid.get("preload") or "").lower() != "none":
                errors.append(
                    f"{path}: <video> must set preload=\"none\" (got {vid.get('preload')!r})"
                )
            _check_media_ref(public_dir, path, "video[poster]", vid.get("poster"), errors)
            _check_media_ref(public_dir, path, "video[src]", vid.get("src"), errors)

    video_dir = public_dir / "videos" / "tutorial"
    if video_dir.exists():
        total = 0
        for item in sorted(video_dir.iterdir()):
            if not item.is_file():
                continue
            size = item.stat().st_size
            total += size
            suffix = item.suffix.lower()
            if suffix == ".mp4" and size > MAX_MP4_BYTES:
                errors.append(f"{item}: MP4 exceeds 2.5 MB budget ({size} bytes)")
            elif suffix == ".webm" and size > MAX_WEBM_BYTES:
                errors.append(f"{item}: WebM exceeds 1.8 MB budget ({size} bytes)")
        if total > MAX_TOTAL_VIDEO_BYTES:
            errors.append(f"{video_dir}: total video dir exceeds 40 MB budget ({total} bytes)")

    return errors
