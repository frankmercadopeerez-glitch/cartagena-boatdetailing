"""Real frames, not just animation declarations. Requires Playwright + Pillow."""
from importlib import import_module
from io import BytesIO
import os
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

qa = import_module("check-public-design")


def check(browser, label):
    page = browser.new_page(viewport={"width":390, "height":844}, has_touch=True,
                            is_mobile=True, locale="en-US", reduced_motion="no-preference")
    page.route("**/*", qa.local_route)
    page.set_default_timeout(10000)
    for path, target in [("/", ".hero-wave-container"), ("/index-en.html", ".hero-wave-container"),
                         ("/services-en.html", ".ocean-divider"), ("/case-studies.html", ".ocean-divider"),
                         ("/blog/clean-boat-fenders/", "footer"), ("/deep-cleaning-en.html", "footer")]:
        print(label, path, "checking frames", flush=True)
        page.goto(qa.LOCAL + path)
        page.evaluate("document.fonts.ready")
        wave = page.locator(target).first
        wave.evaluate("el => el.scrollIntoView({block:'center', behavior:'instant'})")
        page.wait_for_timeout(180)
        def capture():
            assert page.evaluate("document.documentElement.scrollWidth <= 390"), path
            y = round(wave.bounding_box()["y"]) - (28 if target == "footer" else 0)
            shot = Image.open(BytesIO(page.screenshot())).convert("RGB")
            return shot.crop((16, y, 298, y+28))
        first = capture()
        page.wait_for_timeout(630)
        second = capture()
        assert ImageChops.difference(first, second).getbbox(), ("no motion", label, path)
        page.emulate_media(reduced_motion="reduce")
        page.wait_for_timeout(100)
        still = capture()
        page.wait_for_timeout(320)
        assert not ImageChops.difference(still, capture()).getbbox(), ("reduced motion", label, path)
        page.emulate_media(reduced_motion="no-preference")
        print(label, path, "moving and reduced-motion frames OK", flush=True)
    browser.close()


with sync_playwright() as pw:
    check(pw.chromium.launch(channel="chrome"), "Chrome")
    if os.environ.get("WEBKIT_PATH") or os.path.isfile(pw.webkit.executable_path):
        check(pw.webkit.launch(executable_path=os.environ.get("WEBKIT_PATH")), "WebKit")
