(() => {
  const filters = document.querySelector(".folio-filters");
  if (!filters) return;

  const buttons = Array.from(filters.querySelectorAll("button[data-filter]"));
  const projects = Array.from(document.querySelectorAll(".folio-card"));
  const count = document.getElementById("folio-count");
  const english = document.documentElement.lang.startsWith("en");

  function selectCategory(category) {
    let visible = 0;
    for (const project of projects) {
      project.hidden = category !== "all" && category !== project.dataset.category;
      if (!project.hidden) visible++;
    }
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.filter === category));
    }
    count.textContent = english
      ? visible + (visible === 1 ? " project" : " projects")
      : visible + (visible === 1 ? " proyecto" : " proyectos");
  }

  function revealLinkedProject() {
    const project = document.getElementById(location.hash.slice(1));
    if (!project?.matches(".folio-card[hidden]")) return;
    selectCategory("all");
    project.scrollIntoView({block: "start"});
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      selectCategory(button.dataset.filter);
      if (document.getElementById(location.hash.slice(1))?.matches(".folio-card[hidden]")) {
        history.replaceState(history.state, "", location.pathname + location.search);
      }
    });
  }
  filters.hidden = false;
  window.addEventListener("hashchange", revealLinkedProject);
  // The extra photos remain ordinary, visible links when the viewer is unavailable.
  if (document.querySelector("dialog#visor")) {
    document.documentElement.classList.add("folio-viewer-ready");
  }
})();
