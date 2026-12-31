/* Shared by the static home menu and the navigation rendered by main.js. */
function initPublicServiceMenu() {
  const trigger = document.querySelector("[data-dropdown-toggle]");
  const menu = trigger && document.getElementById(trigger.dataset.dropdownToggle);
  const group = trigger?.closest(".nav-dropdown");
  if (!menu || !group) return;

  let pinned = false;
  let closeTimer;
  function display(open) {
    clearTimeout(closeTimer);
    menu.classList.toggle("nav-open", open);
    // Keep CSS hover, keyboard focus and the announced disclosure state in sync.
    menu.style.visibility = open ? "visible" : "hidden";
    menu.inert = !open;
    trigger.setAttribute("aria-expanded", String(open));
    if (!open) pinned = false;
  }

  display(false);
  trigger.addEventListener("click", () => {
    pinned = !pinned;
    display(pinned);
  });
  group.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") display(true);
  });
  group.addEventListener("pointerleave", event => {
    if (event.pointerType === "mouse" && !pinned && !menu.contains(document.activeElement)) {
      // Allow a diagonal pointer path from the narrow trigger to either column.
      closeTimer = setTimeout(() => display(false), 280);
    }
  });
  group.addEventListener("keydown", event => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const links = [...menu.querySelectorAll("a[href]")];
    if (!links.length) return;
    event.preventDefault();
    const forward = event.key === "ArrowDown";
    const index = links.indexOf(document.activeElement);
    pinned = true;
    display(true);
    const next = index < 0 ? (forward ? 0 : links.length - 1)
      : (index + (forward ? 1 : -1) + links.length) % links.length;
    links[next].focus();
  });
  group.addEventListener("focusout", event => {
    if (!group.contains(event.relatedTarget)) display(false);
  });
  document.addEventListener("click", event => {
    if (!group.contains(event.target)) display(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || menu.inert) return;
    if (group.contains(document.activeElement)) trigger.focus({ preventScroll: true });
    display(false);
  });
  window.matchMedia("(min-width: 1024px)").addEventListener("change", event => {
    if (!event.matches) display(false);
  });
}

function initPublicMobileMenu() {
  const menu = document.getElementById("mobile-menu");
  const opener = document.getElementById("mobile-menu-btn");
  const close = document.getElementById("close-menu-btn");
  if (!menu || !opener || !close) return;

  const backdrop = document.createElement("div");
  backdrop.className = "mobile-nav-backdrop";
  backdrop.setAttribute("aria-hidden", "true");
  backdrop.hidden = true;
  menu.before(backdrop);
  const background = new Set();

  function setOpen(open, restoreFocus = true) {
    backdrop.hidden = !open;
    menu.classList.toggle("translate-x-full", !open);
    menu.classList.toggle("pointer-events-none", !open);
    opener.setAttribute("aria-expanded", String(open));
    document.documentElement.classList.toggle("mobile-nav-open", open);
    if (!open) {
      for (const element of background) element.inert = false;
      background.clear();
      if (restoreFocus) opener.focus({ preventScroll: true });
    }
    menu.inert = !open;
    menu.setAttribute("aria-hidden", String(!open));
    if (open) {
      menu.scrollTop = 0;
      close.focus({ preventScroll: true });
      // Leave pre-existing inert regions exactly as the page configured them.
      for (let node = menu; node !== document.body; node = node.parentElement) {
        for (const sibling of node.parentElement.children) {
          if (sibling === node || sibling === backdrop || sibling.inert ||
              sibling.matches("script, style, link, template")) continue;
          sibling.inert = true;
          background.add(sibling);
        }
      }
    }
  }

  setOpen(false, false);
  opener.addEventListener("click", () => setOpen(true));
  close.addEventListener("click", () => setOpen(false));
  backdrop.addEventListener("click", () => setOpen(false));
  menu.addEventListener("click", event => {
    if (event.target.closest("a[href], [data-translate-help]")) setOpen(false);
  });
  menu.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    }
    if (event.key !== "Tab") return;
    const controls = [...menu.querySelectorAll("a[href], button:enabled")]
      .filter(element => element.getClientRects().length);
    const first = controls[0], last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  window.matchMedia("(min-width: 1024px)").addEventListener("change", event => {
    if (event.matches && !menu.inert) setOpen(false, false);
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) setOpen(false, false);
  });
}

// main.js can create the floating link during DOMContentLoaded. Group it
// after the menu is ready so landmark navigation can also reach this action.
window.addEventListener("DOMContentLoaded", () => {
  const contact = document.querySelector("body > a.whatsapp-float");
  if (contact) {
    const region = document.createElement("aside");
    region.setAttribute("aria-label", document.documentElement.lang.startsWith("en")
      ? "Quick contact" : "Contacto rápido");
    contact.replaceWith(region);
    region.appendChild(contact);
  }
  const main = document.querySelector("main");
  if (main && !document.querySelector(".cbd-skip")) {
    if (!main.id) main.id = "main-content";
    const skip = document.createElement("a");
    skip.className = "cbd-skip";
    skip.href = "#" + main.id;
    skip.textContent = document.documentElement.lang.startsWith("en")
      ? "Skip to content" : "Saltar al contenido";
    main.tabIndex = -1;
    document.body.prepend(skip);
  }
  const formSections = document.querySelectorAll("form, #success-msg, #contact-success");
  if (!formSections.length || !("IntersectionObserver" in window)) return;
  const visible = new Set();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    document.body.classList.toggle("mobile-form-visible", visible.size > 0);
  });
  formSections.forEach(section => observer.observe(section));
});
