#!/usr/bin/env python3
"""Zero-dependency static blog generator for klemcad.com/blog.

Reads Markdown posts with YAML-style frontmatter from blog/posts/*.md,
filters out drafts and future-dated posts (date > --as-of / today UTC),
generates public/blog/index.html, public/blog/<slug>/index.html,
public/blog/feed.xml, and updates public/sitemap.xml (with image sitemap tags).
"""

from __future__ import annotations

import argparse
import base64
import dataclasses
import datetime as dt
import html
import json
import re
import shutil
import sys
import xml.etree.ElementTree as ET
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
POSTS_DIR = ROOT / "blog" / "posts"
PUBLIC_DIR = ROOT / "public"
BLOG_OUT_DIR = PUBLIC_DIR / "blog"
SITEMAP_PATH = PUBLIC_DIR / "sitemap.xml"
SITE_URL = "https://klemcad.com"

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

LOGO_SVG = """<svg aria-hidden="true" viewBox="0 0 64 64" width="{size}" height="{size}">
          <rect fill="#0e1116" width="64" height="64" rx="14"/>
          <rect x="7" y="27" width="50" height="10" rx="2" fill="none" stroke="#38bdf8" stroke-width="2.5"/>
          <rect fill="#f5a524" x="18" y="12" width="8" height="40" rx="2"/>
          <path fill="#f5a524" d="M26 30 43 13h9L33 32l20 19h-9L26 34z"/>
          <circle fill="#eef2f6" cx="22" cy="18" r="2.2"/>
          <circle fill="#eef2f6" cx="22" cy="46" r="2.2"/>
        </svg>"""


@dataclasses.dataclass
class Post:
    source_path: Path
    title: str
    seo_title: str
    slug: str
    date: dt.date
    updated: dt.date
    description: str
    category: str
    standards: list[str]
    keywords: list[str]
    reading_time: str
    author: str
    explainer_image: str
    explainer_alt: str
    explainer_title: str
    explainer_caption: str
    screenshot_image: str
    screenshot_webp: str
    screenshot_alt: str
    screenshot_title: str
    screenshot_caption: str
    screenshot_source: str
    related_tutorial: str
    related_tutorial_title: str
    sample_url: str
    sample_label: str
    live_editor_klem: str
    live_editor_label: str
    live_editor_before_klem: str
    live_editor_before_label: str
    live_editor_preview: str
    live_editor_split: str
    live_editor_note: str
    cta_heading: str
    cta_body: str
    cta_button: str
    cta_url: str
    faqs: list[tuple[str, str]]
    draft: bool
    neon_reviewed: bool
    body_md: str
    body_html: str = ""
    toc: list[tuple[str, str]] = dataclasses.field(default_factory=list)
    word_count: int = 0


def slugify(text: str) -> str:
    clean = re.sub(r"`([^`]*)`", r"\1", text)
    clean = re.sub(r"[^a-zA-Z0-9]+", "-", clean.lower()).strip("-")
    return clean or "section"


def format_human_date(d: dt.date) -> str:
    return d.strftime("%B %d, %Y").replace(" 0", " ")


def format_rfc2822_date(d: dt.date) -> str:
    ts = dt.datetime(d.year, d.month, d.day, 13, 0, 0, tzinfo=dt.timezone.utc)
    return ts.strftime("%a, %d %b %Y %H:%M:%S +0000")


def parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in ("true", "yes", "1")


def webp_sibling_url(image_url: str) -> str:
    """Return matching .webp URL if a sibling .webp file exists under public/."""
    rel = image_url.lstrip("/")
    p = PUBLIC_DIR / rel
    cand = p.with_suffix(".webp")
    if cand.exists():
        return "/" + cand.relative_to(PUBLIC_DIR).as_posix()
    return ""


def encode_klem_live_editor_url(
    klem_url: str,
    *,
    preview: str = "",
    split: str = "",
) -> str:
    """Compress a .klem file under public/ into a /live-editor/?z=... deep link."""
    if not klem_url:
        return ""
    klem_file = PUBLIC_DIR / klem_url.lstrip("/")
    if not klem_file.exists():
        return ""
    raw = klem_file.read_bytes()
    comp = zlib.compressobj(level=9, method=zlib.DEFLATED, wbits=-15)
    deflated = comp.compress(raw) + comp.flush()
    z = base64.urlsafe_b64encode(deflated).rstrip(b"=").decode("ascii")
    url = f"/live-editor/?z={z}"
    if preview:
        url += f"&preview={preview}"
    if split:
        url += f"&split={split}"
    return url


def parse_frontmatter(raw: str, path: Path) -> tuple[dict[str, str], str]:
    if not raw.startswith("---\n"):
        raise ValueError(f"{path}: missing opening '---' frontmatter delimiter")
    end = raw.find("\n---\n", 4)
    if end == -1:
        raise ValueError(f"{path}: missing closing '---' frontmatter delimiter")
    fm_block = raw[4:end]
    body = raw[end + 5 :].lstrip("\n")
    meta: dict[str, str] = {}
    for line in fm_block.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if ":" not in line:
            raise ValueError(f"{path}: invalid frontmatter line: {line!r}")
        key, val = line.split(":", 1)
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
            val = val[1:-1]
        meta[key.strip()] = val
    return meta, body


def load_post(path: Path) -> Post:
    raw = path.read_text(encoding="utf-8")
    meta, body_md = parse_frontmatter(raw, path)
    required = (
        "title",
        "slug",
        "date",
        "description",
        "category",
        "explainer_image",
        "explainer_alt",
        "cta_heading",
        "cta_body",
        "cta_button",
    )
    for field in required:
        if not meta.get(field):
            raise ValueError(f"{path}: missing required frontmatter field '{field}'")

    pub_date = dt.date.fromisoformat(meta["date"])
    upd_date = dt.date.fromisoformat(meta["updated"]) if meta.get("updated") else pub_date
    standards = [s.strip() for s in meta.get("standards", "").split(",") if s.strip()]
    keywords = [k.strip() for k in meta.get("keywords", "").split(",") if k.strip()]

    faqs: list[tuple[str, str]] = []
    for idx in range(1, 10):
        q = meta.get(f"faq_{idx}_q", "").strip()
        a = meta.get(f"faq_{idx}_a", "").strip()
        if q and a:
            faqs.append((q, a))

    seo_title = meta.get("seo_title", "").strip() or f"{meta['title']} | KlemCAD"
    word_count = len(re.findall(r"\b[\w'-]+\b", body_md))

    return Post(
        source_path=path,
        title=meta["title"],
        seo_title=seo_title,
        slug=meta["slug"],
        date=pub_date,
        updated=upd_date,
        description=meta["description"],
        category=meta["category"],
        standards=standards,
        keywords=keywords,
        reading_time=meta.get("reading_time", "6 min read"),
        author=meta.get("author", "Raphael Randschau"),
        explainer_image=meta["explainer_image"],
        explainer_alt=meta["explainer_alt"],
        explainer_title=meta.get("explainer_title", "Engineering Explainer Diagram"),
        explainer_caption=meta.get("explainer_caption", ""),
        screenshot_image=meta.get("screenshot_image", ""),
        screenshot_webp=meta.get("screenshot_webp", ""),
        screenshot_alt=meta.get("screenshot_alt", ""),
        screenshot_title=meta.get("screenshot_title", "Live KlemCAD Capture"),
        screenshot_caption=meta.get("screenshot_caption", ""),
        screenshot_source=meta.get("screenshot_source", ""),
        related_tutorial=meta.get("related_tutorial", "/tutorial/"),
        related_tutorial_title=meta.get("related_tutorial_title", "Browse all KlemCAD tutorials"),
        sample_url=meta.get("sample_url", ""),
        sample_label=meta.get("sample_label", ""),
        live_editor_klem=meta.get("live_editor_klem", ""),
        live_editor_label=meta.get("live_editor_label", "Open This Cabinet in Free Live Editor"),
        live_editor_before_klem=meta.get("live_editor_before_klem", ""),
        live_editor_before_label=meta.get("live_editor_before_label", "Open Before (Broken) in Live Editor"),
        live_editor_preview=meta.get("live_editor_preview", ""),
        live_editor_split=meta.get("live_editor_split", ""),
        live_editor_note=meta.get("live_editor_note", ""),
        cta_heading=meta["cta_heading"],
        cta_body=meta["cta_body"],
        cta_button=meta["cta_button"],
        cta_url=meta.get("cta_url", f"{SITE_URL}/#pricing"),
        faqs=faqs,
        draft=parse_bool(meta.get("draft"), default=False),
        neon_reviewed=parse_bool(meta.get("neon_reviewed"), default=False),
        body_md=body_md,
        word_count=word_count,
    )


def render_inline(text: str) -> str:
    """Render inline markdown (code spans, links, bold, italic) safely."""
    placeholders: list[str] = []

    def stash(html_snippet: str) -> str:
        idx = len(placeholders)
        placeholders.append(html_snippet)
        return f"\x00PH{idx}\x00"

    def repl_code(match: re.Match[str]) -> str:
        return stash(f"<code>{html.escape(match.group(1))}</code>")

    text = re.sub(r"`([^`]+)`", repl_code, text)

    def repl_link(match: re.Match[str]) -> str:
        label = html.escape(match.group(1))
        url = html.escape(match.group(2), quote=True)
        extra = ' target="_blank" rel="noopener"' if url.startswith("http") and not url.startswith(SITE_URL) else ""
        return stash(f'<a href="{url}"{extra}>{label}</a>')

    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", repl_link, text)

    escaped = html.escape(text)
    escaped = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", escaped)
    escaped = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", escaped)

    for idx, snippet in enumerate(placeholders):
        escaped = escaped.replace(f"\x00PH{idx}\x00", snippet)
    return escaped


def render_explainer_picture(
    image_url: str,
    alt: str,
    *,
    loading: str = "lazy",
    fetchpriority: str = "",
) -> str:
    webp_url = webp_sibling_url(image_url)
    fp_attr = f' fetchpriority="{fetchpriority}"' if fetchpriority else ""
    img_tag = (
        f'<img src="{html.escape(image_url, quote=True)}" '
        f'alt="{html.escape(alt, quote=True)}" '
        f'width="1344" height="756" loading="{loading}" decoding="async"{fp_attr}>'
    )
    if webp_url:
        return (
            "<picture>\n"
            f'                  <source type="image/webp" srcset="{html.escape(webp_url, quote=True)}">\n'
            f"                  {img_tag}\n"
            "                </picture>"
        )
    return img_tag


def render_live_editor_bar(post: Post) -> str:
    if not post.live_editor_klem:
        return ""
    fixed_url = encode_klem_live_editor_url(
        post.live_editor_klem,
        preview=post.live_editor_preview,
        split=post.live_editor_split,
    )
    if not fixed_url:
        return ""
    before_btn = ""
    if post.live_editor_before_klem:
        before_url = encode_klem_live_editor_url(
            post.live_editor_before_klem,
            preview=post.live_editor_preview,
            split=post.live_editor_split,
        )
        if before_url:
            before_btn = (
                f'<a class="blog-live-btn is-before" href="{html.escape(before_url, quote=True)}" '
                f'target="_blank" rel="noopener">{html.escape(post.live_editor_before_label)} &rarr;</a>'
            )
    note_html = (
        f'<p class="blog-live-note">{render_inline(post.live_editor_note)}</p>'
        if post.live_editor_note
        else ""
    )
    return f"""              <div class="blog-live-bar">
                <div class="blog-live-actions">
                  {before_btn}<a class="blog-live-btn is-fixed" href="{html.escape(fixed_url, quote=True)}" target="_blank" rel="noopener">{html.escape(post.live_editor_label)} &rarr;</a>
                  <a class="blog-live-dl" href="{html.escape(post.live_editor_klem, quote=True)}" download>Download .klem</a>
                </div>
                {note_html}
              </div>"""


def render_screenshot_figure(post: Post) -> str:
    if not post.screenshot_image:
        return ""
    source_comment = (
        f"<!-- E2E_SOURCE: {post.screenshot_source} -->\n                "
        if post.screenshot_source
        else ""
    )
    webp_source = (
        f'<source type="image/webp" srcset="{html.escape(post.screenshot_webp, quote=True)}">\n                    '
        if post.screenshot_webp
        else ""
    )
    live_bar = render_live_editor_bar(post)
    caption_html = (
        f"\n            <figcaption>{render_inline(post.screenshot_caption)}</figcaption>"
        if post.screenshot_caption
        else ""
    )
    return f"""          <figure class="blog-figure">
            <div class="blueprint-frame">
              <div class="blueprint-chrome">
                <strong>{html.escape(post.screenshot_title)}</strong>
                <span class="blueprint-tag is-live">Live UI Capture</span>
              </div>
              <div class="blueprint-canvas is-capture">
                {source_comment}<a class="preview-zoom" href="{html.escape(post.screenshot_image, quote=True)}" target="_blank" rel="noopener" aria-label="Open full-size {html.escape(post.screenshot_title, quote=True)} screenshot">
                  <picture>
                    {webp_source}<img src="{html.escape(post.screenshot_image, quote=True)}" alt="{html.escape(post.screenshot_alt, quote=True)}" width="1600" height="1000" loading="lazy" decoding="async">
                  </picture>
                </a>
              </div>
{live_bar}
            </div>{caption_html}
          </figure>"""


def render_markdown(md_text: str, post: Post) -> tuple[str, list[tuple[str, str]]]:
    lines = md_text.splitlines()
    blocks: list[str] = []
    toc: list[tuple[str, str]] = []
    used_ids: set[str] = set()
    i = 0
    n = len(lines)

    def unique_id(heading: str) -> str:
        base = slugify(heading)
        cand = base
        counter = 2
        while cand in used_ids:
            cand = f"{base}-{counter}"
            counter += 1
        used_ids.add(cand)
        return cand

    while i < n:
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        if stripped == "[[SCREENSHOT]]":
            fig = render_screenshot_figure(post)
            if fig:
                blocks.append(fig)
            i += 1
            continue

        if stripped.startswith("```"):
            code_lines: list[str] = []
            i += 1
            while i < n and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            i += 1
            blocks.append(f"<pre><code>{html.escape(chr(10).join(code_lines))}</code></pre>")
            continue

        if stripped.startswith("## "):
            heading = stripped[3:].strip()
            hid = unique_id(heading)
            toc.append((hid, heading))
            blocks.append(f'<h2 id="{hid}">{render_inline(heading)}</h2>')
            i += 1
            continue

        if stripped.startswith("### "):
            heading = stripped[4:].strip()
            hid = unique_id(heading)
            blocks.append(f'<h3 id="{hid}">{render_inline(heading)}</h3>')
            i += 1
            continue

        if stripped.startswith("|") and i + 1 < n and re.match(r"^\|\s*[-:| ]+\|$", lines[i + 1].strip()):
            header_cells = [c.strip() for c in stripped.strip("|").split("|")]
            i += 2
            rows: list[list[str]] = []
            while i < n and lines[i].strip().startswith("|"):
                rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                i += 1
            th_html = "".join(f"<th>{render_inline(c)}</th>" for c in header_cells)
            tr_html = "".join(
                "<tr>" + "".join(f"<td>{render_inline(c)}</td>" for c in r) + "</tr>"
                for r in rows
            )
            blocks.append(
                f'<div class="table-wrap"><table><thead><tr>{th_html}</tr></thead><tbody>{tr_html}</tbody></table></div>'
            )
            continue

        if stripped.startswith("> "):
            quote_lines: list[str] = []
            while i < n and lines[i].strip().startswith(">"):
                q = lines[i].strip()[1:].lstrip()
                quote_lines.append(q)
                i += 1
            joined = " ".join(quote_lines)
            cls = ' class="is-check"' if joined.startswith("**Check:") or joined.startswith("**Takeaway:") else ""
            blocks.append(f"<blockquote{cls}><p>{render_inline(joined)}</p></blockquote>")
            continue

        if stripped.startswith("- "):
            items: list[str] = []
            while i < n and lines[i].strip().startswith("- "):
                items.append(lines[i].strip()[2:].strip())
                i += 1
            li_html = "".join(f"<li>{render_inline(item)}</li>" for item in items)
            blocks.append(f"<ul>{li_html}</ul>")
            continue

        if re.match(r"^\d+\.\s+", stripped):
            items = []
            while i < n and re.match(r"^\d+\.\s+", lines[i].strip()):
                items.append(re.sub(r"^\d+\.\s+", "", lines[i].strip()))
                i += 1
            li_html = "".join(f"<li>{render_inline(item)}</li>" for item in items)
            blocks.append(f"<ol>{li_html}</ol>")
            continue

        para_lines: list[str] = [stripped]
        i += 1
        while i < n:
            nxt = lines[i].strip()
            if (
                not nxt
                or nxt.startswith("#")
                or nxt.startswith("- ")
                or nxt.startswith("> ")
                or nxt.startswith("```")
                or nxt.startswith("|")
                or nxt == "[[SCREENSHOT]]"
                or re.match(r"^\d+\.\s+", nxt)
            ):
                break
            para_lines.append(nxt)
            i += 1
        blocks.append(f"<p>{render_inline(' '.join(para_lines))}</p>")

    return "\n\n          ".join(blocks), toc


def render_header(active_blog: bool = True) -> str:
    blog_attr = ' aria-current="page" class="target-current"' if active_blog else ""
    return f"""  <header class="site-header">
    <div class="container header-inner">
      <a class="site-logo" href="/" aria-label="KlemCAD home">
        {LOGO_SVG.format(size=32)}
        <span>Klem<span class="logo-cad">CAD</span></span>
      </a>

      <nav class="site-nav" aria-label="Primary">
        <button class="menu-button" type="button" popovertarget="site-menu" popovertargetaction="toggle" aria-controls="site-menu">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
            <path d="M4 7h16M4 12h16M4 17h16"/>
          </svg>
          <span>Menu</span>
        </button>

        <ul id="site-menu" class="site-menu" popover="auto">
          <li><a href="/#pillars">Why KlemCAD</a></li>
          <li><a href="/#features">Features</a></li>
          <li><a href="/#pricing">Pricing</a></li>
          <li><a href="/compare/">Compare</a></li>
          <li><a href="/tutorial/">Tutorials</a></li>
          <li><a href="/blog/"{blog_attr}>Blog</a></li>
          <li><a href="/changelog.html">Changelog</a></li>
          <li><a href="/roadmap.html">Roadmap</a></li>
          <li><a class="nav-cta" href="/download/thank-you.html">Download</a></li>
        </ul>
      </nav>
    </div>
  </header>"""


def render_footer() -> str:
    return f"""  <footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div>
          <a class="site-logo" href="/" aria-label="KlemCAD home">
            {LOGO_SVG.format(size=28)}
            <span>Klem<span class="logo-cad">CAD</span></span>
          </a>
          <p style="margin-block-start: 0.65rem; max-inline-size: 46ch;">
            Standalone, local-first industrial control panel ECAD for macOS, Windows, Linux, and single-cabinet browser builds. Zero trackers. Zero cookies.
          </p>
        </div>

        <nav aria-label="Footer">
          <ul class="footer-links">
            <li><a href="/#pillars">Why KlemCAD</a></li>
            <li><a href="/#wasm-builder">Free Builder</a></li>
            <li><a href="/#features">Features</a></li>
            <li><a href="/#pricing">Pricing</a></li>
            <li><a href="/compare/">Compare</a></li>
            <li><a href="/tutorial/">Tutorials</a></li>
            <li><a href="/blog/">Blog</a></li>
            <li><a href="/blog/feed.xml">RSS Feed</a></li>
            <li><a href="/changelog.html">Changelog</a></li>
            <li><a href="/roadmap.html">Roadmap</a></li>
            <li><a href="/download/thank-you.html">Download</a></li>
            <li><a href="/impressum/">Impressum &amp; Legal</a></li>
            <li><a href="mailto:contact@klemcad.com">contact@klemcad.com</a></li>
          </ul>
        </nav>
      </div>

      <div class="footer-legal">
        <p>© 2026 Raphael Randschau (KlemCAD). All rights reserved.</p>
        <p>Regulatory notice: Automated checks assist engineering review and do not replace formal certification. Always verify final compliance against published CSA, UL, NFPA, CEC/NEC, or IEC standards and your local authority having jurisdiction (AHJ).</p>
        <p>Third-party brand names (AutoCAD Electrical, EPLAN, Brady, Phoenix Contact, Weidmüller, Rittal, Komax, Schleuniger, Rockwell Automation, Siemens) belong to their respective owners and are used solely to describe cleanroom format compatibility.</p>
        <p class="footer-origin">Made with love in Canada.</p>
      </div>
    </div>
  </footer>"""


def render_blog_index(posts: list[Post], as_of: dt.date) -> str:
    cards: list[str] = []
    item_list_elements = []
    blog_post_ld = []

    hub_og_image = (
        f"{SITE_URL}{posts[0].explainer_image}"
        if posts
        else f"{SITE_URL}/images/preview-studio-split-2d-3d.png"
    )
    hub_og_alt = (
        posts[0].explainer_alt
        if posts
        else "KlemCAD industrial control panel ECAD blog and engineering diagrams"
    )

    for idx, post in enumerate(posts, start=1):
        url = f"/blog/{post.slug}/"
        full_url = f"{SITE_URL}{url}"
        item_list_elements.append(
            {
                "@type": "ListItem",
                "position": idx,
                "url": full_url,
                "name": post.title,
            }
        )
        blog_post_ld.append(
            {
                "@type": "BlogPosting",
                "headline": post.title,
                "url": full_url,
                "datePublished": post.date.isoformat(),
                "author": {"@type": "Person", "name": post.author},
                "image": f"{SITE_URL}{post.explainer_image}",
            }
        )
        future_tag = (
            '<span class="tut-badge is-planned">Scheduled</span>'
            if post.date > as_of
            else f'<span class="tut-badge is-std">{html.escape(post.category)}</span>'
        )
        pic_html = render_explainer_picture(
            post.explainer_image,
            post.explainer_alt,
            loading="eager" if idx == 1 else "lazy",
            fetchpriority="high" if idx == 1 else "",
        )
        cards.append(
            f"""          <article class="blog-card">
            <a class="blog-card-media" href="{url}" aria-label="{html.escape(post.title, quote=True)}">
              {pic_html}
            </a>
            <div class="blog-card-body">
              <div class="blog-card-top">
                <time class="blog-date" datetime="{post.date.isoformat()}">{format_human_date(post.date)}</time>
                {future_tag}
              </div>
              <h2><a href="{url}">{html.escape(post.title)}</a></h2>
              <p>{html.escape(post.description)}</p>
              <div class="blog-card-footer">
                <span>{html.escape(post.author)} · {html.escape(post.reading_time)}</span>
                <a class="tut-card-link" href="{url}">Read article &rarr;</a>
              </div>
            </div>
          </article>"""
        )

    if not cards:
        cards_html = """          <div class="tut-outcome">
            <strong>No published posts yet</strong>
            <p>Articles scheduled for future dates publish automatically on their release date.</p>
          </div>"""
    else:
        cards_html = "\n\n".join(cards)

    json_ld = json.dumps(
        {
            "@context": "https://schema.org",
            "@graph": [
                {
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"@type": "ListItem", "position": 1, "name": "KlemCAD", "item": f"{SITE_URL}/"},
                        {"@type": "ListItem", "position": 2, "name": "Blog", "item": f"{SITE_URL}/blog/"},
                    ],
                },
                {
                    "@type": "Blog",
                    "name": "KlemCAD Control Panel Engineering Blog",
                    "url": f"{SITE_URL}/blog/",
                    "inLanguage": "en",
                    "description": "Shop-floor articles on CSA C22.2 No. 14/286, UL 508A, NFPA 79, SCCR audits, closed-door clearance, CNC cutouts, and standalone control panel ECAD.",
                    "publisher": {
                        "@type": "Organization",
                        "name": "KlemCAD",
                        "url": f"{SITE_URL}/",
                    },
                    "blogPost": blog_post_ld,
                },
                {
                    "@type": "ItemList",
                    "name": "Published Articles",
                    "itemListElement": item_list_elements,
                },
            ],
        },
        indent=2,
    )

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#0c1017" media="(prefers-color-scheme: dark)">
  <meta name="theme-color" content="#f6f8fb" media="(prefers-color-scheme: light)">

  <title>Control Panel Engineering Blog: CSA &amp; UL 508A | KlemCAD</title>
  <meta name="description" content="Practical control panel engineering guides for shops and wiremen: CSA C22.2 No. 286, UL 508A SCCR traces, closed-door CNC cutouts, and bench wiring.">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="{SITE_URL}/blog/">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="alternate" type="application/rss+xml" title="KlemCAD Blog RSS" href="{SITE_URL}/blog/feed.xml">

  <meta property="og:site_name" content="KlemCAD">
  <meta property="og:locale" content="en_CA">
  <meta property="og:type" content="website">
  <meta property="og:url" content="{SITE_URL}/blog/">
  <meta property="og:title" content="Control Panel Engineering Blog: CSA &amp; UL 508A | KlemCAD">
  <meta property="og:description" content="Plain-spoken notes for panel shops building to CSA C22.2 No. 14/286, UL 508A, NFPA 79, and IEC 60890.">
  <meta property="og:image" content="{html.escape(hub_og_image, quote=True)}">
  <meta property="og:image:width" content="1344">
  <meta property="og:image:height" content="756">
  <meta property="og:image:alt" content="{html.escape(hub_og_alt, quote=True)}">

  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="Control Panel Engineering Blog: CSA &amp; UL 508A | KlemCAD">
  <meta name="twitter:description" content="Practical panel-shop guides on SCCR audits, door clearances, CNC cutouts, and bench wiring.">
  <meta name="twitter:image" content="{html.escape(hub_og_image, quote=True)}">
  <meta name="twitter:image:alt" content="{html.escape(hub_og_alt, quote=True)}">

  <link rel="stylesheet" href="/styles.css?v=7">
  <link rel="stylesheet" href="/tutorial/tutorial.css?v=1">
  <link rel="stylesheet" href="/blog/blog.css?v=4">
  <script src="/site.js?v=3" defer></script>

  <script type="application/ld+json">
{json_ld}
  </script>
</head>
<body>
  <a href="#main-content" class="skip-link visually-hidden">Skip to main content</a>

{render_header(active_blog=True)}

  <main id="main-content">
    <section class="blog-hero">
      <div class="container">
        <nav aria-label="Breadcrumb">
          <ol class="tut-breadcrumbs">
            <li><a href="/">Home</a></li>
            <li aria-current="page">Blog</li>
          </ol>
        </nav>

        <span class="eyebrow">Control panel shop notes</span>
        <h1>Practical engineering notes for control panel shops and wiremen.</h1>
        <p class="lead">
          Plain-spoken guides on passing CSA C22.2 No. 14 / No. 286 and UL 508A inspection on the first try, avoiding door crashes and rework, and cutting hours off bench wiring.
        </p>

        <div class="blog-meta-bar">
          <span class="tut-badge is-live">{len(posts)} Published Articles</span>
          <span class="tut-badge is-std">CSA C22.2 No. 14 &amp; 286</span>
          <span class="tut-badge is-std">UL 508A · NFPA 79 · IEC 60890</span>
          <a class="blog-rss-pill" href="/blog/feed.xml">RSS Feed</a>
        </div>

        <p class="blog-standalone-note">
          <strong>Native, standalone engineering (no AutoCAD runtime or cloud vault required):</strong> KlemCAD is built from scratch around published CSA, UL 508A, NFPA 79, and IEC 60890 standards and open file formats, so every job stays local on your own drive or shop network.
        </p>
      </div>
    </section>

    <section class="section" aria-label="Published articles">
      <div class="container blog-grid-wrap">
        <div class="blog-grid">
{cards_html}
        </div>
      </div>
    </section>
  </main>

{render_footer()}
</body>
</html>
"""


def render_post_page(
    post: Post,
    all_posts: list[Post],
    prev_post: Post | None,
    next_post: Post | None,
    as_of: dt.date,
) -> str:
    canonical = f"{SITE_URL}/blog/{post.slug}/"
    explainer_abs = f"{SITE_URL}{post.explainer_image}"
    all_keywords = list(dict.fromkeys(post.standards + post.keywords))

    standards_badges = "\n          ".join(
        f'<span class="tut-badge is-std">{html.escape(std)}</span>' for std in post.standards
    )

    article_tags_meta = "\n  ".join(
        f'<meta property="article:tag" content="{html.escape(tag, quote=True)}">'
        for tag in all_keywords
    )

    toc_entries = list(post.toc)
    if post.faqs:
        toc_entries.append(("frequently-asked-questions", "Frequently asked questions"))

    def strip_md_code(label: str) -> str:
        return re.sub(r"`([^`]*)`", r"\1", label)

    toc_items = "\n          ".join(
        f'<li><a href="#{hid}">{html.escape(strip_md_code(title))}</a></li>' for hid, title in toc_entries
    )

    recent_items = "\n          ".join(
        f'<li><a href="/blog/{p.slug}/"{" aria-current=\"page\"" if p.slug == post.slug else ""}>{html.escape(p.title)}</a></li>'
        for p in all_posts
    )

    scheduled_banner = (
        f'<div class="blog-scheduled-banner">Preview mode: scheduled to publish automatically on {post.date.isoformat()} (UTC).</div>'
        if post.date > as_of
        else ""
    )

    explainer_caption = (
        f"\n            <figcaption>{render_inline(post.explainer_caption)}</figcaption>"
        if post.explainer_caption
        else ""
    )

    explainer_pic = render_explainer_picture(
        post.explainer_image,
        post.explainer_alt,
        loading="eager",
        fetchpriority="high",
    )

    faq_html = ""
    if post.faqs:
        details_blocks = []
        for idx, (q, a) in enumerate(post.faqs):
            open_attr = " open" if idx == 0 else ""
            details_blocks.append(
                f"""            <details{open_attr}>
              <summary>{html.escape(q)}</summary>
              <div class="faq-body">
                <p>{render_inline(a)}</p>
              </div>
            </details>"""
            )
        faq_html = f"""        <section id="frequently-asked-questions" class="blog-faq" aria-labelledby="post-faq-heading">
          <h2 id="post-faq-heading">Frequently asked questions</h2>
          <div class="accordion">
{chr(10).join(details_blocks)}
          </div>
        </section>"""

    prev_link = (
        f"""          <a href="/blog/{prev_post.slug}/">
            <span>Older Post</span>
            <strong>&larr; {html.escape(prev_post.title)}</strong>
          </a>"""
        if prev_post
        else """          <a href="/blog/">
            <span>Back to Blog</span>
            <strong>&larr; All Articles</strong>
          </a>"""
    )

    next_link = (
        f"""          <a class="is-next" href="/blog/{next_post.slug}/">
            <span>Newer Post</span>
            <strong>{html.escape(next_post.title)} &rarr;</strong>
          </a>"""
        if next_post
        else f"""          <a class="is-next" href="{html.escape(post.related_tutorial, quote=True)}">
            <span>Hands-On Walkthrough</span>
            <strong>{html.escape(post.related_tutorial_title)} &rarr;</strong>
          </a>"""
    )

    graph: list[dict] = [
        {
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "KlemCAD", "item": f"{SITE_URL}/"},
                {"@type": "ListItem", "position": 2, "name": "Blog", "item": f"{SITE_URL}/blog/"},
                {"@type": "ListItem", "position": 3, "name": post.title, "item": canonical},
            ],
        },
        {
            "@type": "BlogPosting",
            "headline": post.title,
            "description": post.description,
            "inLanguage": "en",
            "articleSection": post.category,
            "keywords": ", ".join(all_keywords),
            "wordCount": post.word_count,
            "isAccessibleForFree": True,
            "datePublished": f"{post.date.isoformat()}T13:00:00Z",
            "dateModified": f"{post.updated.isoformat()}T13:00:00Z",
            "author": {"@type": "Person", "name": post.author, "url": f"{SITE_URL}/"},
            "publisher": {
                "@type": "Organization",
                "name": "KlemCAD",
                "url": f"{SITE_URL}/",
                "logo": {
                    "@type": "ImageObject",
                    "url": f"{SITE_URL}/favicon.svg",
                },
            },
            "image": {
                "@type": "ImageObject",
                "url": explainer_abs,
                "width": 1344,
                "height": 756,
                "caption": post.explainer_title,
            },
            "mainEntityOfPage": {
                "@type": "WebPage",
                "@id": canonical,
            },
        },
    ]

    if post.faqs:
        graph.append(
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": q,
                        "acceptedAnswer": {"@type": "Answer", "text": a},
                    }
                    for q, a in post.faqs
                ],
            }
        )

    json_ld = json.dumps({"@context": "https://schema.org", "@graph": graph}, indent=2)

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#0c1017" media="(prefers-color-scheme: dark)">
  <meta name="theme-color" content="#f6f8fb" media="(prefers-color-scheme: light)">

  <title>{html.escape(post.seo_title)}</title>
  <meta name="description" content="{html.escape(post.description, quote=True)}">
  <meta name="author" content="{html.escape(post.author, quote=True)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="{canonical}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="alternate" type="application/rss+xml" title="KlemCAD Blog RSS" href="{SITE_URL}/blog/feed.xml">

  <meta property="og:site_name" content="KlemCAD">
  <meta property="og:locale" content="en_CA">
  <meta property="og:type" content="article">
  <meta property="og:url" content="{canonical}">
  <meta property="og:title" content="{html.escape(post.title, quote=True)}">
  <meta property="og:description" content="{html.escape(post.description, quote=True)}">
  <meta property="og:image" content="{explainer_abs}">
  <meta property="og:image:width" content="1344">
  <meta property="og:image:height" content="756">
  <meta property="og:image:alt" content="{html.escape(post.explainer_alt, quote=True)}">
  <meta property="article:published_time" content="{post.date.isoformat()}T13:00:00Z">
  <meta property="article:modified_time" content="{post.updated.isoformat()}T13:00:00Z">
  <meta property="article:author" content="{html.escape(post.author, quote=True)}">
  <meta property="article:section" content="{html.escape(post.category, quote=True)}">
  {article_tags_meta}

  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{html.escape(post.title, quote=True)}">
  <meta name="twitter:description" content="{html.escape(post.description, quote=True)}">
  <meta name="twitter:image" content="{explainer_abs}">
  <meta name="twitter:image:alt" content="{html.escape(post.explainer_alt, quote=True)}">

  <link rel="stylesheet" href="/styles.css?v=7">
  <link rel="stylesheet" href="/tutorial/tutorial.css?v=1">
  <link rel="stylesheet" href="/blog/blog.css?v=4">
  <script src="/site.js?v=3" defer></script>

  <script type="application/ld+json">
{json_ld}
  </script>
</head>
<body>
  <a href="#main-content" class="skip-link visually-hidden">Skip to main content</a>

{render_header(active_blog=True)}

  <main id="main-content">
    <section class="blog-hero">
      <div class="container">
        <nav aria-label="Breadcrumb">
          <ol class="tut-breadcrumbs">
            <li><a href="/">Home</a></li>
            <li><a href="/blog/">Blog</a></li>
            <li aria-current="page">{html.escape(post.category)}</li>
          </ol>
        </nav>

        <span class="eyebrow">{html.escape(post.category)} · {html.escape(post.reading_time)}</span>
        <h1>{html.escape(post.title)}</h1>
        <p class="lead">{html.escape(post.description)}</p>

        <div class="blog-meta-bar">
          <span class="blog-date">By <a href="/impressum/#operator">{html.escape(post.author)}</a></span>
          <time class="blog-date" datetime="{post.date.isoformat()}">Published {format_human_date(post.date)}</time>
          <span class="tut-badge is-live">Standalone Local-First ECAD</span>
          {standards_badges}
        </div>
      </div>
    </section>

    <div class="container tut-layout">
      <aside class="tut-sidebar" aria-label="Article navigation">
        <div class="tut-sidebar-title">On this page</div>
        <ul class="tut-toc-list">
          {toc_items}
        </ul>

        <div class="tut-sidebar-title">More on the blog</div>
        <ul class="tut-lesson-nav">
          {recent_items}
        </ul>

        <div class="blog-side-cta">
          <strong>Own KlemCAD forever</strong>
          <p>Founding Launch perpetual ECAD: $49 Maker (reg. $99), $399 Pro Shop (reg. $499 at v1.0), or $1,999 Shop Team (5+ seats, 1 yr updates &amp; phone support).</p>
          <a class="btn btn-primary" href="{html.escape(post.cta_url, quote=True)}">{html.escape(post.cta_button)}</a>
          {f'<a class="btn btn-secondary" href="{html.escape(post.sample_url, quote=True)}" download>{html.escape(post.sample_label)}</a>' if post.sample_url and post.sample_label else ''}
        </div>
      </aside>

      <article class="blog-article">
        {scheduled_banner}

        <figure class="blog-figure">
          <div class="blueprint-frame">
            <div class="blueprint-chrome">
              <strong>{html.escape(post.explainer_title)}</strong>
              <span class="blueprint-tag">Engineering Explainer Diagram</span>
            </div>
            <div class="blueprint-canvas is-explainer">
              <a class="preview-zoom" href="{html.escape(post.explainer_image, quote=True)}" target="_blank" rel="noopener" aria-label="Open full-size {html.escape(post.explainer_title, quote=True)} diagram">
                {explainer_pic}
              </a>
            </div>
          </div>{explainer_caption}
        </figure>

        <div class="blog-prose">
          {post.body_html}
        </div>

{faq_html}

        <aside class="blog-author-box" aria-label="About the author">
          <div class="blog-author-avatar" aria-hidden="true">RR</div>
          <div class="blog-author-meta">
            <strong>Written by <a href="/impressum/#operator">{html.escape(post.author)}</a> · Founder &amp; Developer of KlemCAD (British Columbia, Canada)</strong>
            <p>Building standalone, offline industrial control panel ECAD directly with North American CSA C22.2 No. 14/286 and UL 508A shops. Send a sample BOM or question anytime to <a href="mailto:contact@klemcad.com">contact@klemcad.com</a>.</p>
          </div>
        </aside>

        <section class="blog-cta-box" aria-label="Next steps">
          <h2>{html.escape(post.cta_heading)}</h2>
          <p>{render_inline(post.cta_body)}</p>
          <div class="btn-row">
            <a class="btn btn-primary" href="{html.escape(post.cta_url, quote=True)}">{html.escape(post.cta_button)}</a>
            {f'<a class="btn btn-secondary" href="{html.escape(post.sample_url, quote=True)}" download>{html.escape(post.sample_label)}</a>' if post.sample_url and post.sample_label else f'<a class="btn btn-secondary" href="{html.escape(post.related_tutorial, quote=True)}">{html.escape(post.related_tutorial_title)}</a>'}
          </div>
          <p class="blog-cta-sub">
            Want to see the exact workflow first? <a href="{html.escape(post.related_tutorial, quote=True)}">{html.escape(post.related_tutorial_title)}</a> or {f'<a href="{html.escape(encode_klem_live_editor_url(post.live_editor_klem, preview=post.live_editor_preview, split=post.live_editor_split), quote=True)}" target="_blank" rel="noopener">open this cabinet in the free browser Live Editor</a>' if post.live_editor_klem else '<a href="/live-editor/">try the free single-cabinet browser Live Editor</a>'}.
          </p>
        </section>

        <nav class="tut-pager" aria-label="Article pagination">
{prev_link}
{next_link}
        </nav>
      </article>
    </div>
  </main>

{render_footer()}
</body>
</html>
"""


def render_rss(posts: list[Post], as_of: dt.date) -> str:
    items: list[str] = []
    for post in posts:
        link = f"{SITE_URL}/blog/{post.slug}/"
        img_file = PUBLIC_DIR / post.explainer_image.lstrip("/")
        img_size = img_file.stat().st_size if img_file.exists() else 0
        enclosure = (
            f'\n      <enclosure url="{SITE_URL}{html.escape(post.explainer_image, quote=True)}" length="{img_size}" type="image/jpeg"/>'
            if img_size > 0
            else ""
        )
        items.append(
            f"""    <item>
      <title>{html.escape(post.title)}</title>
      <link>{link}</link>
      <guid isPermaLink="true">{link}</guid>
      <author>contact@klemcad.com ({html.escape(post.author)})</author>
      <category>{html.escape(post.category)}</category>
      <pubDate>{format_rfc2822_date(post.date)}</pubDate>
      <description>{html.escape(post.description)}</description>{enclosure}
    </item>"""
        )

    last_build = format_rfc2822_date(posts[0].date if posts else as_of)
    items_xml = "\n".join(items)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>KlemCAD Blog</title>
    <link>{SITE_URL}/blog/</link>
    <description>Control panel engineering notes for independent shops building to CSA C22.2 No. 14/286, UL 508A, NFPA 79, and IEC 60890.</description>
    <language>en-ca</language>
    <lastBuildDate>{last_build}</lastBuildDate>
    <atom:link href="{SITE_URL}/blog/feed.xml" rel="self" type="application/rss+xml"/>
{items_xml}
  </channel>
</rss>
"""


def update_sitemap(posts: list[Post], as_of: dt.date) -> None:
    if not SITEMAP_PATH.exists():
        return
    raw = SITEMAP_PATH.read_text(encoding="utf-8")
    # Ensure Google Image Sitemap namespace is declared cleanly on <urlset>
    if "xmlns:image=" not in raw:
        raw = raw.replace(
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
        )
    cleaned = re.sub(
        r"\s*<url>\s*<loc>https://klemcad\.com/blog/[^<]*</loc>.*?</url>",
        "",
        raw,
        flags=re.DOTALL,
    )
    blog_lastmod = posts[0].date.isoformat() if posts else as_of.isoformat()
    blog_entries = [
        f"""  <url>
    <loc>{SITE_URL}/blog/</loc>
    <lastmod>{blog_lastmod}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>
  </url>"""
    ]
    for post in posts:
        blog_entries.append(
            f"""  <url>
    <loc>{SITE_URL}/blog/{post.slug}/</loc>
    <lastmod>{post.updated.isoformat()}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
    <image:image>
      <image:loc>{SITE_URL}{html.escape(post.explainer_image)}</image:loc>
      <image:title>{html.escape(post.explainer_title)}</image:title>
    </image:image>
  </url>"""
        )

    insertion = "\n" + "\n".join(blog_entries) + "\n</urlset>"
    updated = cleaned.replace("</urlset>", insertion)
    updated = re.sub(r"\n{3,}", "\n", updated)
    SITEMAP_PATH.write_text(updated, encoding="utf-8")


def verify_outputs(posts: list[Post]) -> list[str]:
    errors: list[str] = []

    for post in posts:
        if not post.neon_reviewed:
            errors.append(f"{post.source_path}: neon_reviewed is not true (must pass Gemini Neon High review)")
        if not post.cta_url.startswith(f"{SITE_URL}/#"):
            errors.append(f"{post.source_path}: cta_url must deep-link to {SITE_URL}/#... (got {post.cta_url!r})")
        if len(post.seo_title) > 68:
            errors.append(f"{post.source_path}: seo_title too long for SERP ({len(post.seo_title)} chars; keep <= 68)")
        if len(post.description) > 165:
            errors.append(f"{post.source_path}: meta description too long for SERP ({len(post.description)} chars; keep <= 165)")
        if len(post.description) < 90:
            errors.append(f"{post.source_path}: meta description too short ({len(post.description)} chars; aim for 120-160)")
        img_rel = post.explainer_image.lstrip("/")
        if not (PUBLIC_DIR / img_rel).exists():
            errors.append(f"{post.source_path}: explainer_image not found at public/{img_rel}")
        if not webp_sibling_url(post.explainer_image):
            errors.append(f"{post.source_path}: missing WebP sibling for {post.explainer_image} (required for fast LCP)")
        if post.screenshot_image:
            shot_rel = post.screenshot_image.lstrip("/")
            if not (PUBLIC_DIR / shot_rel).exists():
                errors.append(f"{post.source_path}: screenshot_image not found at public/{shot_rel}")
        if post.sample_url:
            samp_rel = post.sample_url.lstrip("/")
            if not (PUBLIC_DIR / samp_rel).exists():
                errors.append(f"{post.source_path}: sample_url file not found at public/{samp_rel}")
        if post.live_editor_before_klem and not post.live_editor_klem:
            errors.append(f"{post.source_path}: live_editor_before_klem requires a paired fixed live_editor_klem")
        for field_name, klem_url in (
            ("live_editor_klem", post.live_editor_klem),
            ("live_editor_before_klem", post.live_editor_before_klem),
        ):
            if not klem_url:
                continue
            klem_rel = klem_url.lstrip("/")
            if not (PUBLIC_DIR / klem_rel).exists():
                errors.append(f"{post.source_path}: {field_name} not found at public/{klem_rel}")
            else:
                encoded_url = encode_klem_live_editor_url(
                    klem_url,
                    preview=post.live_editor_preview,
                    split=post.live_editor_split,
                )
                full_live_url = f"{SITE_URL}{encoded_url}"
                if len(full_live_url) >= 3500:
                    errors.append(
                        f"{post.source_path}: {field_name} ?z= URL exceeds 3,500-char target ({len(full_live_url)} chars)"
                    )

    generated_files = sorted(BLOG_OUT_DIR.rglob("*.html")) + [BLOG_OUT_DIR / "feed.xml"]
    for path in generated_files:
        if not path.exists():
            continue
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

        if path.suffix == ".html":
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

    for xml_path in (BLOG_OUT_DIR / "feed.xml", SITEMAP_PATH):
        if xml_path.exists():
            try:
                ET.fromstring(xml_path.read_text(encoding="utf-8"))
            except ET.ParseError as exc:
                errors.append(f"{xml_path}: invalid XML ({exc})")

    import verify_tutorials

    errors.extend(verify_tutorials.verify_all(PUBLIC_DIR))

    return errors


def build(as_of: dt.date, include_future: bool, verify: bool) -> int:
    BLOG_OUT_DIR.mkdir(parents=True, exist_ok=True)
    POSTS_DIR.mkdir(parents=True, exist_ok=True)

    all_loaded = [load_post(p) for p in sorted(POSTS_DIR.glob("*.md"))]
    slugs_seen: set[str] = set()
    for p in all_loaded:
        if p.slug in slugs_seen:
            raise ValueError(f"Duplicate blog slug detected: {p.slug}")
        slugs_seen.add(p.slug)

    published: list[Post] = []
    skipped_future: list[Post] = []
    skipped_drafts: list[Post] = []

    for post in all_loaded:
        if post.draft:
            skipped_drafts.append(post)
            continue
        if post.date > as_of and not include_future:
            skipped_future.append(post)
            continue
        post.body_html, post.toc = render_markdown(post.body_md, post)
        published.append(post)

    published.sort(key=lambda p: (p.date, p.slug), reverse=True)

    active_slugs = {p.slug for p in published}
    for entry in BLOG_OUT_DIR.iterdir():
        if entry.is_dir() and entry.name not in active_slugs:
            shutil.rmtree(entry)

    for idx, post in enumerate(published):
        newer = published[idx - 1] if idx > 0 else None
        older = published[idx + 1] if idx + 1 < len(published) else None
        post_dir = BLOG_OUT_DIR / post.slug
        post_dir.mkdir(parents=True, exist_ok=True)
        (post_dir / "index.html").write_text(
            render_post_page(post, published, older, newer, as_of),
            encoding="utf-8",
        )

    (BLOG_OUT_DIR / "index.html").write_text(render_blog_index(published, as_of), encoding="utf-8")
    (BLOG_OUT_DIR / "feed.xml").write_text(render_rss(published, as_of), encoding="utf-8")
    update_sitemap(published, as_of)

    print(
        f"Blog build complete (as_of={as_of.isoformat()}): "
        f"{len(published)} published, {len(skipped_future)} scheduled for future, {len(skipped_drafts)} drafts."
    )
    for post in published:
        print(f"  [PUBLISHED] {post.date.isoformat()}  /blog/{post.slug}/ ({post.word_count} words)")
    for post in skipped_future:
        print(f"  [SCHEDULED] {post.date.isoformat()}  {post.slug} (not written to public/)")

    if verify:
        errors = verify_outputs(published)
        if errors:
            print("Blog verification FAILED:", file=sys.stderr)
            for err in errors:
                print(f"  - {err}", file=sys.stderr)
            return 1
        print(
            "Blog verification PASSED (0 em-dashes, 0 banned words, valid JSON-LD/XML, "
            "SERP lengths OK, WebP explainers present)."
        )

    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Build klemcad.com/blog from Markdown posts.")
    parser.add_argument(
        "--as-of",
        help="Effective publish cutoff date (YYYY-MM-DD). Defaults to today's UTC date.",
    )
    parser.add_argument(
        "--include-future",
        action="store_true",
        help="Include future-dated posts for local preview.",
    )
    parser.add_argument(
        "--verify",
        action="store_true",
        help="Verify zero em-dashes, clean copy rules, SEO metadata, JSON-LD, XML, and images.",
    )
    args = parser.parse_args()

    as_of = dt.date.fromisoformat(args.as_of) if args.as_of else dt.datetime.now(dt.timezone.utc).date()
    return build(as_of=as_of, include_future=args.include_future, verify=args.verify)


if __name__ == "__main__":
    raise SystemExit(main())
