(function () {
  "use strict";

  var AUTOPLAY_DELAY = 5600;
  var MOBILE_QUERY = window.matchMedia("(max-width: 767px)");
  var REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)");
  var MOUSE = window.matchMedia("(hover: hover) and (pointer: fine)");

  function split(value, separator) {
    return (value || "")
      .split(separator)
      .map(function (item) {
        return item.trim();
      })
      .filter(Boolean);
  }

  function initializeGallery(gallery, galleryIndex) {
    var frames = split(gallery.dataset.caseFrames, "|");
    var alts = split(gallery.dataset.caseAlts, "||");
    var path = gallery.dataset.casePath || "";
    var picture = gallery.querySelector("picture");
    var source = picture && picture.querySelector("source");
    var image = picture && picture.querySelector("img");

    if (!picture || !source || !image || frames.length < 2) return;

    var language = document.documentElement.lang.toLowerCase().startsWith("en")
      ? "en"
      : "es";
    var index = Number.parseInt(gallery.dataset.caseStart || "0", 10);
    if (!Number.isFinite(index) || index < 0 || index >= frames.length) index = 0;

    var timer = 0;
    var inView = false;
    var pendingIndex = index;
    var requestToken = 0;

    var controls = document.createElement("div");
    controls.className = "home-case-gallery-controls";
    controls.setAttribute("role", "group");
    controls.setAttribute(
      "aria-label",
      language === "en" ? "Project photo gallery" : "Galería de fotos del proyecto",
    );

    var previous = document.createElement("button");
    previous.type = "button";
    previous.className = "home-case-gallery-arrow";
    previous.setAttribute(
      "aria-label",
      language === "en" ? "Previous photo" : "Foto anterior",
    );
    previous.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';

    var dots = document.createElement("div");
    dots.className = "home-case-gallery-dots";

    var next = document.createElement("button");
    next.type = "button";
    next.className = "home-case-gallery-arrow";
    next.setAttribute("aria-label", language === "en" ? "Next photo" : "Foto siguiente");
    next.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

    var status = document.createElement("span");
    status.className = "home-case-gallery-status";
    status.setAttribute("aria-live", "polite");

    var dotButtons = frames.map(function (_, dotIndex) {
      var dot = document.createElement("button");
      dot.type = "button";
      dot.className = "home-case-gallery-dot";
      dot.setAttribute(
        "aria-label",
        language === "en"
          ? "Show photo " + (dotIndex + 1) + " of " + frames.length
          : "Mostrar foto " + (dotIndex + 1) + " de " + frames.length,
      );
      dot.addEventListener("click", function () {
        show(dotIndex, true);
      });
      dots.appendChild(dot);
      return dot;
    });

    controls.appendChild(previous);
    controls.appendChild(dots);
    controls.appendChild(next);
    controls.appendChild(status);
    gallery.appendChild(controls);

    function updateControls(userInitiated) {
      dotButtons.forEach(function (dot, dotIndex) {
        dot.setAttribute("aria-current", dotIndex === index ? "true" : "false");
      });
      if (userInitiated) {
        status.textContent =
          (language === "en" ? "Photo " : "Foto ") +
          (index + 1) +
          (language === "en" ? " of " : " de ") +
          frames.length +
          ". " +
          (alts[index] || "");
      }
    }

    function schedule(extraDelay) {
      window.clearTimeout(timer);
      if (!inView || !MOUSE.matches || REDUCED_MOTION.matches || document.hidden ||
          gallery.matches(":hover, :focus-within")) return;
      timer = window.setTimeout(function () {
        show(index + 1, false);
      }, AUTOPLAY_DELAY + (extraDelay || 0));
    }

    function show(requestedIndex, userInitiated) {
      var nextIndex = (requestedIndex + frames.length) % frames.length;
      var token = ++requestToken;
      pendingIndex = nextIndex;
      if (nextIndex === index) {
        gallery.classList.remove("is-changing");
        schedule();
        return;
      }

      var mobileUrl = path + frames[nextIndex] + "-560.webp";
      var desktopUrl = path + frames[nextIndex] + "-960.webp";
      var preloader = new Image();
      gallery.classList.add("is-changing");

      function commit() {
        if (token !== requestToken) return;
        index = nextIndex;
        source.srcset = mobileUrl;
        image.src = desktopUrl;
        image.alt = alts[index] || image.alt;
        updateControls(userInitiated);
        window.requestAnimationFrame(function () {
          gallery.classList.remove("is-changing");
        });
        schedule();
      }

      preloader.onload = commit;
      preloader.onerror = function () {
        if (token !== requestToken) return;
        pendingIndex = index;
        gallery.classList.remove("is-changing");
        if (userInitiated) {
          status.textContent = language === "en" ? "Could not load that photo." : "No se pudo cargar esa foto.";
        }
        schedule();
      };
      preloader.src = MOBILE_QUERY.matches ? mobileUrl : desktopUrl;
    }

    previous.addEventListener("click", function () {
      show(pendingIndex - 1, true);
    });
    next.addEventListener("click", function () {
      show(pendingIndex + 1, true);
    });

    controls.addEventListener("keydown", function (event) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      var direction = event.key === "ArrowLeft" ? -1 : 1;
      var target = (pendingIndex + direction + frames.length) % frames.length;
      show(target, true);
      if (dotButtons.includes(event.target)) dotButtons[target].focus({preventScroll: true});
    });

    var touchStart;
    picture.addEventListener("touchstart", function (event) {
      touchStart = event.touches.length === 1 ? event.touches[0] : null;
    }, { passive: true });
    picture.addEventListener("touchcancel", function () { touchStart = null; }, { passive: true });
    picture.addEventListener("touchend", function (event) {
      if (!touchStart || event.touches.length || !event.changedTouches.length) return;
      var touch = event.changedTouches[0];
      var dx = touch.clientX - touchStart.clientX;
      var dy = touch.clientY - touchStart.clientY;
      touchStart = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        show(pendingIndex + (dx < 0 ? 1 : -1), true);
      }
    }, { passive: true });

    gallery.addEventListener("mouseenter", function () {
      window.clearTimeout(timer);
    });
    gallery.addEventListener("mouseleave", function () {
      schedule();
    });
    gallery.addEventListener("focusin", function () {
      window.clearTimeout(timer);
    });
    gallery.addEventListener("focusout", function (event) {
      if (gallery.contains(event.relatedTarget)) return;
      window.requestAnimationFrame(function () { schedule(); });
    });
    document.addEventListener("visibilitychange", function () {
      schedule();
    });
    REDUCED_MOTION.addEventListener("change", function () {
      schedule();
    });

    if ("IntersectionObserver" in window) {
      var observer = new IntersectionObserver(function (entries) {
        inView = entries[0].isIntersecting;
        schedule(galleryIndex * 900);
      });
      observer.observe(gallery);
    }
    updateControls(false);
  }

  function initialize() {
    document.querySelectorAll("[data-case-gallery]").forEach(initializeGallery);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
