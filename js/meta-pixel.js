(function () {
  "use strict";

  // One tracker for all public templates, including menus created after page load.
  if (window.CBDConsultas) return;
  document.documentElement.setAttribute("data-cbd-conversion-tracking", "");
  var PIXEL_ID = "1692665435160786";
  var pagePath = safePath(window.location.pathname) || "/";
  const language = document.documentElement.lang.startsWith("en") ? "en" : "es";

  var pixelScriptLoaded = false;

  /*
   * Keep Meta's queue available immediately so conversions are not lost, but
   * postpone the 190 KB third-party library until the visitor interacts or
   * the initial rendering work is finished.
   */
  if (!window.fbq) {
    var n = (window.fbq = function () {
      n.callMethod
        ? n.callMethod.apply(n, arguments)
        : n.queue.push(arguments);
    });
    if (!window._fbq) window._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = "2.0";
    n.queue = [];
  }

  function loadPixelScript() {
    if (pixelScriptLoaded || document.querySelector('script[data-meta-pixel]')) {
      return;
    }
    pixelScriptLoaded = true;
    var script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    script.dataset.metaPixel = "true";
    document.head.appendChild(script);
  }

  ["pointerdown", "keydown", "touchstart", "scroll"].forEach(function (eventName) {
    window.addEventListener(eventName, loadPixelScript, {
      once: true,
      passive: true,
    });
  });

  window.addEventListener(
    "load",
    function () {
      window.setTimeout(loadPixelScript, 10000);
    },
    { once: true },
  );

  function pageCategory() {
    if (pagePath.indexOf("/blog/") === 0 || /^\/blog(?:-en)?\.html$/.test(pagePath)) {
      return "blog";
    }
    if (["/casos-reales.html", "/case-studies.html", "/caso-lavado-profundo.html"].includes(pagePath)) return "case";
    if (pagePath === "/cotizar.html") return "quote";
    if (
      pagePath === "/" ||
      pagePath === "/index.html" ||
      pagePath === "/index-en.html" ||
      pagePath === "/about.html" ||
      pagePath === "/about-en.html" ||
      pagePath === "/services.html" ||
      pagePath === "/services-en.html" ||
      pagePath === "/contacto.html" ||
      pagePath === "/contact-en.html"
    ) {
      return "general";
    }
    return "service";
  }

  // Keep campaign and contact data separate. Only bounded categories and paths
  // are sent to analytics. Sales receives the reference and source with the inquiry.
  const services = new Set([
    "cubierta-sintetica", "paint-polishing", "lavado-profundo-cartagena", "gelcoat",
    "boat-painting", "interior-detailing", "electrical-systems", "mecanica-naval",
    "fibra", "calcomanias", "ceramic-coating", "cubierta-teka", "bottom-paint",
    "engine-painting", "anti-corrosion", "technical-wash", "polarizado", "hull-cleaning", "ppf", "otro",
  ]);
  const projects = new Set(["lavado-profundo", "le-meridiem", "haya-foam-deck", "abracchi-motor",
    "haya-radar", "satori", "leyla", "abracchi-pulido", "musiquit"]);
  const page = new URL(location.href);
  const params = page.searchParams;
  const aliases = {
    "synthetic-decking": "cubierta-sintetica", "marine-mechanics": "mecanica-naval",
    "deep-cleaning": "lavado-profundo-cartagena", "fiberglass-repair": "fibra",
    "teak-decking": "cubierta-teka", "decals-graphics": "calcomanias", "window-tinting": "polarizado",
    "caso-lavado-profundo": "lavado-profundo-cartagena", "pulido-gelcoat-bocagrande": "paint-polishing",
    "pulido-gelcoat-baru": "paint-polishing", "pulido-gelcoat-islas-rosario": "paint-polishing",
  };
  const storageKey = "cbd.visit.v1";
  const campaignKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  function safePath(path) {
    return /^\/(?:[a-z0-9/_-]+(?:\.html)?)?$/i.test(path) && !/\d{7,}/.test(path) ? path : "";
  }
  function safeTag(value) {
    if (!value || value.length > 80 || !/^[\p{L}\p{N}_ .-]+$/u.test(value) || /\d{7,}/.test(value)) return "";
    return value.trim();
  }
  function parseReferrer() {
    try { return new URL(document.referrer); } catch (_) { return null; }
  }
  const referrer = parseReferrer();
  const localReferrer = referrer && referrer.origin === page.origin;
  function readVisit() {
    try { return JSON.parse(sessionStorage.getItem(storageKey)); } catch (_) { return null; }
  }
  function visitDetails() {
    const saved = readVisit();
    const googleAd = ["gclid", "wbraid", "gbraid"].some(key => !!params.get(key));
    const tagged = googleAd || !!params.get("msclkid") || !!params.get("fbclid") ||
      campaignKeys.some(key => !!safeTag(params.get(key)));
    if (saved && saved.entrada && !tagged && (localReferrer || !referrer)) return saved;
    const visit = {
      entrada: localReferrer && !tagged ? safePath(referrer.pathname) : safePath(page.pathname),
      referente: referrer && !localReferrer ? referrer.hostname : "",
      origen: localReferrer ? "Origen no disponible" : "Directo o sin referente",
    };
    campaignKeys.forEach(key => { const value = safeTag(params.get(key)); if (value) visit[key] = value; });
    if (googleAd) visit.origen = "Google Ads";
    else if (params.get("msclkid")) visit.origen = "Microsoft Ads";
    else if (visit.utm_source || visit.utm_medium || visit.utm_campaign) visit.origen = "Campaña etiquetada";
    else if (/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com)$/i.test(visit.referente)) visit.origen = "Buscador";
    else if (params.get("fbclid")) visit.origen = "Meta (medio sin identificar)";
    else if (/(^|\.)(instagram\.com|facebook\.com|t\.co|tiktok\.com|linkedin\.com)$/i.test(visit.referente)) visit.origen = "Red social";
    else if (visit.referente) visit.origen = "Sitio de referencia";
    try { sessionStorage.setItem(storageKey, JSON.stringify(visit)); } catch (_) {}
    return visit;
  }
  const visit = visitDetails();
  function serviceOnPage(path) {
    const name = (path || "").replace(/^\/|(?:-en)?\.html$/g, "");
    return services.has(name) ? name : (Object.hasOwn(aliases, name) ? aliases[name] : "");
  }
  const requested = params.get("service");
  const isContactPage = ["/cotizar.html", "/contacto.html", "/contact-en.html"].includes(pagePath);
  const referringService = isContactPage && localReferrer ? serviceOnPage(referrer.pathname) : "";
  const pageService = serviceOnPage(page.pathname) || (services.has(requested) ? requested : referringService);
  const project = params.get("case") || (page.pathname === "/caso-lavado-profundo.html" ? "lavado-profundo" : "");
  const pageCase = projects.has(project) ? project : "";
  const pageFields = {
    site_language: language, page_category: pageCategory(), service_id: pageService || "general",
  };
  try {
    window.fbq("set", "autoConfig", false, PIXEL_ID);
    window.fbq("init", PIXEL_ID);
    window.fbq("track", "PageView", { ...pageFields, page_path: pagePath });
    window.fbq("track", "ViewContent", {
      ...pageFields, content_name: document.title, content_category: pageFields.page_category, page_path: pagePath,
    });
  } catch (_) {}

  // Queue GA configuration before the first contact event, then load the tag on interaction.
  if (typeof window.gtag !== "function") {
    const gaId = "G-01GC6QM018";
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    const gaSettings = {
      ...pageFields,
      page_location: location.origin + pagePath,
      page_referrer: referrer ? referrer.origin + (localReferrer ? safePath(referrer.pathname) : "/") : "",
    };
    // Preserve campaign classification without sharing click identifiers or free text.
    const sources = ["google","bing","facebook","instagram","meta","linkedin","whatsapp","newsletter","email","youtube"];
    const media = ["cpc","ppc","paid","paid_social","paid-social","organic","email","social","referral","display"];
    if (visit.origen === "Google Ads" || visit.origen === "Microsoft Ads") {
      gaSettings.campaign_source = visit.origen === "Google Ads" ? "google" : "bing";
      gaSettings.campaign_medium = "cpc";
    } else if (visit.origen === "Campaña etiquetada") {
      const source = (visit.utm_source || "").toLowerCase();
      const medium = (visit.utm_medium || "").toLowerCase();
      gaSettings.campaign_source = sources.includes(source) ? source : "tagged";
      gaSettings.campaign_medium = media.includes(medium) ? medium : "campaign";
    }
    window.gtag("config", gaId, gaSettings);
    function loadGA() {
      if (window._gaLoaded) return;
      window._gaLoaded = true;
      const script = document.createElement("script");
      script.async = true;
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + gaId;
      document.head.appendChild(script);
    }
    ["pointerdown", "click", "touchstart", "keydown", "scroll"].forEach(name =>
      document.addEventListener(name, loadGA, { once: true, passive: true, capture: true }));
    window.addEventListener("load", () => setTimeout(loadGA, 2000), { once: true });
  }

  // The public site has little CrUX coverage. Collect field measurements after load,
  // using the same GA4 queue and sanitized page metadata as contact events.
  function observeVitals() {
    if (!("PerformanceObserver" in window)) return;
    import("/vendor/web-vitals-5.1.0/web-vitals.js").then(({ onLCP, onCLS, onINP }) => {
      function report({ name, value, rating }) {
        if (!Number.isFinite(value) || typeof window.gtag !== "function") return;
        window.gtag("event", "web_vital", {
          ...pageFields,
          metric_name: name,
          metric_rating: rating,
          // Integer milliseconds, or thousandths for unitless layout shifts.
          metric_value: Math.round(value * (name === "CLS" ? 1000 : 1)),
          non_interaction: true,
        });
      }
      onLCP(report);
      onCLS(report);
      onINP(report);
    }).catch(() => { /* A blocked metrics module must not affect contact actions. */ });
  }
  if (document.readyState === "complete") observeVitals();
  else window.addEventListener("load", observeVitals, { once: true });

  function selectedServices(form) {
    if (!form) return [];
    return Array.from(form.querySelectorAll("input[data-service-id]:checked,option[data-service-id]:checked"))
      .map(field => field.dataset.serviceId).filter(id => services.has(id));
  }
  function serviceIds(form) {
    const selected = selectedServices(form);
    return selected.length ? selected.join(",") : (form && form.querySelector("[data-service-id]") ? "" : pageService);
  }
  function newReference() {
    const bytes = crypto.getRandomValues(new Uint8Array(5));
    return "CBD-" + Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  function details(form, ref) {
    return Object.assign({}, visit, {
      consulta_ref: ref, service_id: serviceIds(form) || "general", caso: pageCase,
      pagina_consulta: safePath(page.pathname), pagina_anterior: localReferrer ? safePath(referrer.pathname) : "",
    });
  }
  function placement(element) {
    if (element.closest(".whatsapp-float")) return "floating";
    if (element.closest("#mobile-menu")) return "mobile_menu";
    if (element.closest("#navbar")) return "navigation";
    if (element.closest("footer")) return "footer";
    if (element.closest("#success-msg,#contact-success")) return "confirmation";
    if (element.closest("form")) return "form";
    if (element.closest("#precios")) return "pricing";
    if (element.closest("[data-quote-case],.folio-card,#resultados")) return "case";
    if (element.closest("#contacto,#cotizar")) return "contact";
    if (element.closest("header,section")?.querySelector("h1")) return "hero";
    return pageFields.page_category === "blog" ? "article" : "content";
  }

  // Only fixed labels and known IDs. Never pass href, link text, form values,
  // enquiry reference, raw campaign tags or URL search parameters to the tags.
  function analytics(event, channel, form, link, destination) {
    const service = destination?.searchParams.get("service");
    const project = destination?.searchParams.get("case");
    const ids = services.has(service) ? service : serviceIds(form);
    const count = ids ? ids.split(",").length : 0;
    const fields = {
      ...pageFields,
      method: channel, contact_channel: channel, service_id: count > 1 ? "multiple" : ids || "general",
      service_count: count, cta_location: placement(link || form),
      source_category: visit.origen, landing_page: safePath(visit.entrada), page_path: pagePath,
    };
    if (projects.has(project) || pageCase) fields.case_id = projects.has(project) ? project : pageCase;
    // A disabled tag must never interrupt a quote or prevent WhatsApp opening.
    try { window.gtag("event", event, fields); } catch (_) {}
    if (event === "generate_lead" || event === "contact") {
      try { window.fbq("track", event === "contact" ? "Contact" : "Lead", fields); } catch (_) {}
    }
  }

  // Record first user interaction, not autofocus, query preselection or retries.
  document.querySelectorAll("form[data-quote-request],form#quote-form").forEach(form => {
    const channel = form.id === "quote-form" ? "whatsapp" : "formspree";
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        analytics("quote_view", channel, form);
      });
      observer.observe(form);
    }
    function started() {
      form.removeEventListener("input", started);
      form.removeEventListener("change", started);
      analytics("quote_start", channel, form);
    }
    form.addEventListener("input", started);
    form.addEventListener("change", started);
  });
  const formReferences = new WeakMap();
  document.addEventListener("formdata", function (event) {
    const form = event.target;
    if (!form.matches('form[action="https://formspree.io/f/xdajpzpj"]')) return;
    if (!formReferences.has(form)) formReferences.set(form, newReference());
    const fields = details(form, formReferences.get(form));
    Object.entries(fields).forEach(([key, value]) => { if (value) event.formData.set(key, value); });
    event.formData.set("_source", fields.origen);
  }, true);

  const englishSources = {
    "Origen no disponible": "Unknown", "Directo o sin referente": "Direct or unknown",
    "Buscador": "Search", "Red social": "Social media", "Sitio de referencia": "Referral",
    "Campaña etiquetada": "Campaign", "Meta (medio sin identificar)": "Meta",
  };
  const englishServices = {
    "cubierta-sintetica": "EVA decking", "paint-polishing": "Gelcoat polishing",
    "lavado-profundo-cartagena": "Deep cleaning", "gelcoat": "Gelcoat repair",
    "boat-painting": "Boat painting", "interior-detailing": "Upholstery and interiors",
    "electrical-systems": "Electrical and A/C", "mecanica-naval": "Marine mechanics",
    "fibra": "Fiberglass repair", "calcomanias": "Boat graphics", "ceramic-coating": "Ceramic coating",
    "cubierta-teka": "Teak decking", "bottom-paint": "Bottom paint", "engine-painting": "Engine painting",
    "anti-corrosion": "Corrosion control", "technical-wash": "Boat wash", "polarizado": "Window tinting",
    "hull-cleaning": "Hull cleaning", "ppf": "PPF", "otro": "Other",
  };
  function withReference(url, form, ref) {
    const fields = details(form, ref || newReference());
    const en = document.documentElement.lang.startsWith("en");
    const origin = en ? englishSources[fields.origen] || fields.origen : fields.origen;
    const source = [origin, fields.utm_source || fields.referente, fields.utm_medium,
      fields.utm_campaign].filter(Boolean).join(" / ");
    const note = en
      ? ["Web reference: " + fields.consulta_ref, "Source: " + source, "Landing page: " + fields.entrada,
        "Inquiry page: " + fields.pagina_consulta]
      : ["Ref. web: " + fields.consulta_ref, "Origen: " + source, "Entrada: " + fields.entrada,
        "Consulta: " + fields.pagina_consulta];
    if (fields.service_id !== "general") note.push(en
      ? "Service: " + fields.service_id.split(",").map(id => englishServices[id] || id).join(", ")
      : "Servicio: " + fields.service_id);
    if (fields.caso) note.push((en ? "Project: " : "Caso: ") + fields.caso);
    const message = url.searchParams.get("text") || (document.documentElement.lang.startsWith("en") ?
      "Hello, I would like to request a quote." : "Hola, quisiera solicitar una cotización.");
    url.searchParams.set("text", message + "\n\n" + note.join("\n"));
    return url.href;
  }
  window.CBDConsultas = {
    attempted(form) {
      analytics("quote_attempt", "formspree", form);
    },
    failed(form) {
      analytics("quote_error", "formspree", form);
    },
    confirmed(form) {
      if (!formReferences.has(form) || form.dataset.consultaConfirmed) return;
      form.dataset.consultaConfirmed = formReferences.get(form);
      analytics("generate_lead", "formspree", form);
    },
    whatsapp(url, form) {
      analytics("contact", "whatsapp", form);
      return withReference(new URL(url), form);
    },
  };
  function trackContact(event) {
    if (event.type === "auxclick" && event.button !== 1) return;
    const link = event.target.closest && event.target.closest("a[href]");
    if (!link) return;
    if (!link.href) return;
    const url = new URL(link.href, page);
    if (url.origin === page.origin) {
      const quote = url.pathname === "/cotizar.html";
      const contact = ["/contact-en.html", "/contacto.html"].includes(url.pathname);
      const homeForm = ["/", "/index.html", "/index-en.html"].includes(url.pathname) &&
        ["#contacto", "#contact-form"].includes(url.hash);
      if ((quote || contact || homeForm) && !link.closest("[hreflang],.lang-switch")) {
        analytics("quote_click", contact ? "whatsapp" : "formspree", null, link, url);
      }
      return;
    }
    if (url.protocol === "https:" && ((url.hostname === "wa.me" && url.pathname === "/573044301112") ||
        (["api.whatsapp.com", "web.whatsapp.com"].includes(url.hostname) && url.searchParams.get("phone") === "573044301112"))) {
      // Preserve the selection on the quote page and on explicit form follow-ups.
      // A header, gallery or unrelated service CTA has its own service context.
      const form = link.closest("form") ||
        (link.closest("#success-msg,#contact-success,.whatsapp-float")
          ? document.querySelector("form[data-quote-request],form#quote-form") : null);
      if (!link.dataset.initialWhatsapp) link.dataset.initialWhatsapp = url.href;
      link.href = withReference(new URL(link.dataset.initialWhatsapp), form, form && form.dataset.consultaConfirmed);
      // Preserve the historical GA4 contact event. A post-confirmation
      // conversation is a follow-up, not another contact or another lead.
      analytics(form?.dataset.consultaConfirmed ? "quote_follow_up" : "contact", "whatsapp", form, link);
    } else if (url.protocol === "tel:" || url.protocol === "mailto:") {
      analytics("contact", url.protocol === "tel:" ? "phone" : "email", null, link);
    }
  }
  document.addEventListener("click", trackContact, true);
  document.addEventListener("auxclick", trackContact, true);
  if (pageService) {
    document.querySelectorAll("input[data-service-id],option[data-service-id]").forEach(field => {
      if (field.dataset.serviceId !== pageService) return;
      if (field.tagName === "OPTION") field.selected = true;
      else field.checked = true;
    });
  }
  const quoteForm = document.getElementById("cotizar-form");
  if (quoteForm) {
    const summary = document.getElementById("quote-selection");
    const choices = document.getElementById("quote-services");
    const english = document.documentElement.lang.startsWith("en");
    function showSelection() {
      const names = Array.from(quoteForm.querySelectorAll("input[data-service-id]:checked"), input => input.value);
      summary.hidden = names.length === 0;
      summary.textContent = names.length ? (english ? "Selected services: " : "Servicios seleccionados: ") + names.join(", ") : "";
    }
    showSelection();
    if (!summary.hidden) choices.open = false;
    choices.addEventListener("change", showSelection);
  }
})();
