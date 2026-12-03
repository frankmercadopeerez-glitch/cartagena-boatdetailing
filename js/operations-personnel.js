(function (root) {
  "use strict";

  const Arl = root.CBDOperationsArl;
  const readFields = ["name", "role", "arl", "certificateOn", "coverageOn", "requestOn", "responsible", "marina", "access", "confirmedOn"];
  const endpoint = "/api/operaciones/personal";
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const displayDate = (value) => value ? String(value).split("-").reverse().join("/") : "Sin registrar";

  function card(worker, today) {
    const badge = Arl.attention(worker, today);
    const update = [worker.requestOn ? displayDate(worker.requestOn) : "Sin fecha", worker.responsible].filter(Boolean).join(" · ");
    const access = [worker.marina || "Sin definir", Arl.statusLabel[worker.access], worker.confirmedOn && displayDate(worker.confirmedOn)].filter(Boolean).join(" · ");
    const futureStart = worker.coverageOn > today ? '<small class="personnel-future-start">Inicio programado</small>' : "";
    return `<article class="personnel-card">
      <div class="personnel-card-header"><div><h3>${escape(worker.name)}</h3>${worker.role ? `<p class="personnel-role">${escape(worker.role)}</p>` : ""}</div><span class="personnel-badge" data-status="${badge.key}">${badge.label}</span></div>
      <dl class="personnel-details">
        <div class="personnel-wide"><dt>ARL</dt><dd>${escape(worker.arl || "Sin registrar")}</dd></div>
        <div><dt>Emisión del certificado</dt><dd>${escape(displayDate(worker.certificateOn))}</dd></div>
        <div class="personnel-coverage"><dt>Inicio de cobertura</dt><dd>${escape(displayDate(worker.coverageOn))}${futureStart}</dd></div>
        <div class="personnel-wide"><dt>Marina y resultado</dt><dd>${escape(access)}</dd></div>
        <div class="personnel-wide"><dt>Próxima actualización</dt><dd>${escape(update)}</dd></div>
      </dl>
      <button class="btn btn-secondary" type="button" data-edit-worker="${escape(worker.id)}" aria-label="Editar ficha de ${escape(worker.name)}">Editar ficha</button>
    </article>`;
  }

  function create({ authorizedFetch, refreshIcons }) {
    const el = (suffix) => document.getElementById(`personnel-${suffix}`);
    const view = document.getElementById("view-personnel");
    const form = el("form");
    const dialog = el("dialog");
    const input = (name) => form.elements.namedItem(name);
    let workers = [];
    let phase = "idle";
    let editing = null;
    let loading = null;
    let saving = null;
    let errorMessage = "";
    let notice = "";

    const formData = () => ({ ...Object.fromEntries(readFields.map((name) => [name, input(name).value])), archived: input("archived").checked });
    const setFormError = (message) => { el("form-error").textContent = message; };

    function render() {
      const ready = phase === "ready";
      view.setAttribute("aria-busy", String(phase === "loading"));
      el("add").disabled = !ready || Boolean(saving);
      el("refresh").disabled = phase === "loading" || Boolean(saving);
      el("metrics").hidden = !ready;
      const status = el("status");
      status.classList.toggle("is-error", phase === "error");
      if (!ready) {
        el("list").replaceChildren();
        status.textContent = phase === "loading" ? "Cargando las fichas de ARL…" : errorMessage;
        return;
      }
      const today = Arl.day();
      const active = workers.filter((worker) => !worker.archived);
      const confirmed = active.filter((worker) => Arl.attention(worker, today).key === "confirmed").length;
      el("count-active").textContent = active.length;
      el("count-attention").textContent = active.length - confirmed;
      el("count-confirmed").textContent = confirmed;
      const query = Arl.searchKey(el("search").value);
      const filter = el("filter").value;
      const results = workers
        .filter((worker) => {
          if (filter === "archived" ? !worker.archived : worker.archived) return false;
          if (filter === "attention" && Arl.attention(worker, today).key === "confirmed") return false;
          return Arl.searchKey([worker.name, worker.role, worker.arl, worker.marina, worker.responsible].join(" ")).includes(query);
        })
        .sort((a, b) => Arl.attention(a, today).rank - Arl.attention(b, today).rank
          || String(a.requestOn || "9999").localeCompare(String(b.requestOn || "9999"))
          || a.name.localeCompare(b.name, "es"));
      status.textContent = notice || (results.length ? `${results.length} ${results.length === 1 ? "ficha visible" : "fichas visibles"}`
        : !query && !workers.length ? "Todavía no hay fichas. Agrega un trabajador para empezar."
        : "No hay fichas con este filtro.");
      el("list").innerHTML = results.map((worker) => card(worker, today)).join("");
    }

    async function request(options = {}) {
      const response = await authorizedFetch(endpoint, { ...options, cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "No se pudo conectar al control de ARL.");
      return payload;
    }

    async function refresh() {
      if (saving) return;
      loading?.abort();
      const operation = new AbortController();
      loading = operation;
      phase = "loading";
      errorMessage = notice = "";
      render();
      try {
        const payload = await request({ signal: operation.signal });
        if (!Array.isArray(payload.workers)) throw new Error("La respuesta del control de ARL no es válida.");
        if (loading !== operation) return;
        workers = payload.workers;
        phase = "ready";
      } catch (cause) {
        if (loading !== operation) return;
        workers = [];
        phase = "error";
        errorMessage = cause instanceof TypeError ? "No se pudo conectar. Revisa la conexión y actualiza la lista." : cause.message;
      } finally {
        if (loading === operation) {
          loading = null;
          render();
        }
      }
    }

    function toggleConfirmation() {
      const needsReview = Arl.needsNewConfirmation(editing, formData());
      if (needsReview) input("access").value = "pending";
      el("confirmation-reset").hidden = !needsReview;
      input("access").disabled = needsReview || Boolean(saving);
      const show = !needsReview && input("access").value !== "pending";
      el("confirmed-wrap").hidden = !show;
      input("confirmedOn").disabled = !show || Boolean(saving);
      input("confirmedOn").required = show;
      input("marina").required = show;
      if (!show) input("confirmedOn").value = "";
    }

    function openDialog(worker = null) {
      if (phase !== "ready" || saving) return;
      editing = worker;
      el("dialog-title").textContent = worker ? "Editar ficha de ARL" : "Agregar trabajador";
      form.reset();
      if (worker) readFields.forEach((field) => { input(field).value = worker[field] ?? (field === "access" ? "pending" : ""); });
      input("archived").checked = worker?.archived || false;
      el("archive-wrap").hidden = !worker;
      input("certificateOn").max = input("confirmedOn").max = Arl.day();
      setFormError("");
      toggleConfirmation();
      dialog.showModal();
      input("name").focus();
      refreshIcons();
    }

    function setSaving(busy) {
      [...readFields, "archived"].forEach((field) => { input(field).disabled = busy; });
      ["close", "cancel", "save"].forEach((button) => { el(button).disabled = busy; });
      el("save").textContent = busy ? "Guardando…" : "Guardar ficha";
      if (!busy) toggleConfirmation();
    }

    async function save(event) {
      event.preventDefault();
      if (saving) return;
      const { worker, error } = Arl.validate(formData());
      if (error) return setFormError(error);
      const snapshot = editing;
      const operation = new AbortController();
      saving = operation;
      setFormError("");
      setSaving(true);
      try {
        const payload = await request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: snapshot?.id || "", revision: snapshot?.revision || "", worker }), signal: operation.signal });
        if (saving !== operation) return;
        if (!payload.worker?.id) throw new Error("No se pudo comprobar el guardado. Actualiza la lista antes de reintentar.");
        workers = [...workers.filter((item) => item.id !== payload.worker.id), payload.worker];
        el("filter").value = payload.worker.archived ? "archived" : "active";
        el("search").value = "";
        notice = payload.worker.archived ? "Ficha archivada. Sigue disponible en Archivados." : "Ficha guardada.";
        dialog.close();
      } catch (cause) {
        if (saving === operation) setFormError(cause instanceof TypeError ? "No se pudo comprobar el guardado. Actualiza la lista antes de reintentar." : cause.message);
      } finally {
        if (saving === operation) {
          saving = null;
          setSaving(false);
          render();
        }
      }
    }

    function reset() {
      loading?.abort();
      saving?.abort();
      loading = saving = editing = null;
      workers = [];
      phase = "idle";
      errorMessage = notice = "";
      if (dialog.open) dialog.close();
      form.reset();
      setFormError("");
      setSaving(false);
      el("search").value = "";
      el("filter").value = "active";
      render();
    }

    el("add").addEventListener("click", () => openDialog());
    el("refresh").addEventListener("click", refresh);
    el("search").addEventListener("input", () => { notice = ""; render(); });
    el("filter").addEventListener("change", () => { notice = ""; render(); });
    el("list").addEventListener("click", (event) => {
      const trigger = event.target.closest("[data-edit-worker]");
      if (trigger) openDialog(workers.find((worker) => worker.id === trigger.dataset.editWorker));
    });
    ["close", "cancel"].forEach((button) => el(button).addEventListener("click", () => dialog.close()));
    dialog.addEventListener("cancel", (event) => { if (saving) event.preventDefault(); });
    dialog.addEventListener("close", () => {
      if (dialog.open) return;
      editing = null;
      form.reset();
      setFormError("");
    });
    input("access").addEventListener("change", toggleConfirmation);
    ["arl", "certificateOn", "marina"].forEach((field) => {
      function clearConfirmation() {
        if (field !== "marina" && editing && Arl.certificateChanged(editing, formData()) && input("coverageOn").value === editing.coverageOn) {
          input("coverageOn").value = "";
        }
        input("access").value = "pending";
        toggleConfirmation();
      }
      input(field).addEventListener("input", clearConfirmation);
      input(field).addEventListener("change", clearConfirmation);
    });
    form.addEventListener("submit", save);
    return { open: refresh, reset };
  }

  root.CBDOperationsPersonnel = { create };
})(window);
