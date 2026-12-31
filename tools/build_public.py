"""Validate public pages, then prepare AdSense only in the production build.

Run with no settings for the normal offline check. See ADSENSE.md.
"""
from html.parser import HTMLParser
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

from verify_sitemap import NS, PRIVATE_PAGES, ROOT, SITE, verify


NO_ADS = {
    "/cotizar.html", "/contacto.html", "/contact-en.html",
    "/privacy.html", "/privacidad.html",
}
BLOG_INDEX = {"/blog.html", "/blog-en.html"}
HOME = {"/", "/index-en.html"}
SERVICES = {
    "/bottom-paint.html", "/bottom-paint-en.html", "/gelcoat-en.html",
    "/ceramic-coating.html", "/ceramic-coating-en.html",
    "/paint-polishing.html", "/paint-polishing-en.html", "/ppf.html", "/ppf-en.html",
}
START = "<!-- cbd:adsense -->"
END = "<!-- /cbd:adsense -->"
BLOCK = re.compile(re.escape(START) + r".*?" + re.escape(END) + r"\n?", re.S)

# Inline media queries for a responsive Display unit. Leave an empty lane
# for the fixed WhatsApp control, including its focus ring and safe area.
# See https://support.google.com/adsense/answer/9183363
STYLE = """<style>
.cbd-ad,.cbd_display { display:none; transition:none!important; animation:none!important }
@media screen and (min-width:384px) and (min-width:24em) and (min-height:360px) {
  .cbd-ad { display:block; padding:48px 0; text-align:center;
    padding-right:max(0px, 318px + 12rem - 100vw + 2 * env(safe-area-inset-right, 0px));
    font:12px/24px system-ui,sans-serif; color:#475569; background:#fff }
  .cbd-ad-dark { background:#001f3f; color:#cbd5e1 }
  .cbd-ad-home { background:#f8fafc }
  .cbd_display { display:block; margin:auto; width:234px; height:60px }
}
@media screen and (min-width:768px) and (min-width:48em) {
  .cbd_display { width:468px }
}
</style>"""


class Article(HTMLParser):
    """Locate section breaks in the known editorial containers without reserializing HTML."""
    VOID = set("area base br col embed hr img input link meta param source track wbr".split())
    TEXT = {"article-wrap", "prose", "max-w-3xl", "max-w-4xl"}
    EXCLUDE = {"header", "nav", "footer", "aside", "script", "style", "template",
               "button", "details", "form", "figure", "summary", "a"}

    def __init__(self):
        super().__init__()
        self.stack = []
        self.breaks = []
        self.controls = []
        self.words = 0
        self.last = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = set((attrs.get("class") or "").split())
        excluded = (tag in self.EXCLUDE or "hidden" in attrs or attrs.get("aria-hidden") == "true"
                    or classes & {"article-cta", "related", "cbd-card", "cbd-article-hero",
                                  "grid", "flex", "hidden", "fixed", "sticky"})
        if tag in {"a", "button", "summary", "img", "iframe", "input", "video"}:
            self.controls.append(self.words)
        if (tag == "h2" and self.last in {"p", "ol", "ul"} and self.stack
                and self.stack[-1][1] & self.TEXT and not any(skip for _, _, skip in self.stack)):
            self.breaks.append((self.words, self.getpos()))
        self.last = None
        if tag not in self.VOID:
            self.stack.append((tag, classes, excluded))

    def handle_endtag(self, tag):
        if self.stack and self.stack[-1][0] == tag:
            self.stack.pop()
            self.last = tag

    def handle_data(self, data):
        if not any(skip for _, _, skip in self.stack):
            self.words += len(data.split())

    def position(self, main):
        self.feed(main)
        self.close()
        if self.stack or self.words < 400:
            return None
        # One break near the middle, with real copy before and after.
        safe = [(n, pos) for n, pos in self.breaks if 160 <= n <= self.words - 140
                and all(abs(n - control) >= 18 for control in self.controls)]
        if safe:
            _, (line, column) = min(safe, key=lambda item: abs(self.words / 2 - item[0]))
            return sum(map(len, main.splitlines(keepends=True)[:line - 1])) + column
        return None


def placement(path, html, mode):
    """Fail closed when a template loses its reviewed boundary."""
    if mode not in {"blog", "public"} or path in NO_ADS:
        return None
    main = re.search(r"<main\b[^>]*>(.*?)</main>", html, re.S)
    if not main and "<main" not in html and "<footer" in html:
        # Legacy templates predate <main>. Stop at the first footer;
        # Article still rejects headers, navigation and non-editorial parents.
        main = re.search(r"<body\b[^>]*>(.*?)(?=<footer\b)", html, re.S)
    if not main or (path not in HOME and re.search(r"<form\b", html, re.I)):
        return None
    body = main[1]
    if path.startswith("/blog/"):
        pos = Article().position(body)
        return None if pos is None else main.start(1) + pos
    if path in BLOG_INDEX and 'id="blog-hub"' in body:
        anchor = r"</section>\s*(?=<!-- Newsletter CTA -->\s*<section\b)"
    elif mode == "public" and path in HOME and 'id="blog-preview"' in body:
        # Above the wave and the entire FAQ, never in the quote/contact section.
        anchor = (r"</section>\s*(?=<!-- Wave divider: Blog .*? -->\s*<div [^>]+></div>"
                  r"\s*<!-- FAQ Section -->\s*<section\b[^>]*\bid=\"faq\")")
    elif mode == "public" and path in SERVICES:
        anchor = r'</section>\s*(?:<!--[^>]*-->\s*)?(?=<section\b[^>]*\bid="faq")'
    else:
        return None
    matches = list(re.finditer(anchor, body))
    if len(matches) == 1:
        return main.start(1) + matches[0].end()
    return None


def ad_tag(publisher, active):
    if not publisher:
        return ""
    tag = f'<meta name="google-adsense-account" content="{publisher}">'
    if active:
        tag += (f'\n{STYLE}\n<script async crossorigin="anonymous" '
                'src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'
                f'?client={publisher}"></script>')
    return f"{START}\n{tag}\n{END}\n"


def ad_unit(path, publisher, slot, html):
    label = "Advertisements" if re.search(r'<html\b[^>]*\blang="en\b', html) else "Anuncios"
    variant = " cbd-ad-dark" if path in BLOG_INDEX else " cbd-ad-home" if path in HOME else ""
    return (f'{START}\n<div class="cbd-ad{variant}">{label}\n'
            f'<ins class="adsbygoogle cbd_display" data-ad-client="{publisher}" '
            f'data-ad-slot="{slot}"></ins>\n'
            '<script>(adsbygoogle = window.adsbygoogle || []).push({});</script>\n'
            f'</div>\n{END}\n')


def prepare(root: Path, env):
    mode = env.get("ADSENSE_MODE", "off")
    if env.get("VERCEL_ENV") != "production":
        return 0
    if mode not in {"off", "verify", "blog", "public"}:
        raise ValueError("ADSENSE_MODE must be off, verify, blog or public")
    publisher = env.get("ADSENSE_CLIENT", "").strip() if mode != "off" else ""
    if mode != "off" and (not re.fullmatch(r"ca-pub-\d{16}", publisher, re.ASCII)
                          or publisher == "ca-pub-" + "0" * 16):
        raise ValueError("Supply your own ca-pub- publisher ID (16 digits)")
    slot = env.get("ADSENSE_SLOT", "").strip()
    if mode in {"blog", "public"}:
        if env.get("ADSENSE_READY") != "yes" or env.get("ADSENSE_AUTO_ADS") != "off":
            raise ValueError("Confirm approval, CMP, manual slot and Auto ads OFF first")
        if (not re.fullmatch(r"[0-9]{10}", slot) or len(set(slot)) == 1
                or slot in "0123456789" * 2 or slot in "9876543210" * 2):
            raise ValueError("Supply your own 10-digit responsive Display ad slot (ADSENSE_SLOT)")

    # Only sitemap HTML can receive a tag. Apps, quotes and documents are not crawled.
    edits = {}
    active = 0
    for loc in ET.parse(root / "sitemap.xml").findall("sm:url/sm:loc", NS):
        url = loc.text.strip()
        path = urlsplit(url).path
        if (url != SITE + path or path.lstrip("/") in PRIVATE_PAGES
                or not re.fullmatch(r"/(?:[\w-]+\.html|blog/[\w-]+/)?", path)):
            raise ValueError(f"Unrecognized public route {url}")
        page = root / path.lstrip("/")
        if page.is_dir():
            page /= "index.html"
        original = page.read_text(encoding="utf-8")
        clean = BLOCK.sub("", original)
        if (any(tag in clean for tag in ("adsbygoogle", "google-adsense-account", START, END))
                or clean.count("</head>") != 1):
            raise ValueError(f"Check existing tags in {path} before building")
        pos = placement(path, clean, mode)
        if pos is not None:
            clean = clean[:pos] + ad_unit(path, publisher, slot, clean) + clean[pos:]
            active += 1
        markup = ad_tag(publisher, pos is not None)
        html = clean.replace("</head>", markup + "</head>", 1)
        if html != original:
            edits[page] = html

    # Never replace a publisher's hand-maintained or multi-network file.
    sellers = root / "ads.txt"
    if publisher:
        record = f"google.com, {publisher[3:]}, DIRECT, f08c47fec0942fa0\n"
        if sellers.exists() and sellers.read_text(encoding="utf-8").strip() != record.strip():
            raise ValueError("Existing ads.txt requires manual review")
        edits[sellers] = record
    for file, contents in edits.items():
        file.write_text(contents, encoding="utf-8")
    print(f"AdSense: {mode}; ad scripts: {active}")
    return active


if __name__ == "__main__":
    if verify(ROOT):
        sys.exit(1)
    prepare(ROOT, os.environ)
