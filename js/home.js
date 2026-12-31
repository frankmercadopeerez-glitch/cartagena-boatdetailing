"use strict";

(function () {
  var initialized = false;
  function init() {
    if (initialized) return;
    initialized = true;
    var navbar = document.getElementById("navbar");
    if (navbar) {
      function updateNavbar() {
        var active = window.scrollY > 50;
        navbar.classList.toggle("glass-nav", active);
        navbar.classList.toggle("shadow-lg", active);
      }
      updateNavbar();
      window.addEventListener("scroll", updateNavbar, { passive: true });
    }

    var english = (document.documentElement.lang || "").toLowerCase().indexOf("en") === 0;
    var menu = document.querySelector(".nav-dropdown-content");
    if (menu) {
      var services = english
        ? [
            ["paint-polishing-en.html", "Gelcoat Polishing"],
            ["interior-detailing-en.html", "Upholstery & Interiors"],
            ["synthetic-decking-en.html", "EVA Decking"],
            ["boat-painting-en.html", "Marine Painting"],
            ["hull-cleaning-en.html", "Hull Cleaning"],
            ["electrical-systems-en.html", "Electrical & A/C"],
            ["marine-mechanics-en.html", "Marine Engine Repair"],
          ]
        : [
            ["paint-polishing.html", "Pulido y Gelcoat"],
            ["interior-detailing.html", "Cojinería e Interiores"],
            ["cubierta-sintetica.html", "Pisos EVA y Cubiertas"],
            ["boat-painting.html", "Pintura Naval"],
            ["hull-cleaning.html", "Limpieza de Casco"],
            ["electrical-systems.html", "Electricidad y aire"],
            ["mecanica-naval.html", "Mecánica naval"],
          ];
      menu.innerHTML = services
        .map(function (service, index) {
          return (
            '<a href="' +
            service[0] +
            '" class="nav-dropdown-link' +
            (index === 0 ? " nav-dropdown-link--primary" : "") +
            '">' +
            (index === 0
              ? '<span class="nav-service-badge">★ ' +
                (english ? "Most requested" : "Más solicitado") +
                "</span>"
              : "") +
            "<span>" +
            service[1] +
            "</span></a>"
          );
        })
        .join("");
      menu.insertAdjacentHTML(
        "beforeend",
        '<a href="' +
          (english ? "services-en.html" : "services.html") +
          '" class="nav-dropdown-link nav-dropdown-link--all"><span>' +
          (english ? "View all services" : "Ver todos los servicios") +
          '</span><span aria-hidden="true">→</span></a>',
      );
    }

    document.querySelectorAll(".faq-item").forEach(function (item, index) {
      var button = item.querySelector(".faq-toggle");
      var answer = item.querySelector(".faq-answer");
      if (!button || !answer) return;
      if (!answer.id) answer.id = "faq-answer-" + (index + 1);
      button.setAttribute("aria-controls", answer.id);
      button.setAttribute("aria-expanded", String(item.classList.contains("open")));
    });

  initPublicMobileMenu();
  initPublicServiceMenu();

  document.addEventListener("click", function (event) {
    var target = event.target;

    var faqToggle = target.closest(".faq-toggle");
    if (faqToggle) {
      var item = faqToggle.closest(".faq-item");
      document.querySelectorAll(".faq-item.open").forEach(function (other) {
        if (other !== item) {
          other.classList.remove("open");
          var otherToggle = other.querySelector(".faq-toggle");
          if (otherToggle) otherToggle.setAttribute("aria-expanded", "false");
        }
      });
      if (item) {
        var isOpen = item.classList.toggle("open");
        faqToggle.setAttribute("aria-expanded", String(isOpen));
      }
    }

    var language = target.closest(".lang-switch a.lang-opt, #mobile-menu a[hreflang]");
    if (language) {
      try {
        localStorage.setItem(
          "cbd_lang_pref",
          language.getAttribute("lang") === "en" ? "en" : "es",
        );
      } catch (_) {}
    }
  });


  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
