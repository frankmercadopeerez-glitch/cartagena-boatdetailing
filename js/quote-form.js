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
  country?.addEventListener("change", () => phone.setCustomValidity(""));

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
    const number = (international ? "+" : (country?.value || "")) + digits;
    if (!/^\+?[\d\s().-]+$/.test(rawPhone) || digits.length < 5 || number.replace(/^\+/, "").length > 15) {
      phone.setCustomValidity(english ? "Enter a valid phone number." : "Escriba un número de teléfono válido.");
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
      error.hidden = false;
      error.textContent = english
        ? "We couldn’t send your request. Your information is still here. Please try again."
        : "No pudimos enviar su solicitud. Sus datos siguen en el formulario. Puede volver a intentarlo.";
      if (document.activeElement === document.body) button.focus({ preventScroll: true });
    }
  });
})();
