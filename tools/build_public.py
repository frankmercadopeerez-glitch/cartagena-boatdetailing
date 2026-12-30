"""Validate public pages, then prepare AdSense only in the production build.

Run with no settings for the normal offline check. See ADSENSE.md.
"""
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

from verify_sitemap import NS, ROOT, SITE, verify


NO_ADS = {
    "/cotizar.html", "/contacto.html", "/contact-en.html",
    "/privacy.html", "/privacidad.html",
}
START = "<!-- cbd:adsense -->"
END = "<!-- /cbd:adsense -->"
BLOCK = re.compile(re.escape(START) + r".*?" + re.escape(END) + r"\n?", re.S)


def ad_tag(path, publisher, mode):
    """Account verification is separate from loading Google's Auto ads."""
    if not publisher:
        return ""
    tag = f'<meta name="google-adsense-account" content="{publisher}">'
    article = path.startswith("/blog/") or path in {"/blog.html", "/blog-en.html"}
    if path not in NO_ADS and (mode == "public" or mode == "blog" and article):
        tag += ('\n<script async crossorigin="anonymous" '
                'src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'
                f'?client={publisher}"></script>')
    return f"{START}\n{tag}\n{END}\n"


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
    if mode in {"blog", "public"} and env.get("ADSENSE_READY") != "yes":
        raise ValueError("Confirm site approval, CMP settings and exclusions first (ADSENSE_READY=yes)")

    # Only sitemap HTML can receive a tag. Apps, quotes and documents are not crawled.
    edits = {}
    active = 0
    for loc in ET.parse(root / "sitemap.xml").findall("sm:url/sm:loc", NS):
        url = loc.text.strip()
        path = urlsplit(url).path
        if not url.startswith(SITE + "/") or not re.fullmatch(r"/(?:[\w-]+\.html|blog/[\w-]+/)?", path):
            raise ValueError(f"Unrecognized public route {url}")
        page = root / path.lstrip("/")
        if page.is_dir():
            page /= "index.html"
        original = page.read_text(encoding="utf-8")
        clean = BLOCK.sub("", original)
        if "adsbygoogle.js" in clean or "google-adsense-account" in clean or clean.count("</head>") != 1:
            raise ValueError(f"Check existing tags in {path} before building")
        markup = ad_tag(path, publisher, mode)
        active += int("adsbygoogle.js" in markup)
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
