"""Test every AdSense mode on a throwaway copy, with no Google requests."""
import argparse
from pathlib import Path
import re
import shutil
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

from build_public import prepare, placement, BLOG_INDEX, HOME, NO_ADS, SERVICES, START
from verify_sitemap import ROOT, NS


def test(layout=False):
    env = {"VERCEL_ENV": "production", "ADSENSE_CLIENT": "ca-pub-" + "9876" * 4,
           "ADSENSE_SLOT": "8907136095", "ADSENSE_READY": "yes", "ADSENSE_AUTO_ADS": "off"}
    assert placement("/blog/tiny/", "<main><article><h2>Only title</h2></article></main>", "blog") is None
    sample = '<main><article class="article-wrap"><p>' + "text " * 220 + "</p><h2>Middle</h2><p>" + "end " * 220 + "</p></article></main>"
    assert placement("/blog/long/", sample, "blog") == sample.index("<h2>")
    for unsafe in ("<form>", '<div class="article-cta">', "<nav>", "<header>", "<aside>"):
        close = "</" + unsafe[1:].rstrip(">").split()[0] + ">"
        blocked = sample.replace("<article", unsafe + "<article").replace("</main>", close + "</main>")
        assert placement("/blog/test/", blocked, "public") is None
    assert placement("/blog/test/", sample.replace("</p>", '<a href="/">Next</a></p>'), "blog") is None
    with TemporaryDirectory() as directory:
        target = Path(directory)
        shutil.copy(ROOT / "sitemap.xml", target)
        files = {}
        for loc in ET.parse(target / "sitemap.xml").findall("sm:url/sm:loc", NS):
            path = urlsplit(loc.text.strip()).path
            name = path.lstrip("/") + ("index.html" if path.endswith("/") else "")
            files[path] = target / name
            files[path].parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / name, files[path])
        originals = {p: file.read_text(encoding="utf-8") for p, file in files.items()}
        private = target / "finanzas.html"
        private.write_text("private", encoding="utf-8")
        sellers = target / "ads.txt"
        assert prepare(target, env) == 0
        assert prepare(target, dict(env, VERCEL_ENV="preview", ADSENSE_MODE="public")) == 0
        assert not sellers.exists()
        for options in [{"ADSENSE_READY": ""}, {"ADSENSE_AUTO_ADS": ""}, {"ADSENSE_AUTO_ADS": "on"},
                        {"ADSENSE_MODE": "verify", "ADSENSE_CLIENT": "invalid"},
                        *({"ADSENSE_SLOT": value} for value in ("", "0" * 10, "1234567890", "1x", "９" * 10))]:
            try:
                prepare(target, {**env, "ADSENSE_MODE": "blog", **options})
            except ValueError:
                pass
            else:
                raise AssertionError(options)
        assert not sellers.exists()
        for mode in ["verify", "blog", "public", "public", "verify", "off"]:
            count = prepare(target, dict(env, ADSENSE_MODE=mode))
            active = set()
            for path, file in files.items():
                html = file.read_text(encoding="utf-8")
                head = html.split("</head>")[0]
                enabled = int("data-ad-slot" in html)
                assert html.count("adsbygoogle.js") == head.count("adsbygoogle.js") == enabled, path
                assert html.count('data-ad-slot="' + env["ADSENSE_SLOT"] + '"') == enabled, path
                assert html.count('data-ad-client="' + env["ADSENSE_CLIENT"] + '"') == enabled, path
                assert html.count("adsbygoogle || []).push({})") == enabled, path
                assert head.count("google-adsense-account") == int(mode != "off"), path
                if enabled:
                    assert path not in NO_ADS and mode in ("blog", "public")
                    start, end = ("<main", "</main>") if "<main" in html else ("<body", "<footer")
                    assert html.index(start) < html.index("data-ad-slot") < html.index(end), path
                    if path.startswith("/blog/"):
                        assert re.search(r"<!-- /cbd:adsense -->\s*<h2\b", html), path
                    elif path not in BLOG_INDEX:
                        assert path in HOME | SERVICES and mode == "public", path
                        assert html.index("data-ad-slot") < html.index('id="faq"'), path
                    active.add(path)
                if mode == "off":
                    assert html == originals[path] and START not in html, path
            assert len(active) == count
            assert private.read_text(encoding="utf-8") == "private"
            assert ("google.com, " + env["ADSENSE_CLIENT"][3:] + ", DIRECT, f08c47fec0942fa0"
                    == sellers.read_text().strip())
            if mode == "blog":
                assert BLOG_INDEX | {"/blog/annual-yacht-maintenance-cost/", "/blog/wash-yacht-after-saltwater/"} <= active
                blog = active
            if mode == "public":
                assert active == blog | HOME | SERVICES, (blog | HOME | SERVICES) ^ active
                if layout:
                    from check_adsense_layout import check
                    check(files, active)
                    layout = False
        sellers.write_text("unrelated seller", encoding="utf-8")
        try:
            prepare(target, dict(env, ADSENSE_MODE="verify"))
        except ValueError:
            assert sellers.read_text() == "unrelated seller"
        else:
            raise AssertionError("Overwrote an unrelated ads.txt")
        print(f"AdSense modes verified on {len(files)} pages; no live tags or requests.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--layout", action="store_true", help="Run offline browser checks (Playwright)")
    test(parser.parse_args().layout)
