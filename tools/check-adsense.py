"""Test every AdSense mode on a throwaway copy, with no Google requests."""
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET
import shutil

from build_public import prepare, NO_ADS
from verify_sitemap import ROOT, NS


def test():
    env = {"VERCEL_ENV": "production", "ADSENSE_CLIENT": "ca-pub-" + "9876" * 4}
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
        private = target / "finanzas.html"
        private.write_text("private", encoding="utf-8")
        sellers = target / "ads.txt"
        assert prepare(target, env) == 0
        assert prepare(target, dict(env, VERCEL_ENV="preview", ADSENSE_MODE="public", ADSENSE_READY="yes")) == 0
        assert not sellers.exists()
        for options in [{"ADSENSE_MODE": "blog"}, {"ADSENSE_MODE": "verify", "ADSENSE_CLIENT":"invalid"}]:
            try:
                prepare(target, {**env, **options})
            except ValueError:
                pass
            else:
                raise AssertionError(options)
        assert not sellers.exists()
        for mode in ["verify", "blog", "public", "public", "off"]:
            count = prepare(target, dict(env, ADSENSE_MODE=mode, ADSENSE_READY="yes"))
            for path, file in files.items():
                html = file.read_text(encoding="utf-8")
                head = html.split("</head>")[0]
                blog = path.startswith("/blog/") or path in {"/blog.html", "/blog-en.html"}
                active = (mode == "public" and path not in NO_ADS) or (mode == "blog" and blog)
                assert html.count("adsbygoogle.js") == head.count("adsbygoogle.js") == int(active), path
                assert head.count("google-adsense-account") == int(mode != "off"), path
            assert private.read_text(encoding="utf-8") == "private"
            assert "google.com, " + env["ADSENSE_CLIENT"][3:] + ", DIRECT, f08c47fec0942fa0" == sellers.read_text().strip()
            if mode == "public":
                assert count == len(files.keys() - NO_ADS)
        sellers.write_text("unrelated seller", encoding="utf-8")
        try:
            prepare(target, dict(env, ADSENSE_MODE="verify"))
        except ValueError:
            assert sellers.read_text() == "unrelated seller"
        else:
            raise AssertionError("Overwrote an unrelated ads.txt")
        print(f"AdSense modes verified on {len(files)} pages; no live tags or requests.")


if __name__ == "__main__":
    test()
