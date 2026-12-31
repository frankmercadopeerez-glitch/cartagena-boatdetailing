"""Verify localized quotes in Chromium, with all network requests intercepted."""
import mimetypes
import os
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LOCAL = "http://cbd.test"


def verify(browser, width):
    submissions = []

    def intercept(route):
        url = urlsplit(route.request.url)
        if url.hostname == "formspree.io":
            if route.request.method == "POST":
                submissions.append(route.request.post_data)
            return route.fulfill(status=200, body="{}", content_type="application/json",
                                 headers={"Access-Control-Allow-Origin": "*"})
        if url.hostname != "cbd.test":
            return route.abort()
        path = (ROOT / unquote(url.path).strip("/")).resolve()
        if ROOT not in path.parents or not path.is_file():
            return route.fulfill(status=404, body="")
        route.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path.name)[0])

    page = browser.new_page(viewport={"width": width, "height": 844}, locale="en-US",
                            is_mobile=width < 600, has_touch=width < 600, service_workers="block")
    page.route("**/*", intercept)

    def visit(english):
        page.goto(LOCAL + "/cotizar.html?service=mecanica-naval" + ("&lang=en" if english else ""))
        page.evaluate("document.fonts.ready")
        assert page.locator("#country-code").input_value() == ("+1" if english else "+57")
        assert page.locator("#telefono-num").get_attribute("placeholder").startswith("305" if english else "300")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        policy = page.locator("footer a.cbd-privacy")
        assert policy.is_visible()
        assert urlsplit(policy.get_attribute("href")).path == ("/privacy.html" if english else "/privacidad.html")
        page.locator("#nombre").fill("TEST ONLY")

    visit(True)
    assert page.locator("html").get_attribute("lang") == "en"
    assert "Get a quote" in page.locator("h1").text_content()
    assert "Cartagena, Colombia" in page.locator(".quote-intro").text_content()
    assert "Marine mechanics" in page.locator("#quote-selection").inner_text()
    assert "Free quote, no obligation" in page.locator(".quote-form-panel").text_content()
    assert all(href.endswith("-en.html") for href in
               page.locator("a.cbd-card").evaluate_all("links=>links.map(a=>a.href)"))
    assert page.locator("#cotizar-form").get_attribute("aria-label") == "Service quote form"
    page.locator("#telefono-num").fill("305555")
    page.locator("#cotizar-submit-btn").click()
    assert page.locator("#telefono-num:invalid").count() == 1
    assert not submissions
    for english, raw, expected in [
        (True, "(305) 555-0123", "+13055550123"),
        (True, "1 (305) 555-0123", "+13055550123"),
        (True, "+1 305 555 0123", "+13055550123"),
        (True, "+57 300 000 0111", "+573000000111"),
        (True, "0044 20 7946 0123", "+442079460123"),
        (False, "300 000 0111", "+573000000111"),
        (False, "57 300 000 0111", "+573000000111"),
    ]:
        visit(english)
        page.locator("#telefono-num").fill(raw)
        previous = len(submissions)
        page.locator("#cotizar-submit-btn").click()
        page.locator("#success-msg").wait_for(state="visible", timeout=5000)
        assert len(submissions) == previous + 1
        assert f'name="telefono"\r\n\r\n{expected}\r\n' in submissions[-1], raw
        assert page.evaluate("dataLayer.filter(x=>x[1]==='generate_lead').length") == 1
    page.close()
    print(f"{width}px: English form, phone normalization and submission checks passed.")


if __name__ == "__main__":
    with sync_playwright() as pw:
        chrome = Path(os.environ.get("PROGRAMFILES", "/")) / "Google/Chrome/Application/chrome.exe"
        browser = pw.chromium.launch(executable_path=os.getenv("CHROME_PATH") or
                                     (str(chrome) if chrome.is_file() else None))
        for size in (320, 390, 1366):
            verify(browser, size)
        browser.close()
