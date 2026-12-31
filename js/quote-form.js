// Shared by the home pages and the dedicated quote form.
(function () {
  const form = document.querySelector("form[data-quote-request]");
  if (!form) return;

  const phone = form.querySelector('input[type="tel"]');
  const country = form.elements.namedItem("codigo_pais");
  const name = form.elements.namedItem("nombre");
  const button = form.querySelector('button[type="submit"]');
  const success = document.getElementById(form.dataset.quoteRequest);
  const error = form.querySelector("[data-send-error]");

  function cleanPhone(value) {
    return value.replace(/[^0-9+ ().-]/g, "").replace(/(?!^)\+/g, "");
  }

  function cleanLength(value) {
    const numeric = value.replace(/[^0-9.,]/g, "");
    return numeric.replace(/([.,].*)/g, part => part[0] + part.slice(1).replace(/[.,]/g, ""));
  }

  function limitNumericInput(field, clean) {
    // Preserve the caret when a keyboard, paste or autofill inserts mixed text.
    function update() {
      const raw = field.value;
      const value = clean(raw);
      if (raw === value) return;
      const start = clean(raw.slice(0, field.selectionStart)).length;
      const end = clean(raw.slice(0, field.selectionEnd)).length;
      field.value = value;
      field.setSelectionRange(start, end);
    }
    field.addEventListener("beforeinput", event => {
      if (event.isComposing || event.inputType !== "insertText" || !event.data) return;
      const next = field.value.slice(0, field.selectionStart) + event.data + field.value.slice(field.selectionEnd);
      if (event.data.length === 1 && next !== clean(next)) event.preventDefault();
    });
    field.addEventListener("input", event => { if (!event.isComposing) update(); });
    field.addEventListener("compositionend", update);
    field.addEventListener("change", update);
  }

  limitNumericInput(phone, cleanPhone);
  limitNumericInput(form.elements.namedItem("eslora_pies"), cleanLength);

  for (const field of [name, phone]) {
    field.addEventListener("input", () => field.setCustomValidity(""));
  }
  if (country) {
    const showExample = () => {
      phone.placeholder = country.value === "+1" ? "305 555 0123"
        : country.value === "+57" ? "300 000 0000" : "";
    };
    country.addEventListener("change", () => {
      phone.setCustomValidity("");
      showExample();
    });
    // The English quote page sets its initial country in the next deferred script.
    document.addEventListener("DOMContentLoaded", showExample, { once: true });
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (button.disabled) return;

    const english = document.documentElement.lang.startsWith("en");
    if (!name.value.trim()) {
      name.setCustomValidity(english ? "Enter your name." : "Escriba su nombre.");
    }
    const rawPhone = phone.value.trim();
    const international = /^(?:\+|00)/.test(rawPhone);
    const digits = rawPhone.replace(/^00/, "").replace(/\D/g, "");
    const dialCode = country?.value || (english ? "+1" : "+57");
    // Accept pasted +/00 numbers as-is. A US or Colombian number may also
    // include its dialing code without a plus sign (e.g. 1 (305) 555-0123).
    const includesCode = (dialCode === "+1" && /^1\d{10}$/.test(digits)) ||
      (dialCode === "+57" && /^57\d{10}$/.test(digits));
    const number = (international || includesCode ? "+" : dialCode) + digits;
    if (!/^\+?[\d\s().-]+$/.test(rawPhone) || digits.length < 5 ||
        !/^\+[1-9]\d{4,14}$/.test(number) ||
        (number.startsWith("+1") && !/^\+1[2-9]\d{9}$/.test(number)) ||
        (number.startsWith("+57") && !/^\+57\d{10}$/.test(number))) {
      phone.setCustomValidity(english
        ? "Enter a 10-digit US number or include the international country code, starting with +."
        : "Escriba un teléfono válido. Para Colombia use 10 dígitos; para otro país puede incluir el prefijo con +.");
    }
    if (!form.reportValidity()) return;

    const data = new FormData(form);
    data.set("telefono", number);
    if (country && international) {
      // A pasted international number already includes its own dialling code.
      data.delete("codigo_pais");
    }
    error.textContent = "";
    error.hidden = true;
    const label = Array.from(button.childNodes);
    // Keep the service selection and the confirmed enquiry in sync while sending.
    const fields = form.querySelectorAll("input:not([type=hidden]):enabled, select:enabled, textarea:enabled");
    for (const field of fields) field.disabled = true;
    button.disabled = true;
    button.replaceChildren(english ? "Sending…" : "Enviando…");
    form.setAttribute("aria-busy", "true");
    window.CBDConsultas?.attempted?.(form);

    let received = false;
    try {
      const response = await fetch(form.action, {
        method: "POST", body: data, headers: { Accept: "application/json" },
      });
      received = response.ok;
    } catch {
      // A connection failure and a rejected request both allow a manual retry.
    }
    form.removeAttribute("aria-busy");
    for (const field of fields) field.disabled = false;
    if (received) {
      form.style.display = "none";
      success.style.display = "block";
      success.focus({ preventScroll: true });
      success.scrollIntoView({ block: "center", behavior: "instant" });
      window.CBDConsultas?.confirmed(form);
    } else {
      button.replaceChildren(...label);
      button.disabled = false;
      window.CBDConsultas?.failed?.(form);
      error.hidden = false;
      error.textContent = english
        ? "We couldn’t send your request. Your information is still here. Please try again."
        : "No pudimos enviar su solicitud. Sus datos siguen en el formulario. Puede volver a intentarlo.";
      if (document.activeElement === document.body) button.focus({ preventScroll: true });
    }
  });
})();
