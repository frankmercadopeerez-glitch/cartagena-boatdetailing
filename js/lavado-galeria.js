(() => {
  const links = Array.from(document.querySelectorAll("a.photo, a.case-photo-link"));
  if (!links.length || typeof HTMLDialogElement === "undefined" || !HTMLDialogElement.prototype.showModal) return;

  const english = document.documentElement.lang.startsWith("en");
  const viewer = document.createElement("dialog");
  viewer.id = "visor";
  viewer.className = "cbd-photo-viewer";
  viewer.setAttribute("aria-label", english ? "Enlarged photo" : "Foto ampliada");
  viewer.innerHTML = `
    <div class="photo-toolbar">
      <button type="button" data-previous aria-label="${english ? "Previous photo" : "Foto anterior"}">←</button>
      <span data-position></span>
      <button type="button" data-next aria-label="${english ? "Next photo" : "Foto siguiente"}">→</button>
      <button type="button" data-close>${english ? "Close" : "Cerrar"} ×</button>
    </div>
    <img id="visor-img" alt="">
    <p id="visor-caption" aria-live="polite"></p>`;
  document.body.append(viewer);

  const image = viewer.querySelector("img");
  const caption = viewer.querySelector("#visor-caption");
  const position = viewer.querySelector("[data-position]");
  const closeButton = viewer.querySelector("[data-close]");
  let gallery = [];
  let index = 0;
  let opener;

  function showPhoto(nextIndex) {
    index = (nextIndex + gallery.length) % gallery.length;
    const link = gallery[index];
    const preview = link.querySelector("img");
    image.alt = preview.alt;
    image.width = Number(preview.getAttribute("width"));
    image.height = Number(preview.getAttribute("height"));
    image.src = link.href;
    caption.textContent = preview.alt;
    position.textContent = (index + 1) + " / " + gallery.length;
  }

  for (const link of links) {
    link.setAttribute("aria-haspopup", "dialog");
    link.addEventListener("click", event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      opener = link;
      const project = link.closest(".case-gallery");
      gallery = project ? Array.from(project.querySelectorAll(".case-photo-link")) : links;
      showPhoto(gallery.indexOf(link));
      viewer.showModal();
      closeButton.focus({preventScroll: true});
    });
  }

  viewer.querySelector("[data-previous]").addEventListener("click", () => showPhoto(index - 1));
  viewer.querySelector("[data-next]").addEventListener("click", () => showPhoto(index + 1));
  closeButton.addEventListener("click", () => viewer.close());
  viewer.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    showPhoto(index + (event.key === "ArrowLeft" ? -1 : 1));
  });
  viewer.addEventListener("click", event => {
    if (event.target !== viewer) return;
    const box = viewer.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) viewer.close();
  });
  image.addEventListener("error", () => {
    if (viewer.open && !image.naturalWidth) {
      caption.textContent = english ? "This photo could not be loaded." : "No se pudo cargar esta foto.";
    }
  });
  viewer.addEventListener("close", () => {
    if (viewer.open) return;
    image.removeAttribute("src");
    opener?.focus({preventScroll: true});
  });
})();
