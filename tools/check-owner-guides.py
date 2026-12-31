"""Offline regression tests for the US owner guides. Run with Playwright's Python."""
import argparse
import json
import mimetypes
import os
import re
import shutil
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
LOCAL = "http://cbd.test"
PUBLIC = "https://www.colombiaboatdetailing.com"
GUIDES = (
    "boat-detailing-cost", "boat-maintenance-cost", "outboard-motor-maintenance",
    "boat-bottom-paint", "boat-ceramic-coating-vs-wax", "how-to-dewinterize-a-boat",
    "how-to-clean-boat-seats", "how-to-winterize-a-boat",
)
VIEWPORTS = ((320, 640), (390, 844), (1366, 768))


def local_file(path):
    file = ROOT / unquote(path).strip("/")
    if file.is_dir():
        file /= "index.html"
    file = file.resolve()
    return file if ROOT in file.parents and file.is_file() else None


def local_route(route):
    url = urlsplit(route.request.url)
    if url.hostname != "cbd.test":
        return route.abort()
    if url.path.startswith("/_vercel/"):
        return route.fulfill(status=204)
    file = local_file(url.path)
    if not file:
        return route.fulfill(status=404, body="")
    mime = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
    return route.fulfill(body=file.read_bytes(), content_type=mime)


def check_links(page):
    links = page.locator("a[href],link[href]").evaluate_all("els => [...new Set(els.map(e => e.href))]")
    for link in links:
        url = urlsplit(link)
        if url.hostname not in {"cbd.test", "www.colombiaboatdetailing.com", "colombiaboatdetailing.com"}:
            continue
        target = local_file(url.path)
        assert target, f"Broken internal link: {link}"
        if url.fragment:
            count = page.evaluate("""([html,id]) => {
                const doc = html ? new DOMParser().parseFromString(html,'text/html') : document;
                return doc.querySelectorAll('#' + CSS.escape(id)).length;
            }""", [None if url.path == urlsplit(page.url).path else target.read_text(encoding="utf-8"),
                   unquote(url.fragment)])
            assert count == 1, f"Found {count} targets for {link}"


def check_metadata(page, path):
    canonical = PUBLIC + path
    assert page.locator('link[rel="canonical"]').get_attribute("href") == canonical, canonical
    docs = [json.loads(s) for s in page.locator('script[type="application/ld+json"]').all_text_contents()]
    assert all(d["@context"] == "https://schema.org" for d in docs), "Invalid JSON-LD context"
    article, = [d for d in docs if d["@type"] == "BlogPosting"]
    crumbs, = [d["itemListElement"] for d in docs if d["@type"] == "BreadcrumbList"]
    assert article["mainEntityOfPage"] == crumbs[-1]["item"] == canonical, "Inconsistent article URLs"
    assert article["headline"] == page.locator("h1").text_content().strip(), "Headline mismatch"
    assert [c["position"] for c in crumbs] == list(range(1, len(crumbs) + 1)), "Breadcrumb order"
    image = article["image"]
    assert image["url"] == page.locator('meta[property="og:image"]').get_attribute("content")
    hero = page.locator("img.article-image")
    assert hero.is_visible() and hero.get_attribute("alt").strip(), "Missing visible photo or alt text"
    assert image["url"] == PUBLIC + hero.get_attribute("src"), "Hero/JSON-LD image mismatch"
    if page.viewport_size["width"] == 1366:
        assert hero.evaluate("img => [img.naturalWidth,img.naturalHeight]") == [image["width"], image["height"]], image


def check_layout(page):
    issues = page.evaluate("""async () => {
        await document.fonts.ready;
        const issues = [];
        await Promise.all(Array.from(document.images, async img => {
            img.loading = 'eager';
            try { await img.decode(); } catch { issues.push('Photo failed: ' + img.src); }
        }));
        const root = document.documentElement;
        if (root.scrollWidth > root.clientWidth + 1) issues.push('Page width: ' + root.scrollWidth);
        for (const el of document.querySelectorAll('h1,h2,h3,p,li,.guide-calc,.guide-scroll,output,.article-image')) {
            const r = el.getBoundingClientRect();
            if (!r.height || el.closest('table')) continue;
            if (r.left < -1 || r.right > root.clientWidth + 1 ||
                (!el.matches('.guide-scroll') && el.scrollWidth > el.clientWidth + 1))
                issues.push('Overflow: ' + el.tagName + ' ' + el.textContent.trim().slice(0, 54));
        }
        return issues;
    }""")
    assert not issues, issues


def check_calculator(page, kind):
    calc = page.locator(f'[data-calc="{kind}"]')
    assert calc.is_visible(), f"Missing {kind} calculator"
    output = calc.locator("output")
    defaults = calc.locator("input").evaluate_all("els => els.map(e => e.defaultValue)")

    def amounts(*expected):
        text = output.inner_text()
        assert output.is_visible() and all(value in text for value in expected), (text, expected)

    def set_values(**values):
        for name, value in values.items():
            calc.locator(f'input[name="{name}"]').fill(str(value))

    initial = ("$540.00",) if kind == "detail" else ("$13,846.80", "$1,153.90")
    amounts(*initial)
    if kind == "detail":
        set_values(length=20, rate=15, minimum=350, fees=50)
        amounts("$400.00")
        set_values(length=35.5)
        amounts("$582.50")
    else:
        set_values(upkeep=2400, storage=250, other=300)
        amounts("$5,700.00", "$475.00")
        set_values(storage=0)
        amounts("$2,700.00", "$225.00")
    for invalid in ("-1", ""):
        calc.locator("input").first.fill(invalid)
        text = output.inner_text().strip()
        assert text and not re.search(r"\$\s*[\d,]|NaN|Infinity", text), f"Invalid input result: {text!r}"
    calc.locator("button").click()
    assert calc.locator("input").evaluate_all("els => els.map(e => e.value)") == defaults, "Incomplete reset"
    amounts(*initial)


def check_guide(page, slug):
    path = f"/blog/{slug}/"
    response = page.goto(LOCAL + path, wait_until="load")
    assert response and response.ok, path
    page.locator(".guide-index summary").click()
    check_links(page)
    check_layout(page)
    check_metadata(page, path)
    if slug in ("boat-detailing-cost", "boat-maintenance-cost"):
        check_calculator(page, "detail" if slug == "boat-detailing-cost" else "budget")
    if slug == "how-to-dewinterize-a-boat":
        boxes = page.locator('.launch-check label input[type="checkbox"]')
        assert boxes.count() == 12, boxes.count()
        for box in boxes.all():
            assert box.is_visible() and not box.is_checked(), "Checklist not ready"
            box.check()
        assert page.locator(".launch-check input:checked").count() == 12


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", help="Custom path to Chrome or Chromium")
    args = parser.parse_args()
    chrome = Path(os.getenv("PROGRAMFILES", "")) / "Google/Chrome/Application/chrome.exe"
    binary = args.browser or (str(chrome) if chrome.is_file() else shutil.which("chromium"))
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=binary)
        context = browser.new_context(service_workers="block", reduced_motion="reduce")
        context.route("**/*", local_route)
        page = context.new_page()
        page.set_default_timeout(5000)
        failures = []
        page.on("pageerror", lambda error: failures.append(str(error)))
        page.on("response", lambda r: failures.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        for width, height in VIEWPORTS:
            page.set_viewport_size({"width": width, "height": height})
            for slug in GUIDES:
                try:
                    check_guide(page, slug)
                    assert not failures, failures
                except Exception as error:
                    raise RuntimeError(f"{slug} @ {width}px: {error}") from error
            print(f"{width}px: {len(GUIDES)} guides, both calculators and 12 launch tasks passed", flush=True)
        browser.close()


if __name__ == "__main__":
    main()
