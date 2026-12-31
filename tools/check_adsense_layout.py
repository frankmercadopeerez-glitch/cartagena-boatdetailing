"""Offline layout tests for the temporary output of check-adsense.py --layout."""
from importlib import import_module
import re
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from build_public import HOME, BLOG_INDEX

qa = import_module("check-public-design")

# The Google loader is removed before parsing the document. No ad traffic,
# even for the simulated production mode. Only local assets are fulfilled.
LOADER = re.compile(r'<script [^>]*adsbygoogle\.js[^>]*></script>')


def check(files, active):
    def local(route):
        url = urlsplit(route.request.url)
        if url.hostname != "cbd.test":
            return route.abort()
        if route.request.resource_type == "document" and url.path in active:
            markup, count = LOADER.subn("", files[url.path].read_text(encoding="utf-8"))
            assert count == 1
            return route.fulfill(body=markup, content_type="text/html; charset=utf-8")
        if route.request.resource_type in {"image", "media"}:
            return route.abort()
        return qa.local_route(route)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        desktop = browser.new_page(service_workers="block", reduced_motion="reduce")
        mobile = browser.new_page(service_workers="block", reduced_motion="reduce",
                                  is_mobile=True, has_touch=True, device_scale_factor=2)
        for page in (desktop, mobile):
            page.route("**/*", local)
            page.set_default_timeout(10000)
        samples = HOME | BLOG_INDEX | {"/blog/annual-yacht-maintenance-cost/",
                                       "/blog/wash-yacht-after-saltwater/", "/gelcoat-en.html",
                                       "/blog/boat-detailing-cost/", "/blog/boat-maintenance-cost/",
                                       "/blog/how-to-dewinterize-a-boat/"}
        gaps = []
        errors = []
        checks = 0
        for path in sorted(active):
            page = mobile if path in samples else desktop
            page.goto(qa.LOCAL + path)
            page.evaluate("document.fonts.ready")
            sizes = [(390, 844), (1366, 768)]
            if path in samples:
                sizes += [(320, 568), (375, 812), (384, 800), (430, 932), (768, 1024),
                          (844, 390), (900, 325), (1920, 1080), (640, 400)]
            for width, height in sizes:
                page.set_viewport_size({"width": width, "height": height})
                # Resizing can change media queries on a later frame.
                page.wait_for_function("w => innerWidth === w", arg=width)
                metrics = page.evaluate("""async () => {
                  // A collapsed <details> may retain stale geometry in Chrome.
                  // Exercise both states; never count inaccessible hidden links.
                  document.querySelectorAll("#blog-hub details").forEach(el => el.open = innerWidth >= 768);
                  const ad = document.querySelector(".cbd_display");
                  const wrap = ad.parentElement;
                  ad.scrollIntoView({block:"end",behavior:"instant"});
                  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                  const r = ad.getBoundingClientRect();
                  const wa = [...document.querySelectorAll('a[href*="wa.me"]')].filter(e =>
                    getComputedStyle(e).position === "fixed" && e.offsetWidth);
                  const neighbors = [...document.querySelectorAll(
                    'main a, main button, main input, main summary, main form')].filter(e => {
                      if (e.tagName !== "SUMMARY" && e.closest("details:not([open])")) return false;
                      const b = e.getBoundingClientRect();
                      return b.width && b.height && b.bottom > r.top-44 && b.top < r.bottom+44;
                    });
                  return {
                    forbidden: !!wrap.closest("header,footer,nav,a,details,form,.article-cta,.grid,button"),
                    floating: ["fixed","sticky","absolute"].includes(getComputedStyle(wrap).position),
                    gaps: wa.map(e => e.getBoundingClientRect().left - r.right),
                    neighbors: neighbors.map(e=>[e.outerHTML.slice(0,65),e.getBoundingClientRect().bottom-r.top]),
                    left:r.left, right:r.right, width:r.width, height:r.height,
                    reserved:wrap.offsetHeight, pushes:window.adsbygoogle.length
                  };
                }""")
                info = (path, width, metrics)
                assert not metrics["forbidden"] and not metrics["floating"], info
                assert metrics["pushes"] == 1, info
                checks += 1
                if width < 384 or height < 360:
                    assert metrics["width"] == metrics["reserved"] == 0, info
                    continue
                assert metrics["width"] == (468 if width >= 768 else 234), info
                assert metrics["height"] == 60 and metrics["reserved"] >= 180, info
                assert 0 <= metrics["left"] < metrics["right"] <= width, info
                if metrics["neighbors"] or any(gap < 24 for gap in metrics["gaps"]):
                    errors.append(info)
                    print("Inspect:", info, flush=True)
                gaps.extend(metrics["gaps"])
        browser.close()
        assert gaps
        assert not errors, f"Unexpected controls near {len(errors)} simulated placements"
        print(f"Offline Chrome: {checks} layouts on {len(active)} pages; minimum WhatsApp gap: {min(gaps):.1f}px")
