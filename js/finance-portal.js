// A read-only view of the shared ledger. All writes go through the existing forms.
const financePortal = (() => {
  const el = (id) => document.getElementById(id);
  const list = el("proyectos-list");
  const search = el("boat-search");
  const dialog = el("boat-dialog");
  const profile = el("boat-profile");
  const key = (name) => normalizeProjectName(canonicalProjectName(name));
  const searchable = (value) => value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  let fleet = [];
  let current = null;
  let returnToBoat = false;

  // Only use the public guide for a known match. Other covers are decorative marine details.
  const details = ["catalogo/navegacion", "header-480", "catalogo/entrega",
    "header-2-720", "catalogo/metales", "catalogo/solar"];
  function cover(name) {
    const guide = /^bote infinity(?:\s*-\s*dic 2026)?$/i.test(name);
    const hash = [...key(name)].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 0);
    const src = guide ? "guias/infinity/popa" : details[hash % details.length];
    return `<img alt="" loading="lazy" class="boat-cover" src="/images/${src}.webp" />`;
  }

  function amounts(p) {
    const color = p.net < 0 ? "var(--red)" : p.cerrado ? "var(--accent-bright)" : "var(--text)";
    return `<span class="boat-values">
      <span>Ingresos<strong class="sv">${fmt(p.ingresos)}</strong></span>
      <span>Gastos<strong class="sv">${fmt(p.gastos)}</strong></span>
      <span>${p.cerrado ? "Profit" : "Balance"}<strong class="sv" style="color:${color}">${fmt(p.net)}</strong></span>
    </span>`;
  }

  function card(p) {
    const node = document.createElement("article");
    node.className = "boat proj-card";
    node.dataset.proyecto = p.nombre;
    const name = escapeHtml(p.nombre);
    const latest = p.rows[0];
    const last = latest ? fmtDate(latest.fecha) : "";
    const count = p.rows.length;
    node.innerHTML = `
      <button type="button" class="boat-open" aria-label="Ver ficha: ${name}" aria-haspopup="dialog">
        <span class="boat-image">${cover(p.nombre)}
          <span class="boat-state">${count ? "En curso" : "Nuevo"}</span>
        </span>
        <span class="boat-info">
          <span class="boat-name">${name}<i data-lucide="arrow-up-right"></i></span>
          <span class="boat-activity">${count ? count + (count === 1 ? " movimiento" : " movimientos") + " · " + last : "Sin movimientos"}</span>
        </span>
        ${amounts(p)}
      </button>
      <div class="boat-links">
        <button type="button" data-view><i data-lucide="panels-top-left"></i>Ver ficha</button>
        ${p.legacy ? "" : `<button class="proj-toggle-label" type="button" aria-label="Revisar cierre: ${name}">Revisar cierre</button>`}
      </div>`;
    node.querySelector(".boat-open").onclick = node.querySelector("[data-view]").onclick = () => {
      initNotasIfNeeded();
      current = p.nombre;
      showDetail(p);
      dialog.showModal();
      dialog.scrollTop = 0;
    };
    const review = node.querySelector(".proj-toggle-label");
    if (review) review.onclick = () => toggleProyectoCerrado(p.nombre);
    return node;
  }

  function renderCards() {
    const term = searchable(search.value.trim());
    const visible = fleet.filter((p) => searchable(p.nombre).includes(term));
    el("fleet-count").textContent = term ? visible.length + " / " + fleet.length : fleet.length;
    list.replaceChildren(...visible.map(card));
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "fleet-empty";
      empty.textContent = term ? "No hay botes que coincidan con la búsqueda." : "No hay proyectos activos.";
      list.appendChild(empty);
    }
    lucide.createIcons();
  }

  function movement(tx) {
    const income = tx.tipo === "ingreso";
    const source = tx.fundingSource === "personal" ? "Personal" : tx.medio;
    const meta = [fmtDate(tx.fecha), tx.responsible || tx.receptor, source].filter(Boolean).join(" · ");
    return `<li>
      <div>${escapeHtml(tx.descripcion || tx.categoria || (income ? "Ingreso" : "Gasto"))}
        <small>${escapeHtml(meta)}</small>
      </div>
      <strong class="sv ${income ? "in" : "out"}">${income ? "+" : "−"}${fmt(tx.monto)}</strong>
    </li>`;
  }

  function refreshNotes() {
    const container = el("boat-notes");
    if (!current || !container) return;
    const notes = _notas.filter((note) => note.proyecto && sameCanonicalProject(note.proyecto, current));
    container.replaceChildren();
    for (const note of notes) {
      const button = document.createElement("button");
      button.type = "button";
      const items = note.items || [];
      const progress = note.tipo === "lista" ? items.filter((item) => item.checked).length + "/" + items.length : "";
      const next = items.find((item) => !item.checked);
      const label = note.titulo || next?.texto || note.texto || note.linkTitle || "Lista";
      button.innerHTML = `<span>${escapeHtml(label)}</span><strong>${progress}</strong><i data-lucide="chevron-right"></i>`;
      button.onclick = () => editNote(note.id);
      container.appendChild(button);
    }
    el("boat-notes-heading").textContent = notes.length ? "Notas y tareas" : "Trabajo del bote";
    lucide.createIcons();
  }

  function editNote(id) {
    returnToBoat = true;
    dialog.close();
    abrirModalNota(id, current);
  }

  function resume() {
    if (!returnToBoat) return;
    returnToBoat = false;
    const p = fleet.find((item) => item.nombre === current);
    if (!p || currentTab !== "resumen") return;
    showDetail(p);
    dialog.showModal();
  }

  function showDetail(p) {
    const entries = Object.entries(FINANCE_ENGINE.PARTNER_NAMES);
    const partnerRows = (values) => entries.map(([partner, name]) =>
      `<div><dt>${name}</dt><dd class="sv">${fmt(values[partner])}</dd></div>`).join("");
    const categories = new Map();
    for (const tx of p.rows) {
      if (tx.tipo !== "gasto") continue;
      const label = tx.categoria || "Otros";
      categories.set(label, (categories.get(label) || 0) + Number(tx.monto));
    }
    const costs = Array.from(categories).sort((a, b) => b[1] - a[1]).map(([label, total]) =>
      `<div><dt>${escapeHtml(label)}</dt><dd class="sv">${fmt(total)}</dd></div>`).join("");
    const previousScroll = dialog.scrollTop;
    el("boat-title").textContent = p.nombre;
    profile.innerHTML = `
      <div class="boat-header">${cover(p.nombre)}${amounts(p)}</div>
      <div class="boat-actions">
        <button type="button" class="portal-btn in" data-action="ingreso"><i data-lucide="trending-up"></i>Ingreso</button>
        <button type="button" class="portal-btn out" data-action="gasto"><i data-lucide="trending-down"></i>Gasto</button>
        ${p.legacy ? "" : '<button type="button" class="portal-btn" data-action="close">Revisar cierre</button>'}
      </div>
      ${p.funds ? `<h3>Anticipo disponible por cuenta</h3><dl class="account-split">${partnerRows(p.funds)}</dl>` : ""}
      ${p.pending.frank || p.pending.cristian ? `<h3>Reembolsos pendientes</h3><dl class="account-split">${partnerRows(p.pending)}</dl>` : ""}
      <div class="boat-history">
        <h3 id="boat-notes-heading">Notas y tareas</h3>
        <button type="button" data-action="note"><i data-lucide="plus"></i>Nueva lista</button>
      </div>
      <div id="boat-notes"></div>
      ${costs ? `<h3>Gastos por categoría</h3><dl>${costs}</dl>` : ""}
      <div class="boat-history">
        <h3>Últimos movimientos</h3>
        ${p.rows.length ? '<button type="button" data-action="history">Ver todos<i data-lucide="arrow-right"></i></button>' : ""}
      </div>
      ${p.rows.length ? `<ul>${p.rows.slice(0, 5).map(movement).join("")}</ul>` : "<p>Sin movimientos registrados.</p>"}`;
    refreshNotes();
    dialog.scrollTop = previousScroll;
  }

  function render(active, projects, pending) {
    const byProject = new Map(active.map((p) => [key(p.nombre), {
      ...p, rows: [], funds: projects[key(p.nombre)]?.funds, pending: { frank: 0, cristian: 0 }
    }]));
    for (const item of pending) {
      const p = byProject.get(key(item.project));
      if (p) p.pending[item.partner] += item.remaining;
    }
    for (const tx of transactions) {
      if (esFlujoProyecto(tx)) byProject.get(key(tx.proyecto))?.rows.push(tx);
    }
    fleet = [...byProject.values()];
    for (const p of fleet) p.rows.sort((a, b) => financeEventKey(b).localeCompare(financeEventKey(a)));
    fleet.sort((a, b) => financeEventKey(b.rows[0]).localeCompare(financeEventKey(a.rows[0])) ||
      a.nombre.localeCompare(b.nombre, "es"));
    renderCards();
    if (dialog.open) {
      const selected = byProject.get(key(current));
      if (selected) showDetail(selected);
      else dialog.close();
    }
  }

  function reset() {
    dialog.close();
    returnToBoat = false;
    profile.replaceChildren();
    el("boat-title").textContent = "";
    el("cash-reserves").open = false;
    current = null;
    search.value = "";
    fleet = [];
    list.replaceChildren();
  }

  function changeView(compact) {
    list.classList.toggle("compact", compact);
    el("fleet-grid").setAttribute("aria-pressed", String(!compact));
    el("fleet-list").setAttribute("aria-pressed", String(compact));
    try { localStorage.setItem("cbd_fleet_view", compact ? "list" : "grid"); } catch {}
  }

  search.addEventListener("input", renderCards);
  el("fleet-grid").onclick = () => changeView(false);
  el("fleet-list").onclick = () => changeView(true);
  try { if (localStorage.getItem("cbd_fleet_view") === "list") changeView(true); } catch {}
  dialog.querySelector("button").onclick = () => dialog.close();
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  profile.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action || !current) return;
    if (action === "note") return editNote(null);
    if (action === "ingreso" || action === "gasto") {
      if ((editandoId || getMontoValue() || el("tx-descripcion").value) &&
          !confirm("Hay un registro sin guardar. ¿Descartarlo para iniciar otro?")) return;
      dialog.close();
      resetTransactionForm();
      setTipo(action);
      el("tx-proyecto").value = current;
      showTab("nuevo");
    } else {
      dialog.close();
      if (action === "history") filtrarPorProyecto(current);
      if (action === "close") toggleProyectoCerrado(current);
    }
  });

  return { render, reset, amounts, refreshNotes, resume };
})();
