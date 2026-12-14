(() => {
  "use strict";

  const el = (id) => document.getElementById(id);
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
  const labels = {
    pending: "Pendiente", waiting: "En espera", scheduled: "Programado",
    test: "Prueba pendiente", check: "Por confirmar", arrange: "Por gestionar",
    active: "En curso", done: "Completado", record: "Antecedente",
  };
  const dateFormat = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric" });
  const date = (value) => value ? dateFormat.format(new Date(value + "T12:00:00")).replaceAll(" de ", " ") : "";
  const dateOf = (t) => t.stage === "done" ? t.completedOn : t.dueDate || t.recordedOn || t.lastEventOn;
  const cover = (b) => `<img class="photo ${b.illustration ? "drawing" : ""}" src="${escape(b.cover.src)}" alt="${escape(b.cover.alt)}" />`;
  const heading = (b, tag) => `<div>${b.forSale ? '<span class="sale">En venta</span>' : ""}
    <${tag}>${escape(b.name)}</${tag}><p class="model">${escape(b.model)}</p></div>`;
  let user;
  let serial = 0;

  function list(boats) {
    return `<div class="heading"><div><small>Flota en administración</small><h1>Botes que administro</h1></div>
      <a class="manage" href="/operaciones.html#administrados">Gestionar botes ↗</a></div>
      <div class="cards">${boats.map((b) => `<article>${cover(b)}
        <div class="body">${heading(b, "h2")}
        <div class="links"><a href="#${encodeURIComponent(b.slug)}" class="action">Mostrar ficha</a>
          <a class="manage" href="/operaciones.html#administrados/${encodeURIComponent(b.slug)}">Administrar ↗</a>
        </div></div></article>`).join("")}</div>`;
  }

  function group(name, tasks) {
    if (!tasks.length) return "";
    return `<section><h2>${name} <em>${tasks.length}</em></h2>${tasks.map((t) => `
      <article class="work"><div class="date">${date(dateOf(t)) || "Sin fecha"}
        <span class="${t.stage === "done" ? "ok" : ""}">${escape(labels[t.stage])}</span></div>
        <div><h3>${escape(t.title)}</h3>${t.detail ? `<p>${escape(t.detail)}</p>` : ""}</div>
      </article>`).join("")}</section>`;
  }

  function sheet(boat) {
    const planned = [], pending = [], closed = [], prior = [];
    for (const t of boat.tasks) {
      if (t.stage === "done") closed.push(t);
      else if (t.dueDate) planned.push(t);
      else if (t.recordedOn && !t.lastEventOn) prior.push(t);
      else pending.push(t);
    }
    const recent = (a, b) => (dateOf(b) || "").localeCompare(dateOf(a) || "");
    const dates = boat.washDates;
    const regular = closed.filter((t) => t.category !== "wash").sort(recent);
    const washes = dates.length ? `<section class="washes"><h2>Lavados realizados <em>${dates.length}</em></h2>
      <p>${dates.slice().reverse().map((day) => `<time>${date(day)}</time>`).join("")}</p></section>` : "";
    return `<div class="intro"><div><small>Informe de seguimiento</small>${heading(boat, "h1")}</div>
      <figure>${cover(boat)}<figcaption>${escape(boat.caption)}</figcaption></figure></div>
      ${group("Próximos trabajos", planned.sort((a,b) => a.dueDate.localeCompare(b.dueDate)))}
      ${group("Pendientes", pending)}
      ${washes}
      ${group("Trabajos realizados", regular)}
      ${group("Antecedentes", prior.sort(recent))}
      <footer>Colombia Boat Detailing <span>Cartagena de Indias</span></footer>`;
  }

  async function load() {
    const current = ++serial;
    el("print").hidden = el("retry").hidden = true;
    el("report").replaceChildren();
    document.title = "Botes que administro · Colombia Boat Detailing";
    el("status").textContent = "";
    el("login").hidden = Boolean(user);
    if (!user) return;
    const slug = location.hash.slice(1) || "list";
    const index = slug === "list";
    el("status").textContent = index ? "Cargando las embarcaciones…" : "Cargando la ficha…";
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/operaciones/flota?display=" + encodeURIComponent(slug), {
        cache: "no-store", headers: { Authorization: "Bearer " + token },
      });
      if (!response.ok) throw new Error();
      const { boats } = await response.json();
      if (current !== serial) return;
      if (!boats.length || (!index && (boats.length !== 1 || boats[0].slug !== slug))) {
        el("status").textContent = index ? "Aún no hay botes en administración." : "Esta ficha no está disponible.";
        return;
      }
      el("report").innerHTML = index
        ? list(boats.sort((a,b) => a.name.localeCompare(b.name, "es"))) : sheet(boats[0]);
      el("status").textContent = "";
      el("print").hidden = index;
      if (!index) document.title = boats[0].name + " · Informe de seguimiento";
      window.scrollTo(0, 0);
    } catch {
      if (current !== serial) return;
      el("status").textContent = "No se pudo consultar la ficha. Revisa tu conexión y el acceso a Operaciones.";
      el("retry").hidden = false;
    }
  }

  el("print").addEventListener("click", () => window.print());
  el("retry").addEventListener("click", () => location.reload());
  if (!window.firebase?.auth || !window.CBDOperationsFirebase) {
    el("status").textContent = "No se pudo iniciar la conexión al portal.";
    el("retry").hidden = false;
    return;
  }
  firebase.initializeApp(window.CBDOperationsFirebase);
  firebase.auth().onAuthStateChanged((account) => {
    user = account;
    el("login").reset();
    load();
  });
  el("login").addEventListener("submit", async (event) => {
    event.preventDefault();
    const fields = event.target.elements;
    el("error").textContent = "";
    try {
      await firebase.auth().signInWithEmailAndPassword(fields.email.value.trim(), fields.password.value);
    } catch {
      el("error").textContent = "No se pudo ingresar. Revisa tu correo y contraseña.";
    }
  });
  window.addEventListener("hashchange", load);
  window.addEventListener("pageshow", (event) => { if (event.persisted) load(); });
})();
