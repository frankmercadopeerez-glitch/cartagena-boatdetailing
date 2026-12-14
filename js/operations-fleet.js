(function (root) {
  "use strict";

  const Engine = root.CBDOperationsEngine;
  const stages = {
    waiting: "En espera",
    scheduled: "Programado",
    test: "Prueba pendiente",
    check: "Por confirmar",
    arrange: "Por gestionar",
    active: "En curso",
    done: "Completado",
  };
  const endpoint = "/api/operaciones/flota";
  const el = (id) => document.getElementById(id);
  const byDate = (first, second) => first.dueDate.localeCompare(second.dueDate);
  const scheduled = (boat) => boat.tasks.filter((task) => task.dueDate && task.stage !== "done" && task.stage !== "record").sort(byDate);

  function create({ authorizedFetch, escapeHtml: escape, formatDate, formatMoney, refreshIcons, searchKey, toast, onChange }) {
    const profile = el("vessel-profile");
    const gallery = el("fleet-gallery");
    const dialog = el("fleet-task-dialog");
    const form = el("fleet-task-form");
    let boats = [];
    let slug = "";
    let phase = "idle";
    let message = "";
    let selectedImage = 0;
    let editing = null;
    let requestId = 0;
    let saving = false;

    const selected = () => boats.find((boat) => boat.slug === slug);
    const longDate = (value) => formatDate(value, { year: "numeric", month: "long" });
    const shortDate = (value) => formatDate(value, { year: "numeric" }).replaceAll(" de ", " ");
    const link = (boat) => `#administrados/${boat.slug}`;
    const photo = (boat, index = 0) => `<img class="${boat.illustration ? "fleet-illustration" : ""}" src="${escape(boat.photos[index].src)}" alt="${escape(boat.photos[index].alt)}" />`;

    function reminders() {
      return boats.flatMap((boat) => scheduled(boat).map((task) => ({
        type: "fleet", title: task.title, dueDate: task.dueDate, status: stages[task.stage],
        projectName: boat.name, vessel: boat.slug,
      })));
    }

    function highlight(boat) {
      if (boat.sale) return `${formatMoney(boat.sale.price)} COP · Precio sugerido`;
      const next = scheduled(boat)[0];
      if (next) return `${formatDate(next.dueDate)} · ${next.title}`;
      const pending = boat.tasks.find((task) => !task.recordedOn && task.stage !== "done");
      return pending?.title || boat.model;
    }

    function renderSummary() {
      el("fleet-summary").hidden = !boats.length;
      el("fleet-links").innerHTML = boats.map((boat) => `
        <a class="fleet-link" href="${link(boat)}">
          <span class="fleet-miniature">${photo(boat)}</span>
          <span><strong>${escape(boat.name)}${boat.sale ? ' <small>En venta</small>' : ""}</strong>
          <span>${escape(highlight(boat))}</span></span>
          <i data-lucide="chevron-right"></i>
        </a>`).join("");
    }

    function boatCard(boat) {
      const upcoming = scheduled(boat);
      const details = boat.sale
        ? `<p class="fleet-sale-price">${escape(formatMoney(boat.sale.price))} COP <small>Precio sugerido</small></p><p>${escape(boat.sale.scope)}</p>`
        : upcoming.slice(0, 2).map((task) => `<p class="fleet-list-date"><time datetime="${task.dueDate}">${escape(shortDate(task.dueDate))}</time>${escape(task.title)}</p>`).join("");
      return `<a class="fleet-card" href="${link(boat)}">
        <div class="fleet-image">${photo(boat)}
          <span class="fleet-caption">${boat.illustration ? "Referencia del modelo" : "Foto de archivo"}</span>
        </div>
        <div class="fleet-copy">
          <div class="fleet-card-title"><h3>${escape(boat.name)}</h3>
            ${boat.sale ? '<span class="fleet-badge is-sale">En venta</span>' : ""}
          </div>
          <p class="fleet-subtitle">${escape(boat.model)}</p>
          <div class="fleet-card-details">${details || `<p>${escape(highlight(boat))}</p>`}</div>
          <div class="fleet-card-foot"><span><i data-lucide="user-round"></i>${escape(boat.manager)}</span>
            <strong>Ver ficha <i data-lucide="arrow-up-right"></i></strong>
          </div>
        </div>
      </a>`;
    }

    function renderList(filter, query) {
      const section = el("fleet-section");
      const matches = boats.filter((boat) => {
        if (!query) return true;
        const values = [boat.name, ...(boat.aliases || []), boat.model, boat.manager, boat.sale && "en venta",
          ...boat.tasks.flatMap((task) => [task.title, task.detail, task.responsible]),
          ...boat.facts.map((fact) => fact.value)];
        return searchKey(values.filter(Boolean).join(" ")).includes(query);
      });
      const empty = phase === "ready" && !boats.length;
      const shouldShow = (filter === "all" || filter === "managed") && (matches.length || message || empty);
      section.hidden = !shouldShow;
      if (!shouldShow) return false;
      el("fleet-message").textContent = message || (empty ? "Aún no hay botes en administración." : "");
      el("fleet-grid").innerHTML = matches.map(boatCard).join("");
      el("fleet-import").hidden = !empty || filter !== "managed";
      return true;
    }

    function detailList(items) {
      return `<dl class="fleet-facts">${items.map((item) =>
        `<div><dt>${escape(item.label)}</dt><dd>${escape(item.value)}</dd></div>`).join("")}</dl>`;
    }

    function identity(boat) {
      const thumbnails = boat.photos.length > 1 ? `<div class="fleet-thumbs">${boat.photos.map((image, index) =>
        `<button type="button" data-photo="${index}" aria-label="Ampliar ${escape(image.alt)}">${photo(boat, index)}</button>`).join("")}</div>` : "";
      return `<section class="fleet-panel fleet-identity">
        <button type="button" class="fleet-image" data-photo="0" aria-label="Ampliar imagen de ${escape(boat.name)}">
          ${photo(boat)}<span class="fleet-zoom"><i data-lucide="maximize-2"></i></span>
        </button>
        ${thumbnails}<p class="fleet-photo-note">${escape(boat.caption)}</p>
        <div class="fleet-panel-inner">
          <h2>${escape(boat.model)}</h2>
          <p class="fleet-manager"><i data-lucide="user-round"></i>Administrado por ${escape(boat.manager)}</p>
          <details class="fleet-specs" ${root.matchMedia("(min-width: 901px)").matches ? "open" : ""}>
            <summary>Ficha técnica<i data-lucide="chevron-down"></i></summary>
            ${detailList(boat.facts)}
          </details>
        </div>
      </section>`;
    }

    function salePanel(sale) {
      return `<section class="fleet-panel fleet-panel-inner fleet-sale">
        <div class="fleet-card-title"><p class="eyebrow">Precio sugerido</p><span class="fleet-badge is-sale">En venta</span></div>
        <h2>${escape(formatMoney(sale.price))} <small>COP</small></h2>
        <p class="fleet-sale-scope">${escape(sale.scope)}</p>
        <p class="fleet-condition"><i data-lucide="circle-alert"></i>${escape(sale.condition)}</p>
        <p>${escape(sale.terms)}</p><p class="fleet-source">${escape(sale.reference)}</p>
      </section>`;
    }

    function taskRow(task) {
      const dated = task.dueDate && task.stage !== "done";
      const historic = task.recordedOn && !dated;
      const status = task.stage === "record" ? "" : `<span class="fleet-status" data-stage="${task.stage}">${escape(stages[task.stage])}</span>`;
      const date = task.dueDate || task.recordedOn;
      const datePrefix = task.stage === "done" && task.dueDate ? "Fecha prevista · " : "";
      const dateLabel = date ? `<time datetime="${escape(date)}">${datePrefix}${escape(longDate(date))}</time>` : "";
      const edit = task.stage === "record" ? "" : `<button type="button" class="icon-button" data-edit-task="${task.id}" aria-label="Editar ${escape(task.title)}"><i data-lucide="pencil"></i></button>`;
      return `<article class="fleet-task${dated ? " is-dated" : ""}${historic ? " is-history" : ""}">
        <div class="fleet-task-body">
          <div class="fleet-task-meta">${dateLabel}${status}</div>
          <h3>${escape(task.title)}</h3>
          <p>${escape(task.detail)}</p>
          ${task.responsible ? `<p class="fleet-assignee">Responsable · ${escape(task.responsible)}</p>` : ""}
          ${task.note ? `<p class="fleet-note">${escape(task.note)}</p>` : ""}
          ${task.updatedAt ? `<p class="fleet-updated">Actualizado el ${escape(longDate(Engine.operationsDay(new Date(task.updatedAt))))}</p>` : ""}
        </div>${edit}
      </article>`;
    }

    function taskGroup(title, icon, tasks) {
      if (!tasks.length) return "";
      return `<section class="fleet-panel fleet-panel-inner fleet-tasks">
        <h2><i data-lucide="${icon}"></i>${title}</h2>${tasks.map(taskRow).join("")}</section>`;
    }

    function renderProfile() {
      if (!slug) return;
      const boat = selected();
      el("view-title").textContent = boat?.name || "Ficha del bote";
      if (!boat) {
        profile.innerHTML = `<p class="fleet-message" role="status">${escape(message || "No se encontró esta embarcación.")}</p>`;
        return;
      }
      const open = boat.tasks.filter((task) => !task.dueDate && !task.recordedOn && task.stage !== "done");
      const history = boat.tasks.filter((task) => task.stage === "done" || (task.recordedOn && !task.dueDate));
      const sections = boat.sections.map((section, index) => `
        <details class="fleet-panel fleet-details" ${!index ? "open" : ""}>
          <summary>${escape(section.title)}<i data-lucide="chevron-down"></i></summary>
          ${detailList(section.items)}
        </details>`).join("");
      profile.innerHTML = `<p class="fleet-message" role="status">${escape(message)}</p>
        <div class="fleet-layout">
          <div class="fleet-column">${identity(boat)}</div>
          <div class="fleet-column">
            ${boat.sale ? salePanel(boat.sale) : ""}
            ${taskGroup("Próximos trabajos", "calendar-days", scheduled(boat))}
            ${taskGroup("Seguimiento", "clipboard-list", open)}
            ${taskGroup("Historial", "history", history)}
            ${sections}
          </div>
        </div>`;
    }

    function show(vessel) {
      slug = vessel;
      gallery.close();
      dialog.close();
      profile.replaceChildren();
      renderProfile();
    }

    function render() {
      renderSummary();
      renderProfile();
      onChange();
    }

    async function request(method, data) {
      const options = { method, cache: "no-store" };
      if (data) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
      }
      const response = await authorizedFetch(endpoint, options);
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) throw new Error(result?.error || "No se pudo consultar la flota.");
      return result;
    }

    async function load() {
      if (phase === "loading" || saving) return;
      const current = ++requestId;
      phase = "loading";
      message = "Consultando las fichas de administración…";
      render();
      try {
        const result = await request("GET");
        if (current !== requestId) return;
        boats = result.boats.map((boat) => ({ ...boat, slug: Engine.slugify(boat.name) }))
          .sort((a, b) => a.name.localeCompare(b.name, "es"));
        phase = "ready";
        message = "";
      } catch (error) {
        if (current !== requestId) return;
        phase = "error";
        message = "No se pudo actualizar la flota. Pulsa Actualizar para volver a intentarlo.";
      }
      render();
    }

    function reset() {
      requestId++;
      boats = [];
      phase = "idle";
      message = "";
      setSaving(false);
      editing = null;
      show("");
      form.reset();
      el("fleet-gallery-photo").removeAttribute("src");
      el("fleet-gallery-photo").alt = "";
      for (const field of ["fleet-gallery-caption", "fleet-gallery-note", "fleet-task-boat", "fleet-task-title", "fleet-task-detail"]) {
        el(field).textContent = "";
      }
      el("fleet-file").value = "";
      el("fleet-upload").disabled = true;
      el("fleet-section").hidden = true;
      el("fleet-grid").replaceChildren();
      renderSummary();
    }

    function openTask(id) {
      const boat = selected();
      const task = boat.tasks.find((item) => item.id === id);
      if (!task || task.stage === "record") return;
      editing = { id: boat.id, taskId: id, revision: boat.revision };
      el("fleet-task-boat").textContent = boat.name;
      el("fleet-task-title").textContent = task.title;
      el("fleet-task-detail").textContent = task.detail;
      el("fleet-task-error").textContent = "";
      for (const field of ["stage", "responsible", "dueDate", "note"]) {
        form.elements.namedItem(field).value = task[field] || "";
      }
      dialog.showModal();
    }

    function setSaving(value) {
      saving = value;
      for (const field of form.elements) field.disabled = value;
    }

    async function saveTask(event) {
      event.preventDefault();
      if (!editing || saving) return;
      const current = requestId;
      const change = { ...editing, update: Object.fromEntries(new FormData(form)) };
      const boat = selected();
      setSaving(true);
      el("fleet-task-error").textContent = "";
      try {
        const result = await request("PATCH", change);
        if (current !== requestId) return;
        boat.revision = result.revision;
        boat.tasks = boat.tasks.map((task) => task.id === result.task.id ? result.task : task);
        dialog.close();
        render();
        profile.querySelector(`[data-edit-task="${change.taskId}"]`)?.focus({ preventScroll: true });
        toast("Trabajo actualizado");
      } catch (error) {
        if (current === requestId) el("fleet-task-error").textContent = error.message;
      } finally {
        if (current === requestId) setSaving(false);
      }
    }

    function displayImage(index) {
      const boat = selected();
      const count = boat.photos.length;
      selectedImage = (index + count) % count;
      const image = boat.photos[selectedImage];
      el("fleet-gallery-photo").src = image.src;
      el("fleet-gallery-photo").alt = image.alt;
      el("fleet-gallery-caption").textContent = image.alt;
      el("fleet-gallery-note").textContent = boat.caption;
      el("fleet-gallery-index").textContent = `${selectedImage + 1} / ${count}`;
      gallery.querySelector(".fleet-gallery-nav").hidden = count < 2;
      if (!gallery.open) gallery.showModal();
    }

    async function importRegister() {
      const file = el("fleet-file").files[0];
      if (!file || saving || phase !== "ready" || boats.length) return;
      const current = requestId;
      saving = true;
      el("fleet-upload").disabled = true;
      const status = el("fleet-message");
      status.textContent = "Importando fichas…";
      try {
        if (file.size > 3400000) throw new Error("El archivo excede los 3,4 MB.");
        const data = JSON.parse(await file.text());
        if (current !== requestId) return;
        const result = await request("POST", { boats: data });
        if (current !== requestId) return;
        el("fleet-file").value = "";
        toast(`Fichas importadas · ${result.count}`);
      } catch (error) {
        if (current !== requestId) return;
        status.textContent = error instanceof SyntaxError ? "Elige un archivo JSON válido." : error.message;
        el("fleet-upload").disabled = false;
        return;
      } finally {
        if (current === requestId) saving = false;
      }
      await load();
    }

    form.elements.namedItem("stage").innerHTML = Object.entries(stages)
      .map(([key, label]) => `<option value="${key}">${label}</option>`).join("");
    form.addEventListener("submit", saveTask);
    dialog.addEventListener("cancel", (event) => { if (saving) event.preventDefault(); });
    profile.addEventListener("click", (event) => {
      const photoButton = event.target.closest("[data-photo]");
      if (photoButton) displayImage(Number(photoButton.dataset.photo));
      const edit = event.target.closest("[data-edit-task]");
      if (edit && phase !== "loading") openTask(edit.dataset.editTask);
    });
    gallery.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") displayImage(selectedImage - 1);
      if (event.key === "ArrowRight") displayImage(selectedImage + 1);
    });
    document.querySelectorAll("[data-fleet-step]").forEach((button) => {
      button.addEventListener("click", () => displayImage(selectedImage + Number(button.dataset.fleetStep)));
    });
    document.querySelectorAll("[data-fleet-close]").forEach((button) => {
      button.addEventListener("click", () => button.closest("dialog").close());
    });
    document.querySelectorAll("[data-fleet-refresh]").forEach((button) => button.addEventListener("click", load));
    el("fleet-file").addEventListener("change", () => { el("fleet-upload").disabled = !el("fleet-file").files.length; });
    el("fleet-upload").addEventListener("click", importRegister);
    return { load, reset, show, renderList, reminders, get count() { return boats.length; } };
  }

  root.CBDOperationsFleet = { create };
})(window);
