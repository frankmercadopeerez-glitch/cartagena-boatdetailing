"""Offline bilingual content and asset checks. Run alongside verify_sitemap.py."""
import json
from collections import Counter, defaultdict
from functools import lru_cache
from html.parser import HTMLParser
from urllib.parse import unquote, urljoin, urlsplit
import xml.etree.ElementTree as ET

from verify_sitemap import ROOT, SITE, NS


@lru_cache(maxsize=None)
def file_names(folder):
    return {entry.name for entry in folder.iterdir()}


def exact_file(asset):
    # A path that works on Windows may return a 404 on the Linux host.
    file = ROOT / asset
    if not file.is_file():
        return False
    for component in file.relative_to(ROOT).parts:
        if component in (".", ".."):
            return False
    while file != ROOT:
        if file.name not in file_names(file.parent):
            return False
        file = file.parent
    return True


class Content(HTMLParser):
    def __init__(self, url):
        super().__init__()
        self.url = url
        self.tags = Counter()
        self.text = defaultdict(list)
        self.record = None
        self.alternates = {}
        self.cover = None
        self.lang = ""
        self.assets = set()
        self.errors = []
        self.level = 0

    def asset(self, value):
        if not value:
            self.errors.append("Empty asset URL")
            return
        src = urlsplit(urljoin(self.url, value))
        # Hosting injects the insights endpoint; there is no local file for it.
        if src.hostname == urlsplit(SITE).hostname and src.path != "/_vercel/insights/script.js":
            self.assets.add(unquote(src.path).lstrip("/"))

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.tags[tag] += 1
        if tag == "html":
            self.lang = a.get("lang", "").split("-")[0]
        if tag == "a" and a.get("href") == ("/privacy.html" if self.lang == "en" else "/privacidad.html"):
            self.tags["privacy"] += 1
        if tag == "link":
            if a.get("rel") in ("stylesheet", "icon", "apple-touch-icon"):
                self.asset(a.get("href"))
            if urlsplit(a.get("href", "")).path == "/css/valencia.css":
                self.tags["spain"] += 1
        if tag in ("title", "h1"):
            self.record = tag
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            level = int(tag[-1])
            if self.level and level > self.level + 1:
                self.errors.append(f"Jump from h{self.level} to {tag}")
            self.level = level
        if tag == "meta":
            if a.get("name") == "description":
                self.text["description"].append(a.get("content", ""))
            if a.get("property") == "og:image":
                self.tags["og:image"] += 1
                self.cover = a.get("content")
                self.asset(a.get("content"))
        if tag == "link" and a.get("hreflang"):
            self.alternates[a["hreflang"].split("-")[0]] = urljoin(self.url, a.get("href"))
        if tag == "img":
            self.asset(a.get("src"))
            if "alt" not in a or not a.get("width") or not a.get("height"):
                self.errors.append(f"Missing alt or dimensions: {a.get('src')}")
        if tag in ("img", "source") and a.get("srcset"):
            for item in a["srcset"].split(","):
                self.asset(item.strip().split()[0])
                self.tags["candidate"] += 1
        if tag == "script":
            if a.get("src"):
                self.asset(a["src"])
                if urlsplit(a["src"]).path.endswith("/meta-pixel.js"):
                    self.tags["tracker"] += 1
            elif a.get("type") == "application/ld+json":
                self.tags["schema"] += 1
                self.record = "script"

    def handle_data(self, data):
        if self.record:
            self.text[self.record].append(data)

    def handle_endtag(self, tag):
        if tag == self.record:
            if tag == "script":
                try:
                    json.loads("".join(self.text.pop(tag, [])))
                except ValueError as exc:
                    self.errors.append(f"Invalid JSON-LD: {exc}")
            self.record = None


def main():
    pages, totals, assets = {}, Counter(), set()
    for entry in ET.parse(ROOT / "sitemap.xml").findall("sm:url", NS):
        url = entry.findtext("sm:loc", namespaces=NS).strip()
        path = urlsplit(url).path.lstrip("/")
        page = pages[url] = Content(url)
        file = ROOT / path
        if file.is_dir():
            file /= "index.html"
        page.feed(file.read_text(encoding="utf-8"))
        page.close()
        images = entry.findall("img:image/img:loc", {"img": "http://www.google.com/schemas/sitemap-image/1.1"})
        if page.cover not in {image.text for image in images}:
            page.errors.append("Sitemap missing current cover")
        for image in images:
            page.asset(image.text)
        totals.update(page.tags)
        assets.update(page.assets)

    seen = {}
    for url, page in pages.items():
        for tag in ["title", "h1", "main", "og:image"]:
            if page.tags[tag] != 1:
                page.errors.append(f"{tag} count: {page.tags[tag]}")
        policy = urlsplit(url).path in {"/privacidad.html", "/privacy.html"}
        if not policy and not page.tags["privacy"]:
            page.errors.append("Missing localized privacy link")
        # Spanish campaign pages and privacy notices do not run the Colombia pixel.
        expected = 0 if policy or page.tags["spain"] else 1
        if page.tags["tracker"] != expected:
            page.errors.append(f"tracker count: {page.tags['tracker']} (expected {expected})")
        for tag in ["title", "h1", "description"]:
            text = " ".join(" ".join(page.text[tag]).split()).casefold()
            if not text:
                page.errors.append(f"Empty {tag}")
            if tag == "title" and text in seen:
                page.errors.append(f"Duplicate title with {seen[text]}")
            if tag == "title":
                seen[text] = url
        if not page.tags["schema"]:
            page.errors.append("Missing JSON-LD")
        if page.lang not in ("es", "en"):
            page.errors.append("Invalid language")
        for lang, destination in page.alternates.items():
            target = pages.get(destination)
            if not target or (lang != "x" and (
                target.lang != lang or target.alternates.get(page.lang) != url
            )):
                page.errors.append(f"Invalid hreflang {lang}: {destination}")
        for asset in page.assets:
            if not exact_file(asset):
                page.errors.append(f"Missing file or incorrect case: {asset}")
        if page.errors:
            print(url.removeprefix(SITE), "; ".join(page.errors))
    print(f"{len(pages)} pages, {totals['img']} images, {totals['candidate']} srcset candidates, "
          f"{len(assets)} unique files, {totals['schema']} JSON-LD blocks, "
          f"{sum(bool(p.errors) for p in pages.values())} pages with errors.")
    return any(p.errors for p in pages.values())


if __name__ == "__main__":
    raise SystemExit(main())
