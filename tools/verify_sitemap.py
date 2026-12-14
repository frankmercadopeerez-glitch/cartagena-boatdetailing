"""Check the sitemap against the public HTML sources, independent of the sitemap."""

import json
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit


ROOT = Path(__file__).resolve().parents[1]
SITE = "https://www.colombiaboatdetailing.com"
HOST = urlsplit(SITE).netloc
NS = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
PRIVATE_PAGES = {"business-card.html", "calendario-seo-2026.html", "finanzas.html", "operaciones.html", "botes.html"}


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonicals = []
        self.links = set()
        self.noindex = False
        self.in_head = False
        self.template_depth = 0

    def handle_endtag(self, tag):
        if tag == "template" and self.template_depth:
            self.template_depth -= 1
        elif tag == "head":
            self.in_head = False

    def handle_starttag(self, tag, attrs):
        if tag == "template":
            self.template_depth += 1
        if self.template_depth:
            return
        if tag == "head":
            self.in_head = True
        attrs = dict(attrs)
        rel = (attrs.get("rel") or "").lower().split()
        href = attrs.get("href")
        if tag == "a" and href and "nofollow" not in rel:
            self.links.add(href)
        elif self.in_head and tag == "link" and "canonical" in rel:
            self.canonicals.append(href)
        elif tag == "meta" and (attrs.get("name") or "").lower() in {"robots", "googlebot"}:
            directives = re.split(r"[\s,]+", (attrs.get("content") or "").lower())
            if "noindex" in directives or "none" in directives:
                self.noindex = True


def vercel_pattern(source):
    """Match the literals, groups, wildcards and path parameters used by this site."""
    tokens = re.findall(r"\(\.\*\)|\([\w.|/-]+\)|\\\.|/:\w+[*+?]?|/|[\w.-]+", source)
    if "".join(tokens) != source:
        raise ValueError(f"Review unsupported Vercel X-Robots-Tag source: {source}")
    pattern = []
    for token in tokens:
        if token.startswith("("):
            pattern.append(token)
        elif token.startswith("/:"):
            quantifier = token[-1] if token[-1] in "*+?" else ""
            pattern.append("(?:/[^/]+)" + quantifier)
        else:
            pattern.append(re.escape(token.replace(r"\.", ".")))
    return re.compile("".join(pattern).rstrip("/") + "/?", re.IGNORECASE)


def check_headers(config, pages, errors):
    for rule in config.get("headers", []):
        for header in rule["headers"]:
            if header["key"].lower() != "x-robots-tag":
                continue
            value = header["value"].lower()
            if not re.search(r"\b(?:noindex|none)\b", value):
                continue
            try:
                pattern = vercel_pattern(rule["source"])
            except ValueError as exc:
                errors.append(str(exc))
                continue
            matches = [url for url in pages if pattern.fullmatch(urlsplit(url).path)]
            if matches and (rule.get("has") or rule.get("missing") or ":" in value):
                errors.append(f"Review conditional or crawler-specific X-Robots-Tag: {rule['source']} ({value})")
            else:
                for url in matches:
                    errors.append(f"Vercel noindex header matches public page: {url} ({rule['source']})")


def googlebot_rules(text):
    """Keep rules from the most specific Googlebot groups; merge equally specific groups."""
    groups = []
    agents, rules, sitemaps = [], [], []
    for line in text.splitlines():
        key, _, value = line.partition("#")[0].partition(":")
        key, value = key.strip().lower(), value.strip()
        if key == "user-agent":
            if rules:
                groups.append((agents, rules))
                agents, rules = [], []
            agents.append(value.lower())
        elif key in {"allow", "disallow"} and agents:
            rules.append((value, key == "allow"))
        elif key == "sitemap":
            sitemaps.append(value)
    groups.append((agents, rules))
    selected = []
    for agents, rules in groups:
        lengths = [len(agent) for agent in agents if agent and "googlebot".startswith(agent)]
        priority = max(lengths, default=0 if "*" in agents else -1)
        if priority >= 0:
            selected.append((priority, rules))

    highest = max((priority for priority, _ in selected), default=-1)
    patterns = []
    for priority, rules in selected:
        if priority == highest:
            for path, allowed in rules:
                if path:
                    pattern = re.escape(path.removesuffix("$")).replace(r"\*", ".*")
                    if path.endswith("$"):
                        pattern += "$"
                    patterns.append((re.compile(pattern), len(path.encode()), allowed))
    return patterns, sitemaps


def verify(root):
    sitemap = ET.parse(root / "sitemap.xml")
    counts = Counter((e.text or "").strip() for e in sitemap.findall("sm:url/sm:loc", NS))
    errors = [f"Duplicate sitemap URL: {url}" for url, n in counts.items() if n > 1]
    robot_rules, sitemaps = googlebot_rules((root / "robots.txt").read_text(encoding="utf-8"))
    if SITE + "/sitemap.xml" not in sitemaps:
        errors.append("Public sitemap is missing from robots.txt")
    config = json.loads((root / "vercel.json").read_text(encoding="utf-8"))
    redirected = {
        rule["source"]: rule["destination"]
        for rule in config.get("redirects", [])
        if rule.get("permanent") and not rule.get("has") and not rule.get("missing")
    }

    pages = {}
    retired = set()
    files = [*root.glob("*.html"), *(root / "blog").glob("*/index.html")]
    for file in sorted(files):
        relative = file.relative_to(root).as_posix()
        path = "/" + (relative.removesuffix("index.html") if file.name == "index.html" else relative)
        if relative in PRIVATE_PAGES:
            continue
        if path in redirected:
            retired.add(path)
            continue
        url = SITE + path
        page = Page()
        page.feed(file.read_text(encoding="utf-8"))
        page.close()
        pages[url] = page
        if page.canonicals != [url]:
            errors.append(f"Expected one canonical {url}, found {page.canonicals}")
        if page.noindex:
            errors.append(f"Public page marked noindex: {url}")
        # Longest matching path wins. Google prefers Allow on equal lengths.
        matches = ((length, allowed) for pattern, length, allowed in robot_rules if pattern.match(path))
        if not max(matches, default=(0, True))[1]:
            errors.append(f"Googlebot blocked by robots.txt: {url}")

    for url in sorted(pages.keys() - counts.keys()):
        errors.append(f"Public HTML missing from sitemap: {url}")
    for url in sorted(counts.keys() - pages.keys()):
        errors.append(f"Sitemap URL has no matching public page: {url}")
    if SITE + "/" not in pages:
        errors.append("Missing public homepage")
    check_headers(config, pages, errors)
    for path in sorted(retired):
        destination = urljoin(SITE, redirected[path])
        if destination not in pages:
            errors.append(f"Retired page does not redirect to a public page: {path} -> {destination}")

    # Follow static links from the homepage. A link to itself or an isolated cluster
    # does not give Google a route from the rest of the website.
    visited = set()
    pending = [SITE + "/"]
    while pending:
        url = pending.pop()
        if url in visited or url not in pages:
            continue
        visited.add(url)
        for href in pages[url].links:
            dest = urlsplit(urljoin(url, href))
            target = dest._replace(query="", fragment="").geturl()
            if target in pages:
                if target not in visited:
                    pending.append(target)
                continue
            if dest.netloc != HOST or not re.fullmatch(r"/[^/]+\.html|/blog/[^/]+/", dest.path):
                continue
            if dest.path in redirected:
                errors.append(f"Link points to redirect: {url} -> {target}; use {redirected[dest.path]}")
            elif dest.path[1:] not in PRIVATE_PAGES:
                errors.append(f"Missing linked page: {url} -> {target}")
    for url in sorted(pages.keys() - visited):
        errors.append(f"No crawlable HTML link path from homepage: {url}")

    print(f"Sitemap URLs: {sum(counts.values())}; public HTML pages: {len(pages)}; reachable: {len(visited)}")
    for error in sorted(set(errors)):
        print(error)
    return bool(errors)


if __name__ == "__main__":
    sys.exit(verify(ROOT))
