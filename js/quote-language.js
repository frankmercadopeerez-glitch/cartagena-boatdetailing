// The public quote page has one canonical URL. Keep the English service journey
// usable with the same form, confirmed submission handler and pricing information.
(function () {
  if (new URLSearchParams(location.search).get("lang") !== "en") return;
  const phrases = {
    "Complete el formulario": "Fill out the form",
    "Indique qué necesita su embarcación.": "Tell us what your boat needs.",
    "Coordinamos la visita": "Schedule an inspection",
    "Acordamos una fecha para revisar el bote en la marina.": "We’ll arrange a time to inspect your boat at the marina.",
    "Reciba su cotización": "Receive your quote",
    "Le enviamos la propuesta por WhatsApp o correo electrónico.": "We’ll send your quote by WhatsApp or email.",
    "Visita técnica antes de definir el trabajo": "On-site inspection before we recommend repairs",
    "Alcance, materiales y valor por escrito": "Scope, materials and pricing in writing",
    "Garantía aplicable indicada según el servicio": "Warranty details for each service, where applicable",
    "Proceso claro antes de comenzar": "What to expect before work begins",
    "Revisamos la embarcación y enviamos una propuesta con el trabajo recomendado, materiales, tiempos, valor y condiciones de garantía antes de iniciar.": "We inspect your vessel and send a proposal detailing the recommended work, materials, schedule, price and applicable warranty.",
    "El trabajo comienza únicamente con su aprobación.": "Work starts only after you approve the quote.",
    "Solicitar Cotización": "Request a quote",
    "¡Mensaje recibido!": "Request received!",
    "Revisaremos su solicitud y le responderemos por WhatsApp o correo electrónico.": "We’ll review your request and reply by WhatsApp or email.",
    "Escríbanos por WhatsApp": "Message us on WhatsApp",
    "Correo de proyectos": "Project inquiries",
    "Nombre": "Name", "Teléfono / WhatsApp": "Phone / WhatsApp",
    "Tipo de Embarcación": "Boat type", "Eslora (Pies)": "Length (feet)",
    "Ubicación de la Embarcación": "Boat location", "Servicios de Interés": "Services of interest",
    "(puede marcar varios)": "(select all that apply)", "Detalles adicionales": "Additional details",
    "Solicitar Cotización Gratis": "Request a free quote",
    "Al enviar acepta que lo contactemos por WhatsApp o email.": "By submitting, you agree that we may contact you by WhatsApp or email.",
    "Servicios disponibles": "Available services", "Limpieza de Casco": "Hull cleaning",
    "Pulido de Gelcoat": "Gelcoat polishing", "Volver al inicio": "Back to home",
    "Seleccionar...": "Select a boat type...", "Seleccionar marina...": "Select a location...",
    "Yate a motor": "Motor yacht", "Velero": "Sailboat", "Catamarán": "Catamaran",
    "Lancha / Bote": "Powerboat", "Embarcación comercial": "Commercial vessel", "Otro": "Other",
    "Muelle Privado": "Private dock", "Muelle privado": "Private dock",
    "Su nombre completo": "Your full name", "su@email.com (opcional)": "Your email (optional)",
    "Ej. 42": "e.g. 42", "Cuéntenos el estado de su embarcación, fecha preferida, etc.": "Describe your vessel's condition and your preferred date.",
    "Formulario para cotizar un servicio": "Service quote form", "Código de país": "Country code",
    "Llamar al +57 304 430 1112": "Call +57 304 430 1112", "Cotizar por WhatsApp": "Request a quote on WhatsApp",
  };
  document.documentElement.lang = "en";
  document.title = "Boat Service Quote in Cartagena, Colombia | Colombia Boat Detailing";
  document.querySelector('meta[name="description"]').content =
    "Request a free quote for boat maintenance or repairs in Cartagena, Colombia. We’ll arrange an inspection and send pricing in writing.";
  const country = document.getElementById("country-code");
  if (country && country.selectedOptions[0]?.defaultSelected) country.value = "+1";
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement.closest("script,style,[data-en]")) continue;
    const original = node.nodeValue;
    const english = phrases[original.trim().replace(/\s+/g, " ")];
    if (english) node.nodeValue = original.replace(original.trim(), english);
  }
  document.querySelectorAll("[data-en-label]").forEach(element => { element.textContent = element.dataset.enLabel; });
  document.querySelectorAll("[data-en]").forEach(element => {
    element.textContent = element.dataset.en;
    element.closest("label").querySelector("input").value = element.dataset.en;
  });
  document.querySelectorAll("[aria-label],[placeholder]").forEach(element => {
    ["aria-label", "placeholder"].forEach(attribute => {
      const english = phrases[element.getAttribute(attribute)];
      if (english) element.setAttribute(attribute, english);
    });
  });
  document.querySelectorAll('a[href="/"]').forEach(link => { link.href = "/index-en.html"; });
  document.querySelectorAll('a[href^="https://wa.me/573044301112"]').forEach(link => {
    const url = new URL(link.href);
    url.searchParams.set("text", link.closest("#success-msg")
      ? "Hello, I have just submitted a quote request on your website."
      : "Hello, I would like to request a quote for my vessel.");
    link.href = url.href;
  });
  const translations = {
    "/privacidad.html": "/privacy.html",
    "hull-cleaning.html": "/hull-cleaning-en.html", "paint-polishing.html": "/paint-polishing-en.html",
    "cubierta-sintetica.html": "/synthetic-decking-en.html", "mecanica-naval.html": "/marine-mechanics-en.html",
  };
  for (const [source, destination] of Object.entries(translations)) {
    document.querySelectorAll('a[href="' + source + '"]').forEach(link => { link.href = destination; });
  }
})();
