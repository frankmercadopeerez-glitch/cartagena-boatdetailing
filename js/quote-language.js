// The public quote page has one canonical URL. Keep the English service journey
// usable with the same form, confirmed submission handler and pricing information.
(function () {
  if (new URLSearchParams(location.search).get("lang") !== "en") return;
  const phrases = {
    "Cotización Gratis para tu": "Request a free quote for your",
    "Bote o Yate": "boat or yacht",
    "Completa el formulario para entender lo que necesita tu embarcación y coordinar una visita técnica antes de preparar la propuesta.": "Tell us what your boat needs. We will arrange a technical visit before preparing your quote.",
    "Ir al formulario": "Go to the form",
    "Llena el formulario": "Fill out the form",
    "Cuéntanos qué necesita tu embarcación": "Tell us what your boat needs",
    "Recibe tu cotización": "Receive your quote",
    "Te enviamos el precio exacto por WhatsApp o email": "We will send the price by WhatsApp or email",
    "Agendamos la visita": "Arrange a visit",
    "Vamos a la marina en la fecha que más te convenga": "Choose a convenient date for the marina visit",
    "Visita técnica antes de definir el trabajo": "Technical visit to define the work",
    "Alcance, materiales y valor por escrito": "Written scope, materials and price",
    "Garantía aplicable indicada según el servicio": "Applicable warranty stated for each service",
    "Proceso claro antes de comenzar": "What to expect before work begins",
    "Revisamos la embarcación y enviamos una propuesta con el trabajo recomendado, materiales, tiempos, valor y condiciones de garantía antes de iniciar.": "We inspect your vessel and send a proposal detailing the recommended work, materials, schedule, price and applicable warranty.",
    "La ejecución comienza únicamente después de tu aprobación.": "Work starts after you approve the proposal.",
    "Solicitar Cotización": "Request a quote",
    "Sin compromiso · 100% gratis": "Free quote · No obligation",
    "¡Mensaje recibido!": "Request received!",
    "Revisaremos la información y te contactaremos por WhatsApp o al correo que dejaste.": "We will review your request and reply via WhatsApp or email.",
    "También puedes escribirnos ahora": "You can also message us now",
    "Correo de proyectos": "Project enquiries",
    "Nombre": "Name", "Teléfono / WhatsApp": "Phone / WhatsApp",
    "Tipo de Embarcación": "Vessel type", "Eslora (Pies)": "Length (feet)",
    "Ubicación de la Embarcación": "Vessel location", "Servicios de Interés": "Services of interest",
    "(puede marcar varios)": "(select all that apply)", "Detalles adicionales": "Additional details",
    "Solicitar Cotización Gratis": "Request a free quote",
    "Al enviar acepta que lo contactemos por WhatsApp o email.": "By submitting, you agree that we may contact you by WhatsApp or email.",
    "Servicios disponibles": "Available services", "Limpieza de Casco": "Hull cleaning",
    "Pulido de Gelcoat": "Gelcoat polishing", "Volver al inicio": "Back to home",
    "Seleccionar...": "Select a vessel type...", "Seleccionar marina...": "Select a marina...",
    "Yate a motor": "Motor yacht", "Velero": "Sailboat", "Catamarán": "Catamaran",
    "Lancha / Bote": "Powerboat", "Embarcación comercial": "Commercial vessel", "Otro": "Other",
    "Muelle Privado": "Private dock", "Muelle privado": "Private dock",
    "Su nombre completo": "Your full name", "su@email.com (opcional)": "Your email (optional)",
    "Ej: 42, 60, 80...": "e.g. 42, 60, 80...", "Cuéntenos el estado de su embarcación, fecha preferida, etc.": "Describe your vessel's condition and your preferred date.",
    "Formulario para cotizar un servicio": "Service quote form", "Código de país": "Country code",
    "Llamar al +57 304 430 1112": "Call +57 304 430 1112", "Cotizar por WhatsApp": "Request a quote on WhatsApp",
  };
  document.documentElement.lang = "en";
  document.title = "Request a boat or yacht service quote in Cartagena | Colombia Boat Detailing";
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
    "hull-cleaning.html": "/hull-cleaning-en.html", "paint-polishing.html": "/paint-polishing-en.html",
    "ppf.html": "/ppf-en.html", "ceramic-coating.html": "/ceramic-coating-en.html",
  };
  for (const [source, destination] of Object.entries(translations)) {
    document.querySelectorAll('a[href="' + source + '"]').forEach(link => { link.href = destination; });
  }
})();
