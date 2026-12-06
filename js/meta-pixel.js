(function () {
  "use strict";

  var PIXEL_ID = "1692665435160786";
  var pagePath = window.location.pathname || "/";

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

  window.fbq("set", "autoConfig", false, PIXEL_ID);
  window.fbq("init", PIXEL_ID);
  window.fbq("track", "PageView", { page_path: pagePath });

  function pageCategory() {
    if (pagePath.indexOf("/blog/") === 0 || pagePath === "/blog.html") {
      return "blog";
    }
    if (
      pagePath === "/" ||
      pagePath === "/index.html" ||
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

  window.fbq("track", "ViewContent", {
    content_name: document.title,
    content_category: pageCategory(),
    page_path: pagePath,
  });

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
    "caso-lavado-profundo": "lavado-profundo-cartagena", "pulido-gelcoat-bocagrande": "paint-polishing",
    "pulido-gelcoat-baru": "paint-polishing", "pulido-gelcoat-islas-rosario": "paint-polishing",
  };
  const storageKey = "cbd.visit.v1";
  const campaignKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  function safePath(path) {
    return /^\/(?:[a-z0-9/_-]+(?:\.html)?)?$/i.test(path) ? path : "";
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
  // Queue GA configuration before the first contact event, then load the tag on interaction.
  if (typeof window.gtag !== "function") {
    const gaId = "G-01GC6QM018";
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    const referringSite = parseReferrer();
    const gaSettings = {
      page_location: location.origin + safePath(location.pathname),
      page_referrer: referringSite ? referringSite.origin +
        (referringSite.origin === location.origin ? safePath(referringSite.pathname) : "/") : "",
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
    ["click", "touchstart", "keydown", "scroll"].forEach(name =>
      document.addEventListener(name, loadGA, { once: true, passive: true }));
    window.addEventListener("load", () => setTimeout(loadGA, 2000), { once: true });
  }

  function serviceOnPage(path) {
    const name = (path || "").replace(/^\/|(?:-en)?\.html$/g, "");
    return services.has(name) ? name : (aliases[name] || "");
  }
  const requested = params.get("service");
  const referringService = localReferrer ? serviceOnPage(referrer.pathname) : "";
  const pageService = services.has(requested) ? requested : (serviceOnPage(page.pathname) || referringService);
  const project = params.get("case") || (page.pathname === "/caso-lavado-profundo.html" ? "lavado-profundo" : "");
  const pageCase = projects.has(project) ? project : "";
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
  function analytics(event, channel, form) {
    const fields = { contact_channel: channel, service_id: serviceIds(form) || "general",
      source_category: visit.origen, landing_page: visit.entrada, page_path: safePath(page.pathname) };
    if (pageCase) fields.case_id = pageCase;
    if (typeof window.gtag === "function") window.gtag("event", event, fields);
    window.fbq("track", event === "generate_lead" ? "Lead" : "Contact", fields);
  }
  const formReferences = new WeakMap();
  document.addEventListener("formdata", function (event) {
    const form = event.target;
    if (!form.matches('form[action="https://formspree.io/f/xdajpzpj"]')) return;
    if (!formReferences.has(form)) formReferences.set(form, newReference());
    const fields = details(form, formReferences.get(form));
    Object.entries(fields).forEach(([key, value]) => { if (value) event.formData.set(key, value); });
    event.formData.set("_source", fields.origen);
  }, true);

  function withReference(url, form, ref) {
    const fields = details(form, ref || newReference());
    const source = [fields.origen, fields.utm_source || fields.referente, fields.utm_medium,
      fields.utm_campaign].filter(Boolean).join(" / ");
    const note = ["Ref. web: " + fields.consulta_ref, "Origen: " + source, "Entrada: " + fields.entrada,
      "Consulta: " + fields.pagina_consulta];
    if (fields.service_id !== "general") note.push("Servicio: " + fields.service_id);
    if (fields.caso) note.push("Caso: " + fields.caso);
    const message = url.searchParams.get("text") || (document.documentElement.lang.startsWith("en") ?
      "Hello, I would like to request a quote." : "Hola, quisiera solicitar una cotización.");
    url.searchParams.set("text", message + "\n\n" + note.join("\n"));
    return url.href;
  }
  window.CBDConsultas = {
    confirmed(form) {
      if (!formReferences.has(form) || form.dataset.consultaConfirmed) return;
      form.dataset.consultaConfirmed = formReferences.get(form);
      analytics("generate_lead", "formspree", form);
    },
    whatsapp(url, form) {
      analytics("whatsapp_click", "whatsapp", form);
      return withReference(new URL(url), form);
    },
  };
  function trackContact(event) {
    if (event.type === "auxclick" && event.button !== 1) return;
    const link = event.target.closest && event.target.closest("a[href]");
    if (!link) return;
    if (!link.href) return;
    const url = new URL(link.href, page);
    if (url.protocol === "https:" && ((url.hostname === "wa.me" && url.pathname === "/573044301112") ||
        (["api.whatsapp.com", "web.whatsapp.com"].includes(url.hostname) && url.searchParams.get("phone") === "573044301112"))) {
      // Preserve the selection on the quote page and on explicit form follow-ups.
      // A header, gallery or unrelated service CTA has its own service context.
      const form = link.closest("form") ||
        (page.pathname === "/cotizar.html" && (link.closest("#success-msg") || link.matches(".whatsapp-float"))
          ? document.querySelector("#cotizar-form") : null) ||
        (link.closest("#contact-success") ? document.querySelector("#contact-form") : null);
      if (!link.dataset.initialWhatsapp) link.dataset.initialWhatsapp = url.href;
      link.href = withReference(new URL(link.dataset.initialWhatsapp), form, form && form.dataset.consultaConfirmed);
      analytics("whatsapp_click", "whatsapp", form);
    } else if (url.protocol === "tel:" || url.protocol === "mailto:") {
      analytics("contact_click", url.protocol === "tel:" ? "phone" : "email", null);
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
