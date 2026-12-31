"""Verify the public quote journey locally. Requires Playwright and Chromium or Chrome.

Run from any directory with: python tools/check-quote-journey.py
Every request to Formspree and every other external service is intercepted.
"""
import json
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from pathlib import Path
from threading import Thread
from urllib.parse import unquote_plus, urlsplit

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def copyfile(self, source, output):
        try:
            super().copyfile(source, output)
        except ConnectionError:
            pass  # Navigating away cancels outstanding image downloads.


def events(page, name):
    return page.evaluate(
        "name => dataLayer.filter(x => x[0] === 'event' && x[1] === name).map(x => x[2])",
        name,
    )


def check_field_layout(page):
    fields = page.locator('form input:not([type="hidden"], [type="checkbox"]), form select, form textarea')
    assert fields.count(), page.url
    defects = fields.evaluate_all("""fields => fields.filter(field => {
        const style = getComputedStyle(field);
        const box = field.getBoundingClientRect();
        return style.borderWidth !== "1px" || style.borderStyle !== "solid" ||
            style.borderRadius !== "9px" || parseFloat(style.paddingInlineStart) < 6 ||
            box.height < 44 || box.left < 0 || box.right > innerWidth;
    }).map(field => field.id)""")
    assert not defects, (page.url, defects)


def check_numeric_fields(page):
    phone = page.locator('input[name="telefono"]')
    length = page.locator('input[name="eslora_pies"]')
    phone.fill("")
    phone.press_sequentially("wkhw+57300abc")
    assert phone.input_value() == "+57300"
    phone.evaluate("e => e.setSelectionRange(2, 4)")
    phone.press("x")
    assert phone.input_value() == "+57300"
    phone.evaluate("""e => {
      const pasted = "+57 (300)ABC 000-0111";
      e.setRangeText(pasted, 0, e.value.length, "end");
      e.dispatchEvent(new InputEvent("input", {bubbles:true, inputType:"insertFromPaste", data:pasted}));
    }""")
    assert phone.input_value() == "+57 (300) 000-0111" and phone.evaluate("e => e.checkValidity()")
    length.fill("")
    length.press_sequentially("4a2,5ft")
    assert length.input_value() == "42,5" and length.evaluate("e => e.checkValidity()")
    length.evaluate("""e => {
      e.value = "42.5 pies";
      e.dispatchEvent(new Event("change", {bubbles:true}));
    }""")
    assert length.input_value() == "42.5" and length.evaluate("e => e.checkValidity()")
    length.fill("")
    assert length.evaluate("e => e.checkValidity()")


def verify(browser, base, width, height):
    context = browser.new_context(
        viewport={"width": width, "height": height},
        is_mobile=width < 500, has_touch=width < 500, locale="es-CO", service_workers="block",
    )
    submissions = []
    pending = []
    next_status = 422

    def intercept(route):
        request = route.request
        url = urlsplit(request.url)
        if url.hostname == "formspree.io":
            if request.method == "POST":
                submissions.append(request.post_data or "")
                if next_status is None:
                    pending.append(route)
                    page.evaluate("window.testQuotePending = true")
                    return
            route.fulfill(
                status=next_status if request.method == "POST" else 200,
                headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"},
                content_type="application/json", body='{"ok":true}' if next_status == 200 else "{}",
            )
        elif request.resource_type in {"image", "media", "font"}:
            route.abort()
        elif url.netloc == urlsplit(base).netloc and not url.path.startswith("/_vercel/"):
            route.continue_()
        else:
            route.abort()

    context.route("**/*", intercept)
    page = context.new_page()
    dialogs = []
    def dismiss_dialog(dialog):
        dialogs.append(dialog.message)
        dialog.dismiss()
    page.on("dialog", dismiss_dialog)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    def visit(path, referer=None):
        page.goto(base + path, referer=referer, wait_until="domcontentloaded")
        assert page.evaluate("!!window.CBDConsultas"), (page.url, page.title(), errors)

    visit("/casos-reales.html", "https://www.google.com/")
    assert page.evaluate("JSON.parse(sessionStorage.getItem('cbd.visit.v1')).origen") == "Buscador"
    for tag in ["gclid", "gbraid", "wbraid", "msclkid"]:
        visit("/cubierta-sintetica.html?" + tag + "=private-click-id", page.url)
        entry = page.evaluate("JSON.parse(sessionStorage.getItem('cbd.visit.v1'))")
        assert entry["entrada"] == "/cubierta-sintetica.html"
        assert entry["origen"] == ("Microsoft Ads" if tag == "msclkid" else "Google Ads")
        assert "private-click-id" not in page.evaluate("JSON.stringify(dataLayer)")
    visit("/casos-reales.html?utm_source=instagram&utm_medium=social&utm_campaign=haya")
    cta = page.locator('#haya-foam-deck a[href*="service=cubierta-sintetica"]').first
    cta.evaluate("el => el.addEventListener('click', e => e.preventDefault(), {once: true})")
    cta.click()
    clicks = events(page, "quote_click")
    assert len(clicks) == 1 and clicks[0]["cta_location"] == "case"
    assert clicks[0]["service_id"] == "cubierta-sintetica" and clicks[0]["case_id"] == "haya-foam-deck"
    assert clicks[0]["site_language"] == "es" and clicks[0]["contact_channel"] == "formspree"
    assert not page.evaluate("fbq.queue.some(x => ['Contact', 'Lead'].includes(x[1]))")
    cta.click()
    page.wait_for_url("**/cotizar.html?**")
    page.wait_for_function("!!window.CBDConsultas")
    check_field_layout(page)
    check_numeric_fields(page)
    assert page.locator('input[data-service-id="cubierta-sintetica"]').is_checked()
    assert page.locator("input[data-service-id]").count() == 20
    assert page.locator("body").evaluate("e => e.scrollWidth <= innerWidth")

    assert "Pisos sintéticos EVA" in page.locator("#quote-selection").inner_text()
    page.locator("#quote-services summary").click()

    # The client can override the preselection, including for a WhatsApp follow-up.
    page.locator('input[data-service-id="cubierta-sintetica"]').uncheck()
    page.locator('input[data-service-id="ppf"]').check()
    page.locator("#nombre").fill("Test Only")
    page.locator("#telefono-num").fill("+57 (300) 000-0111")
    page.locator("#cotizar-submit-btn").click()
    page.wait_for_function("!document.querySelector('#cotizar-submit-btn').disabled")
    assert len(submissions) == 1 and not events(page, "generate_lead")
    assert len(events(page, "quote_start")) == len(events(page, "quote_attempt")) == len(events(page, "quote_error")) == 1
    assert len(events(page, "quote_view")) == 1
    assert page.evaluate("fbq.queue.filter(x => x[1] === 'Lead').length") == 0
    assert page.locator("[data-send-error]").is_visible()
    assert page.locator("#nombre").input_value() == "Test Only"
    assert "+573000000111" in submissions[0] and "+57573000000111" not in submissions[0]

    next_status = None
    page.locator("#cotizar-submit-btn").click()
    page.wait_for_function("window.testQuotePending && document.querySelector('#cotizar-form').getAttribute('aria-busy') === 'true'")
    assert page.locator('input[data-service-id="ppf"]').is_disabled()
    assert page.locator("#telefono-num").is_disabled()
    assert len(pending) == 1
    pending.pop().fulfill(status=200, headers={"access-control-allow-origin": "*"},
                          content_type="application/json", body='{"ok":true}')
    next_status = 200
    page.locator("#success-msg").wait_for(state="visible")
    ref = page.locator("#cotizar-form").get_attribute("data-consulta-confirmed")
    assert ref and len(submissions) == 2
    for expected in [ref, "ppf", "haya-foam-deck", "/casos-reales.html", "instagram", "Campaña etiquetada"]:
        assert expected in submissions[-1], expected
    lead = events(page, "generate_lead")
    assert len(lead) == 1 and lead[0]["service_id"] == "ppf"
    assert len(events(page, "quote_attempt")) == 2 and len(events(page, "quote_start")) == 1
    assert len(events(page, "quote_error")) == 1 and lead[0]["cta_location"] == "form"
    assert page.evaluate("fbq.queue.filter(x => x[1] === 'Lead').length") == 1
    assert all(value not in json.dumps(lead) for value in ["Test Only", "3000000111", ref, "instagram"])
    page.evaluate("document.addEventListener('click', e => e.preventDefault())")
    link = page.locator('#success-msg a[href*="wa.me"]')
    link.click()
    message = unquote_plus(link.get_attribute("href"))
    assert ref in message and "Servicio: ppf" in message and "instagram" in message
    assert len(events(page, "quote_follow_up")) == len(events(page, "generate_lead")) == 1
    assert events(page, "quote_follow_up")[0]["method"] == "whatsapp"
    assert not events(page, "contact") and not page.evaluate("fbq.queue.some(x => x[1] === 'Contact')")

    visit("/synthetic-decking-en.html")
    page.locator('a[href*="service=cubierta-sintetica"][href*="lang=en"]').first.click()
    page.wait_for_url("**/cotizar.html?**", wait_until="domcontentloaded")
    assert page.evaluate("document.documentElement.lang === 'en' && !!window.CBDConsultas"), (page.url, errors)
    assert "Synthetic EVA decking" in page.locator("#quote-selection").inner_text()
    assert page.locator("input[data-service-id]:checked").input_value() == "Synthetic EVA decking"
    assert "Request a" in page.locator("#cotizar-submit-btn").inner_text()
    assert page.locator("#eslora").get_attribute("placeholder") == "e.g. 42"
    page.locator("#quote-services summary").click()
    page.locator('input[data-service-id="ppf"]').check()
    page.evaluate("document.addEventListener('click', e => e.preventDefault())")
    page.locator("a.whatsapp-float").first.evaluate("el => el.click()")
    multi = events(page, "contact")
    assert len(multi) == 1 and multi[0]["service_count"] == 2 and multi[0]["service_id"] == "multiple"
    assert multi[0]["site_language"] == "en"

    for path in ["/contacto.html", "/contact-en.html"]:
        visit(path, "https://www.google.com/")
        check_field_layout(page)
        page.evaluate("window.messages=[]; window.open=url=>window.messages.push(url); void 0")
        page.locator("#nombre").fill("  ")
        page.locator("#embarcacion").fill("  ")
        page.locator("#servicio").select_option(index=1)
        page.locator("form button[type=submit]").click()
        assert page.locator("#nombre:invalid").count() == 1
        assert not page.evaluate("window.messages")
        page.locator("#nombre").fill("Test Only")
        page.locator("form button[type=submit]").click()
        assert page.locator("#embarcacion:invalid").count() == 1
        assert not page.evaluate("window.messages")
        page.locator("#embarcacion").fill("Boat")
        page.locator("form button[type=submit]").click()
        outbound = page.evaluate("window.messages")
        assert len(outbound) == 1
        message = unquote_plus(outbound[0])
        if "-en." in path:
            assert "Source: Search" in message and "Service: EVA decking" in message
            assert "Origen:" not in message and "Servicio:" not in message
        else:
            assert "Origen: Buscador" in message
        contacts = events(page, "contact")
        assert len(contacts) == 1 and not events(page, "generate_lead")
        assert len(events(page, "quote_start")) == 1 and not events(page, "quote_attempt")
        assert contacts[0]["service_id"] == "cubierta-sintetica" and contacts[0]["method"] == "whatsapp"
        assert contacts[0]["cta_location"] == "form"
        assert contacts[0]["site_language"] == ("en" if "-en." in path else "es")
        assert "Test Only" not in json.dumps(contacts)

    for slug, service in [("deep-cleaning", "lavado-profundo-cartagena"), ("fiberglass-repair", "fibra"),
                          ("teak-decking", "cubierta-teka"), ("decals-graphics", "calcomanias"),
                          ("window-tinting", "polarizado")]:
        visit(f"/{slug}-en.html?utm_campaign=119999999999&service=untrusted")
        settings = page.evaluate("dataLayer.find(x => x[0] === 'config')[2]")
        assert settings["site_language"] == "en" and settings["service_id"] == service
        assert settings["page_category"] == "service"
        if slug == "deep-cleaning":
            page.add_script_tag(url=base + "/js/meta-pixel.js")
            assert page.evaluate("fbq.queue.filter(x => x[1] === 'PageView').length") == 1
        page.evaluate("document.addEventListener('click', e => e.preventDefault())")
        target = "#cotizar a.journey-chat" if slug == "deep-cleaning" else "a.whatsapp-float"
        page.locator(target).first.evaluate("el => el.click()")
        wa = events(page, "contact")
        assert len(wa) == 1 and wa[0]["service_id"] == service and wa[0]["site_language"] == "en", (slug, wa)
        assert wa[0]["cta_location"] == ("contact" if slug == "deep-cleaning" else "floating")
        assert not events(page, "whatsapp_click") and wa[0]["method"] == "whatsapp"
        assert page.evaluate("fbq.queue.filter(x => x[1] === 'Contact').length") == 1
        assert all(value not in page.evaluate("JSON.stringify([dataLayer, fbq.queue])")
                   for value in ["119999999999", "untrusted", "Ref. web", "CBD-"])

    page.evaluate("sessionStorage.clear()")
    for english in [False, True]:
        visit("/index-en.html" if english else "/")
        check_field_layout(page)
        check_numeric_fields(page)
        page.locator("#form-nombre").fill("Test Only")
        page.locator("#form-telefono").fill("3000000111")
        page.locator("#form-servicio").select_option(index=1)
        page.locator("#contact-submit-btn").click()
        page.locator("#contact-success").wait_for(state="visible")
        assert "Directo o sin referente" in submissions[-1] and len(events(page, "generate_lead")) == 1
        assert events(page, "generate_lead")[0]["site_language"] == ("en" if english else "es")
        assert page.evaluate("fbq.queue.find(x => x[1] === 'ViewContent')[2].content_category") == "general"
        page.evaluate("document.addEventListener('click', e => e.preventDefault())")
        for protocol in ["tel:", "mailto:"]:
            page.locator(f'a[href^="{protocol}"]').first.evaluate("el => el.click()")
        assert [e["contact_channel"] for e in events(page, "contact")] == ["phone", "email"]
        assert not events(page, "contact_click")
        page.locator("a.whatsapp-float").first.evaluate("el => el.click()")
        assert len(events(page, "quote_follow_up")) == 1 and len(events(page, "contact")) == 2
    assert not errors, errors
    assert not dialogs, dialogs
    context.close()
    print(f"{width}x{height}: service selection, ES/EN, attribution and contact events OK")


def main():
    handler = partial(QuietHandler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        chrome = os.environ.get("CHROME_PATH")
        installed = Path(os.environ.get("PROGRAMFILES", "/")) / "Google/Chrome/Application/chrome.exe"
        executable = chrome or (str(installed) if installed.is_file() else None)
        browser = pw.chromium.launch(executable_path=executable)
        try:
            for width, height in [(390, 844), (1366, 768)]:
                verify(browser, f"http://127.0.0.1:{server.server_port}", width, height)
        finally:
            browser.close()
            server.shutdown()


if __name__ == "__main__":
    main()
