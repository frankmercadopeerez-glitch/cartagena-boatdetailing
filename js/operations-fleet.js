(function (root) {
  "use strict";

  const Engine = root.CBDOperationsEngine;
  const stages = {
    pending: "Pendiente",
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

  // Re-encode at the device so the upload carries no camera location or EXIF data.
  function jpeg(image, longestSide, maxLength) {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, longestSide / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    while (canvas.width && canvas.height) {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL("image/jpeg", 0.84);
      if (src.startsWith("data:image/jpeg;") && src.length <= maxLength) return src;
      canvas.width = Math.floor(canvas.width * 0.8);
      canvas.height = Math.floor(canvas.height * 0.8);
    }
    throw new Error("No se pudo preparar la foto.");
  }

  async function preparePhoto(file) {
    const url = URL.createObjectURL(file);
    try {
      if (file.type === "image/svg+xml") throw new Error();
      const image = new Image();
      image.src = url;
      await image.decode();
      return { src: jpeg(image, 1600, 500000), thumb: jpeg(image, 288, 24000) };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function create({ authorizedFetch, escapeHtml: escape, formatDate, formatMoney, refreshIcons, searchKey, toast, onChange }) {
    const profile = el("vessel-profile");
    const gallery = el("fleet-gallery");
    const dialog = el("fleet-task-dialog");
    const form = el("fleet-task-form");
    const ownerDialog = el("fleet-owners");
    const ownerForm = el("fleet-owner-form");
    let boats = [];
    let slug = "";
    let phase = "idle";
    let message = "";
    let selectedImage = 0;
    let editing = null;
    let requestId = 0;
    let saving = false;
    let tab = "overview";
    let jobFilter = "";
    let entries = [];
    let cursor = "";
    let logRequest = 0;
    let galleryImages = [];
    let imageRequest = 0;
    let attachments = [];
    let preparing = false;
    const field = (name) => form.elements.namedItem(name);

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
      if (boat.soldOn) return `Vendido · ${shortDate(boat.soldOn)}`;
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
          <span><strong>${escape(boat.name)}${boat.soldOn ? ' <small>Vendido</small>' : boat.sale ? ' <small>En venta</small>' : ""}</strong>
          <span>${escape(highlight(boat))}</span></span>
          <i data-lucide="chevron-right"></i>
        </a>`).join("");
    }

    function boatCard(boat) {
      const upcoming = scheduled(boat);
      const sale = boat.soldOn ? `<p>Venta · ${escape(shortDate(boat.soldOn))}</p>` : boat.sale ? `<p class="fleet-sale-price">${escape(formatMoney(boat.sale.price))} COP <small>Precio sugerido</small></p><p>${escape(boat.sale.scope)}</p>` : "";
      const details = sale + upcoming.slice(0, 2).map((task) => `<p class="fleet-list-date"><time datetime="${task.dueDate}">${escape(shortDate(task.dueDate))}</time>${escape(task.title)}</p>`).join("");
      return `<a class="fleet-card" href="${link(boat)}">
        <div class="fleet-image">${photo(boat)}
          <span class="fleet-caption">${boat.illustration ? "Referencia del modelo" : "Foto de archivo"}</span>
        </div>
        <div class="fleet-copy">
          <div class="fleet-card-title"><h3>${escape(boat.name)}</h3>
            ${boat.soldOn ? '<span class="fleet-badge">Vendido</span>' : boat.sale ? '<span class="fleet-badge is-sale">En venta</span>' : ""}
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
        const values = [boat.name, ...(boat.aliases || []), boat.model, boat.manager, boat.soldOn && "vendido", boat.sale && "en venta",
          ...boat.tasks.flatMap((task) => [task.title, task.detail, task.responsible, task.note]),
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
          <button type="button" class="fleet-owner-btn" data-edit-owners>
            <span><small>Propietarios · Privado</small>${escape(boat.owners || "Agregar propietarios")}</span><i data-lucide="pencil"></i>
          </button>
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
      const historic = task.recordedOn && !task.lastEventOn && !dated;
      const status = task.stage === "record" ? "" : `<span class="fleet-status" data-stage="${task.stage}">${escape(stages[task.stage])}</span>`;
      const date = task.dateUnknown ? "" : task.completedOn || task.dueDate || (historic && task.recordedOn);
      const datePrefix = !task.completedOn && task.stage === "done" && task.dueDate ? "Fecha prevista · " : "";
      const dateLabel = date ? `<time datetime="${escape(date)}">${datePrefix}${escape(longDate(date))}</time>` : "";
      const edit = task.stage === "record" ? "" : `<button type="button" class="icon-button" data-edit-task="${task.id}" aria-label="Editar ${escape(task.title)}"><i data-lucide="pencil"></i></button>`;
      return `<article class="fleet-task${dated ? " is-dated" : ""}${historic ? " is-history" : ""}">
        <div class="fleet-task-body">
          <div class="fleet-task-meta">${dateLabel}${status}${task.dateUnknown ? '<span class="fleet-status">Fecha por confirmar</span>' : ""}</div>
          <h3>${escape(task.title)}</h3>
          ${task.detail ? `<p>${escape(task.detail)}</p>` : ""}
          ${task.responsible ? `<p class="fleet-assignee">Responsable · ${escape(task.responsible)}</p>` : ""}
          ${task.note ? `<p class="fleet-note">${escape(task.note)}</p>` : ""}
          ${task.updatedAt ? `<p class="fleet-updated">Actualizado el ${escape(longDate(Engine.operationsDay(new Date(task.updatedAt))))}</p>` : ""}
          ${task.lastEventOn ? `<button type="button" class="text-button fleet-job-link" data-job-log="${task.id}">Ver historial <i data-lucide="arrow-up-right"></i></button>` : ""}
        </div>${edit}
      </article>`;
    }

    function washes(boat) {
      const { cutoff, dates } = boat.washes || { dates: [] };
      if (!cutoff && !dates.length) return "";
      return `<section class="fleet-panel fleet-panel-inner fleet-washes">
        <h2><i data-lucide="droplets"></i>Control de lavados</h2>
        <div><strong>${dates.length}</strong><span>${cutoff ? "Desde el último cobro" : "Lavados registrados"}
          <b>${cutoff ? escape(longDate(cutoff)) : "Sin cobro registrado"}</b></span></div>
        ${dates.length ? `<p>${dates.map(shortDate).map(escape).join(" · ")}</p>` : ""}
        <small>Se cuentan los lavados completados después de la última cuenta de lavados.</small>
      </section>`;
    }

    function taskGroup(title, icon, tasks) {
      if (!tasks.length) return "";
      return `<section class="fleet-panel fleet-panel-inner fleet-tasks">
        <h2><i data-lucide="${icon}"></i>${title}</h2>${tasks.map(taskRow).join("")}</section>`;
    }

    function entryLabel(entry) {
      if (entry.category === "billing") return "Cuenta de lavados · Privada";
      if (entry.category === "sale") return "Venta · Privada";
      if (entry.dateUnknown) return "Cierre registrado · Fecha de realización por confirmar";
      if (entry.kind === "photos") return "Fotos";
      if (entry.kind === "prior") return "Antecedente";
      if (entry.stage === "done" && entry.previous?.stage !== "done") return "Trabajo completado";
      if (entry.previous?.stage === "done" && entry.stage !== "done") return "Trabajo reabierto";
      return entry.kind === "create" ? "Nuevo trabajo" : "Avance registrado";
    }

    function changes(entry) {
      const before = entry.previous;
      if (!before) return "";
      const rows = [
        ["Estado", stages[before.stage], stages[entry.stage]],
        ["Fecha prevista", before.dueDate && shortDate(before.dueDate), entry.dueDate && shortDate(entry.dueDate)],
        ["Responsable", before.responsible, entry.responsible],
        ["Nombre", before.title, entry.title],
        ["Descripción", before.detail, entry.detail],
      ].filter(([, old, current]) => (old || "") !== (current || ""));
      if (!rows.length && !before.note) return "";
      const lines = rows.map(([label, old, current]) =>
        `<p><strong>${label}</strong> · ${escape(old || "Sin asignar")} → ${escape(current || "Sin asignar")}</p>`).join("");
      return `<details class="fleet-changes"><summary>Ver cambios</summary>${lines}
        ${before.note ? `<p><strong>Nota anterior</strong> · ${escape(before.note)}</p>` : ""}
      </details>`;
    }

    function logItem(entry) {
      const task = selected().tasks.find((item) => item.id === entry.taskId);
      const canEdit = task && task.stage !== "record" && tab === "history";
      const details = [stages[entry.stage], entry.responsible, entry.dueDate && `Previsto para el ${shortDate(entry.dueDate)}`].filter(Boolean);
      const pictures = entry.photos.map((picture, index) =>
        `<button type="button" data-log-photo="${picture.id}" aria-label="Ampliar foto ${index + 1} de ${escape(entry.title)}"><img loading="lazy" src="${escape(picture.thumb)}" alt="" /></button>`).join("");
      return `<article class="fleet-log-item">
        <div class="fleet-log-head">
          <div><time datetime="${escape(entry.eventOn)}">${escape(longDate(entry.eventOn))}</time>
            <span class="fleet-log-kind">${entryLabel(entry)}</span>
            <h3>${escape(entry.title)}</h3>
          </div>
          ${canEdit ? `<button class="icon-button" type="button" data-edit-task="${task.id}" aria-label="Actualizar trabajo ${escape(task.title)}"><i data-lucide="pencil"></i></button>` : ""}
        </div>
        ${details.length ? `<p class="fleet-log-meta">${escape(details.join(" · "))}</p>` : ""}
        ${entry.detail && (entry.kind !== "edit" || entry.detail !== entry.previous?.detail) ? `<p>${escape(entry.detail)}</p>` : ""}
        ${entry.note ? `<p class="fleet-log-note">${escape(entry.note)}</p>` : ""}
        ${pictures ? `<div class="fleet-log-images">${pictures}</div>` : ""}
        ${tab === "history" ? changes(entry) : ""}
      </article>`;
    }

    function jobOptions(boat) {
      return boat.tasks.filter((task) => task.stage !== "record")
        .sort((a, b) => a.title.localeCompare(b.title, "es"))
        .map((task) => `<option value="${task.id}">${escape(task.title)} · ${escape(stages[task.stage])}</option>`).join("");
    }

    function openLog(boat) {
      entries = [];
      cursor = "";
      const galleryMode = tab === "photos";
      const archived = boat.sections.filter((section) => /^historial\b/i.test(section.title));
      const options = jobOptions(boat);
      profile.innerHTML = `<section class="fleet-panel fleet-panel-inner fleet-log ${galleryMode ? "is-album" : ""}">
        <div class="fleet-log-tools">
          <h2><i data-lucide="${galleryMode ? "images" : "history"}"></i>${galleryMode ? "Fotos del bote" : "Historial de trabajos"}</h2>
          ${options ? `<select id="fleet-job-filter" aria-label="Filtrar por trabajo"><option value="">Todos los trabajos</option>${options}</select>` : ""}
        </div>
        <div id="fleet-entries"></div>
        <p id="fleet-log-status" role="status"></p>
        <button type="button" class="btn btn-secondary" id="fleet-more" hidden>Ver más</button>
        ${jobFilter ? "" : galleryMode ? `<div class="fleet-archive"><h3>Archivo de la ficha</h3>
          <div class="fleet-log-images">${boat.photos.map((image, index) => `<button type="button" data-photo="${index}" aria-label="Ampliar ${escape(image.alt)}">${photo(boat, index)}</button>`).join("")}</div>
          <p>${escape(boat.caption)}</p></div>` : archived.map((section) => `
          <div class="fleet-archive"><h3>${escape(section.title)}</h3>${detailList(section.items)}</div>`).join("")}
      </section>`;
      const filter = el("fleet-job-filter");
      if (filter) {
        filter.value = jobFilter;
        filter.addEventListener("change", () => {
          jobFilter = filter.value;
          renderProfile();
          refreshIcons();
          el("fleet-job-filter")?.focus({ preventScroll: true });
        });
      }
      el("fleet-more").addEventListener("click", loadEntries);
      loadEntries();
    }

    async function loadEntries() {
      const token = ++logRequest;
      const boat = selected();
      const galleryMode = tab === "photos";
      const more = el("fleet-more");
      const status = el("fleet-log-status");
      more.hidden = true;
      status.textContent = "Cargando…";
      try {
        const page = await request("GET", null, { boat: boat.id, cursor, gallery: galleryMode ? "1" : "0", job: jobFilter });
        if (token !== logRequest) return;
        entries.push(...page.entries);
        cursor = page.cursor;
        const prior = galleryMode ? [] : boat.tasks.filter((task) => (!jobFilter || jobFilter === task.id) && (task.recordedOn
          || (task.stage === "done" && !task.lastEventOn && (task.completedOn || task.updatedAt))))
          .map((task) => ({
            ...(task.initialRecord || task), kind: "prior", taskId: task.id, photos: [], createdAt: "",
            eventOn: task.recordedOn || task.completedOn || Engine.operationsDay(new Date(task.updatedAt)),
            dueDate: "",
          })).filter((item) => !cursor || item.eventOn > cursor.slice(0, 10));
        const timeline = [...entries, ...prior].sort((a, b) =>
          b.eventOn.localeCompare(a.eventOn) || b.createdAt.localeCompare(a.createdAt));
        el("fleet-entries").innerHTML = timeline.map(logItem).join("");
        status.textContent = timeline.length ? "" : galleryMode ? "Aún no hay fotos nuevas."
          : jobFilter ? "Este trabajo aún no tiene avances registrados." : "Aquí aparecerán los trabajos y avances que registres.";
        more.textContent = "Ver más";
        more.hidden = !cursor;
        refreshIcons();
      } catch (error) {
        if (token !== logRequest) return;
        status.textContent = "No se pudo cargar el historial del bote.";
        more.textContent = "Volver a intentar";
        more.hidden = false;
      }
    }

    function renderProfile() {
      if (!slug) return;
      logRequest++;
      const boat = selected();
      el("fleet-actions").hidden = !boat;
      if (boat) el("fleet-display").href = `/botes.html#${boat.slug}`;
      el("fleet-tabs").hidden = !boat;
      el("fleet-tabs").querySelectorAll("button").forEach((button) => {
        button.setAttribute("aria-pressed", String(button.dataset.fleetTab === tab));
      });
      el("fleet-new-task").disabled = el("fleet-new-photos").disabled = phase === "loading" || saving;
      el("view-title").textContent = boat?.name || "Ficha del bote";
      if (!boat) {
        profile.innerHTML = `<p class="fleet-message" role="status">${escape(message || "No se encontró esta embarcación.")}</p>`;
        return;
      }
      if (tab !== "overview") {
        openLog(boat);
        return;
      }
      const open = boat.tasks.filter((task) => !task.dueDate && (!task.recordedOn || task.lastEventOn) && task.stage !== "done");
      const closed = boat.tasks.filter((task) => task.stage === "done")
        .sort((a, b) => (b.completedOn || "").localeCompare(a.completedOn || ""));
      const history = boat.tasks.filter((task) => task.recordedOn && !task.lastEventOn && !task.dueDate && task.stage !== "done");
      const sections = boat.sections.map((section, index) => `
        <details class="fleet-panel fleet-details" ${!index ? "open" : ""}>
          <summary>${escape(section.title)}<i data-lucide="chevron-down"></i></summary>
          ${detailList(section.items)}
        </details>`).join("");
      profile.innerHTML = `<p class="fleet-message" role="status">${escape(message)}</p>
        <div class="fleet-layout">
          <div class="fleet-column">${identity(boat)}</div>
          <div class="fleet-column">
            ${washes(boat)}
            ${boat.soldOn ? `<div class="fleet-panel fleet-panel-inner fleet-card-title"><strong>Vendido</strong><time datetime="${escape(boat.soldOn)}">${escape(shortDate(boat.soldOn))}</time></div>` : boat.sale ? salePanel(boat.sale) : ""}
            ${taskGroup("Próximos trabajos", "calendar-days", scheduled(boat))}
            ${taskGroup("Pendientes y seguimiento", "clipboard-list", open)}
            ${taskGroup("Completados", "circle-check", closed)}
            ${taskGroup("Antecedentes", "history", history)}
            ${sections}
          </div>
        </div>`;
    }

    function show(vessel) {
      logRequest++;
      imageRequest++;
      entries = [];
      galleryImages = [];
      tab = "overview";
      jobFilter = "";
      slug = vessel;
      gallery.close();
      ownerDialog.close();
      dialog.close();
      profile.replaceChildren();
      renderProfile();
    }

    function render() {
      renderSummary();
      renderProfile();
      onChange();
    }

    async function request(method, data, query) {
      const options = { method, cache: "no-store" };
      if (data) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
      }
      const url = query ? `${endpoint}?${new URLSearchParams(query)}` : endpoint;
      const response = await authorizedFetch(url, options).catch(() => {
        throw new Error("No se pudo conectar con el portal. Revisa la conexión y vuelve a intentarlo.");
      });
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
      for (const field of ["fleet-gallery-caption", "fleet-gallery-note", "fleet-task-boat", "fleet-task-title", "fleet-last-note"]) {
        el(field).textContent = "";
      }
      el("fleet-file").value = "";
      el("fleet-upload").disabled = true;
      el("fleet-section").hidden = true;
      el("fleet-grid").replaceChildren();
      renderSummary();
    }

    function updateDateLabel() {
      const done = editing?.kind !== "photos" && field("stage").value === "done";
      const billing = field("category").value === "billing";
      const allowUnknown = done && !billing && !["wash", "sale"].includes(field("category").value);
      el("fleet-date-unknown").hidden = !allowUnknown;
      if (!allowUnknown) field("dateUnknown").checked = false;
      el("fleet-event-date").querySelector("span").textContent = done && !field("dateUnknown").checked
        ? (billing ? "Fecha del cobro" : "Fecha de realización") : "Fecha del registro";
      const completed = selected()?.tasks.find((task) => task.id === editing?.taskId)?.completedOn;
      if (completed && !done && field("eventOn").value === completed) field("eventOn").value = Engine.operationsDay();
    }

    function openTask(id, photosOnly = false) {
      const boat = selected();
      const task = boat?.tasks.find((item) => item.id === id);
      if (!boat || saving || phase === "loading" || (id && (!task || task.stage === "record"))) return;
      const kind = photosOnly ? "photos" : task ? "edit" : "create";
      editing = { kind, id: boat.id, taskId: id || "", revision: task?.revision || boat.revision, operationId: crypto.randomUUID() };
      form.reset();
      form.dataset.mode = kind;
      el("fleet-task-boat").textContent = boat.name;
      el("fleet-task-title").textContent = photosOnly ? "Subir fotos" : task ? "Actualizar trabajo" : "Nuevo trabajo";
      el("fleet-save").textContent = photosOnly ? "Guardar fotos" : task ? "Guardar avance" : "Guardar trabajo";
      el("fleet-task-error").textContent = "";
      el("fleet-work-fields").hidden = photosOnly;
      el("fleet-related-work").hidden = !photosOnly;
      el("fleet-last-note").hidden = !task?.note;
      el("fleet-last-note").textContent = task?.note ? `Último avance · ${task.note}` : "";
      el("fleet-note-label").textContent = photosOnly ? "Nota de las fotos" : "Avance o resultado";
      field("title").required = !photosOnly;
      for (const name of ["title", "detail", "responsible", "dueDate"]) field(name).value = task?.[name] || "";
      field("stage").value = task?.stage || "pending";
      field("category").value = task?.category || "general";
      field("dateUnknown").checked = Boolean(task?.dateUnknown);
      field("eventOn").max = Engine.operationsDay();
      field("eventOn").value = task?.completedOn || Engine.operationsDay();
      field("taskId").innerHTML = '<option value="">Solo al bote</option>' + jobOptions(boat);
      if (photosOnly) field("taskId").value = jobFilter;
      attachments = [];
      editing.dirty = false;
      updateDateLabel();
      renderAttachments();
      dialog.showModal();
      form.scrollTop = 0;
    }

    function renderAttachments() {
      el("fleet-photo-preview").innerHTML = attachments.map((photo, index) => `
        <button type="button" data-remove-photo="${index}" aria-label="Quitar foto ${index + 1}" ${preparing || saving ? "disabled" : ""}>
          <img src="${photo.thumb}" alt="" /><span>×</span>
        </button>`).join("");
      el("fleet-photo-status").textContent = preparing ? "Preparando fotos…" : attachments.length
        ? `${attachments.length} de 6 fotos seleccionadas` : "Hasta 6 fotos por registro · Se guardan optimizadas";
      el("fleet-photo-files").disabled = preparing || saving || attachments.length === 6;
      el("fleet-save").disabled = preparing || saving;
    }

    async function selectPhotos() {
      const input = el("fleet-photo-files");
      const files = Array.from(input.files);
      input.value = "";
      if (!files.length || !editing || saving || preparing) return;
      const draft = editing;
      const error = el("fleet-task-error");
      error.textContent = "";
      if (attachments.length + files.length > 6) {
        error.textContent = "Selecciona hasta seis fotos. Puedes añadir más en otro registro.";
        return;
      }
      preparing = true;
      renderAttachments();
      const failed = [];
      for (const file of files) {
        try {
          const photo = await preparePhoto(file);
          if (draft !== editing) return;
          attachments.push(photo);
        } catch {
          if (draft !== editing) return;
          failed.push(file.name);
        }
      }
      preparing = false;
      if (failed.length) error.textContent = `No se pudo leer ${failed.join(", ")}. Usa JPG, PNG o una foto compatible con este navegador.`;
      renderAttachments();
    }

    function hasDraft() {
      return Boolean(editing && (editing.dirty || attachments.length || preparing || saving));
    }

    function showError(message) {
      const error = el("fleet-task-error");
      error.textContent = message;
      error.scrollIntoView({ block: "nearest" });
    }

    function closeEditor() {
      if (saving) return;
      if (!hasDraft() || root.confirm("¿Descartar los cambios sin guardar?")) dialog.close();
    }

    function clearEditor() {
      editing = null;
      attachments = [];
      preparing = false;
      form.reset();
      el("fleet-photo-preview").replaceChildren();
      el("fleet-last-note").textContent = "";
      field("taskId").replaceChildren();
    }

    function setSaving(value) {
      saving = value;
      for (const control of form.elements) control.disabled = value;
      if (editing) renderAttachments();
    }

    async function saveTask(event) {
      event.preventDefault();
      if (!editing || saving || preparing) return;
      const current = requestId;
      const boat = selected();
      const { kind } = editing;
      const feedback = el("fleet-task-error");
      if (kind === "photos" && !attachments.length) {
        showError("Selecciona al menos una foto.");
        return;
      }
      if (kind !== "photos" && !field("title").value.trim()) {
        feedback.textContent = "Escribe el nombre del trabajo.";
        field("title").focus();
        return;
      }
      const update = { note: field("note").value.trim() };
      if (kind !== "photos") {
        for (const name of ["title", "detail", "stage", "dueDate", "responsible", "category"]) update[name] = field(name).value.trim();
        update.dateUnknown = field("dateUnknown").checked;
      }
      if (kind === "edit" && !attachments.length && !update.note) {
        const original = boat.tasks.find((task) => task.id === editing.taskId);
        const changed = ["title", "detail", "stage", "dueDate", "responsible", "category"].some((key) => update[key] !== (original[key] || ""))
          || Boolean(original.dateUnknown) !== update.dateUnknown;
        if (!changed && (update.stage !== "done" || field("eventOn").value === original.completedOn)) {
          showError("Escribe un avance, cambia algún dato o añade una foto.");
          return;
        }
      }
      const change = {
        ...editing, update, photos: attachments, eventOn: field("eventOn").value,
        taskId: kind === "photos" ? field("taskId").value : editing.taskId,
      };
      setSaving(true);
      feedback.textContent = "";
      const saveLabel = el("fleet-save").textContent;
      el("fleet-save").textContent = attachments.length ? "Subiendo fotos…" : "Guardando…";
      try {
        const result = await request(kind === "edit" ? "PATCH" : "POST", change);
        if (current !== requestId) return;
        setSaving(false);
        dialog.close();
        if (boat === selected()) {
          if (kind === "photos") {
            tab = "photos";
            if (jobFilter !== change.taskId) jobFilter = "";
          } else if (kind === "create") {
            jobFilter = "";
            tab = result.task.stage === "done" ? "history" : "overview";
          }
        }
        const counted = (task) => ["wash", "billing", "sale"].includes(task?.category);
        if (result.replayed || counted(update) || (kind === "edit" && counted(boat.tasks.find((task) => task.id === change.taskId)))) {
          await load();
        } else {
          if (kind === "edit" && !result.task.revision) boat.revision = result.revision;
          if (kind === "create") boat.tasks.unshift(result.task);
          if (kind === "edit") boat.tasks = boat.tasks.map((task) => task.id === result.task.id ? result.task : task);
          render();
        }
        if (kind === "create" && tab === "overview") {
          profile.querySelector(`[data-edit-task="${result.task.id}"]`)?.closest("article")?.scrollIntoView({ block: "center" });
        }
        toast(kind === "photos" ? "Fotos guardadas" : kind === "create" ? "Trabajo registrado" : "Avance guardado en el historial");
      } catch (error) {
        if (current === requestId) showError(error.message);
      } finally {
        if (current === requestId) {
          el("fleet-save").textContent = saveLabel;
          setSaving(false);
        }
      }
    }

    async function displayImage(index) {
      const current = ++imageRequest;
      const count = galleryImages.length;
      selectedImage = (index + count) % count;
      const image = galleryImages[selectedImage];
      const full = el("fleet-gallery-photo");
      const status = el("fleet-image-status");
      full.src = image.src || image.thumb;
      full.alt = image.alt;
      el("fleet-gallery-caption").textContent = image.alt;
      el("fleet-gallery-note").textContent = image.caption;
      el("fleet-gallery-index").textContent = `${selectedImage + 1} / ${count}`;
      gallery.querySelector(".fleet-gallery-nav").hidden = count < 2;
      if (!gallery.open) gallery.showModal();
      status.textContent = "";
      if (image.src) return;
      status.textContent = "Cargando foto…";
      try {
        const result = await request("GET", null, { boat: selected().id, photo: image.id });
        if (current !== imageRequest) return;
        full.src = image.src = result.src;
        status.textContent = "";
      } catch {
        if (current === imageRequest) status.textContent = "Solo se pudo cargar la miniatura. Vuelve a abrir la foto para intentar de nuevo.";
      }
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

    field("stage").innerHTML = Object.entries(stages)
      .map(([key, label]) => `<option value="${key}">${label}</option>`).join("");
    field("stage").addEventListener("change", updateDateLabel);
    field("category").addEventListener("change", updateDateLabel);
    field("dateUnknown").addEventListener("change", updateDateLabel);
    el("owner-cancel").addEventListener("click", () => ownerDialog.close());
    ownerDialog.addEventListener("close", () => ownerForm.reset());
    ownerForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const boat = selected();
      if (!boat || saving) return;
      const owners = ownerForm.elements.owners.value.trim();
      saving = true;
      for (const control of ownerForm.elements) control.disabled = true;
      try {
        const result = await request("PATCH", { kind: "owners", id: boat.id, revision: boat.revision, owners });
        Object.assign(boat, result);
        ownerDialog.close();
        toast("Propietarios actualizados");
      } catch (error) {
        el("owner-error").textContent = error.message;
      } finally {
        saving = false;
        for (const control of ownerForm.elements) control.disabled = false;
        if (boat === selected()) render();
      }
    });
    el("fleet-new-task").addEventListener("click", () => openTask());
    el("fleet-new-photos").addEventListener("click", () => openTask("", true));
    el("fleet-tabs").addEventListener("click", (event) => {
      const button = event.target.closest("[data-fleet-tab]");
      if (!button || tab === button.dataset.fleetTab) return;
      tab = button.dataset.fleetTab;
      if (tab === "overview") jobFilter = "";
      renderProfile();
      refreshIcons();
    });
    el("fleet-photo-files").addEventListener("change", selectPhotos);
    el("fleet-photo-preview").addEventListener("click", (event) => {
      const button = event.target.closest("[data-remove-photo]");
      if (!button || preparing || saving) return;
      attachments.splice(Number(button.dataset.removePhoto), 1);
      renderAttachments();
    });
    form.addEventListener("input", () => { if (editing) editing.dirty = true; });
    form.addEventListener("submit", saveTask);
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); closeEditor(); });
    dialog.addEventListener("close", () => { if (!dialog.open) clearEditor(); });
    profile.addEventListener("click", (event) => {
      if (event.target.closest("[data-edit-owners]")) {
        el("owner-error").textContent = "";
        ownerForm.elements.owners.value = selected().owners || "";
        ownerDialog.showModal();
        return;
      }
      const job = event.target.closest("[data-job-log]");
      if (job) {
        tab = "history";
        jobFilter = job.dataset.jobLog;
        renderProfile();
        refreshIcons();
        root.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      const photoButton = event.target.closest("[data-photo]");
      if (photoButton) {
        const boat = selected();
        galleryImages = boat.photos.map((photo) => ({ ...photo, caption: boat.caption }));
        displayImage(Number(photoButton.dataset.photo));
      }
      const preview = event.target.closest("[data-log-photo]");
      if (preview) {
        galleryImages = entries.flatMap((entry) => entry.photos.map((photo) => ({
          ...photo, alt: entry.title, caption: [longDate(entry.eventOn), entry.note].filter(Boolean).join(" · "),
        })));
        displayImage(galleryImages.findIndex((picture) => picture.id === preview.dataset.logPhoto));
      }
      const edit = event.target.closest("[data-edit-task]");
      if (edit && phase !== "loading") openTask(edit.dataset.editTask);
    });
    gallery.addEventListener("close", () => {
      if (gallery.open) return;
      imageRequest++;
      galleryImages = [];
      el("fleet-gallery-photo").removeAttribute("src");
    });
    gallery.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") displayImage(selectedImage - 1);
      if (event.key === "ArrowRight") displayImage(selectedImage + 1);
    });
    document.querySelectorAll("[data-fleet-step]").forEach((button) => {
      button.addEventListener("click", () => displayImage(selectedImage + Number(button.dataset.fleetStep)));
    });
    document.querySelectorAll("[data-fleet-close]").forEach((button) => {
      button.addEventListener("click", () => button.closest("dialog") === dialog ? closeEditor() : gallery.close());
    });
    document.querySelectorAll("[data-fleet-refresh]").forEach((button) => button.addEventListener("click", load));
    el("fleet-file").addEventListener("change", () => { el("fleet-upload").disabled = !el("fleet-file").files.length; });
    el("fleet-upload").addEventListener("click", importRegister);
    return {
      load, reset, show, renderList, reminders, hasDraft,
      get currentRoute() { return slug ? `#administrados/${slug}` : ""; },
      get count() { return boats.length; },
    };
  }

  root.CBDOperationsFleet = { create };
})(window);
