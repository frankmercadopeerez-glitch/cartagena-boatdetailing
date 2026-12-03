(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CBDOperationsArl = factory();
})(typeof globalThis === "object" ? globalThis : this, function () {
  "use strict";

  const clock = new Intl.DateTimeFormat("en", {
    timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit",
  });
  const day = (now = new Date()) => {
    const parts = Object.fromEntries(clock.formatToParts(now).map(({ type, value }) => [type, value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const statuses = ["pending", "accepted", "observed"];
  const statusLabel = { pending: "Sin confirmar", accepted: "Aceptado por la marina", observed: "La marina pidió un ajuste" };
  const fields = { name: 100, role: 60, arl: 65, marina: 100, responsible: 80 };
  const dates = ["certificateOn", "coverageOn", "coverageEndsOn", "requestOn", "confirmedOn"];
  const allowed = new Set([...Object.keys(fields), ...dates, "access", "archived"]);
  const validDay = (value) => {
    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  const invalidCoverageRange = (worker) => Boolean(worker.coverageOn && worker.coverageEndsOn && worker.coverageEndsOn < worker.coverageOn);
  const shiftDay = (value, days) => {
    if (!validDay(value)) return "";
    const date = new Date(`${value}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    const result = date.toISOString().slice(0, 10);
    return validDay(result) ? result : "";
  };

  function validate(input, today = day()) {
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some((key) => !allowed.has(key))) {
      return { error: "La ficha solo admite datos básicos de seguimiento. No adjuntes documentos." };
    }
    const worker = {};
    for (const [field, max] of Object.entries(fields)) {
      const value = input[field] ?? "";
      if (typeof value !== "string" || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) {
        return { error: "Revisa los campos de texto de la ficha." };
      }
      worker[field] = value.trim();
    }
    if (worker.name.length < 2) return { error: "Escribe el nombre del trabajador." };
    for (const field of dates) {
      const value = input[field] ?? "";
      if (typeof value !== "string" || (value && !validDay(value))) return { error: "Revisa las fechas de la ficha." };
      worker[field] = value;
    }
    if (invalidCoverageRange(worker)) return { error: "El fin de cobertura no puede ser anterior al inicio." };
    worker.access = input.access ?? "pending";
    if (!statuses.includes(worker.access) || (input.archived !== undefined && typeof input.archived !== "boolean")) {
      return { error: "Selecciona un estado válido." };
    }
    worker.archived = input.archived === true;
    if (worker.certificateOn > today || worker.confirmedOn > today) return { error: "La emisión y la confirmación no pueden tener fecha futura." };
    if (worker.access !== "pending" && (!worker.marina || !worker.confirmedOn)) {
      return { error: "Indica la marina y la fecha en que confirmó el resultado." };
    }
    if (worker.access === "accepted" && !worker.certificateOn) {
      return { error: "Registra la fecha de emisión del certificado aceptado." };
    }
    if (worker.access !== "pending" && worker.confirmedOn < worker.certificateOn) {
      return { error: "La revisión de la marina no puede ser anterior a la emisión del certificado." };
    }
    if (worker.access === "pending") worker.confirmedOn = "";
    return { worker };
  }

  function renewalPlan(worker, today = day()) {
    if (worker.archived) return { date: "", source: "", phase: "" };
    // Internal follow-up dates only; never infer an end of coverage from an issue date.
    const fromEnd = shiftDay(worker.coverageEndsOn, -7);
    const fromIssue = shiftDay(worker.certificateOn, 30);
    const date = worker.requestOn || fromEnd || fromIssue;
    const source = worker.requestOn ? "manual" : fromEnd ? "coverage" : fromIssue ? "issue" : "";
    const phase = !date ? "" : date <= today ? "due" : date <= shiftDay(today, 7) ? "soon" : "scheduled";
    return { date, source, phase };
  }

  function attention(worker, today = day()) {
    if (worker.archived) return { key: "archived", label: "Archivada", rank: 5 };
    if (!worker.certificateOn) return { key: "missing", label: "Falta certificado", rank: 0 };
    if (renewalPlan(worker, today).phase === "due") return { key: "due", label: "Pedir actualización", rank: 1 };
    if (worker.access === "observed") return { key: "observed", label: "Marina pidió ajuste", rank: 2 };
    if (worker.access === "accepted") return { key: "confirmed", label: "Aceptado para esa marina", rank: 4 };
    return { key: "pending", label: "Por confirmar en marina", rank: 3 };
  }

  // An acceptance is about the documented certificate and the named location, not another one.
  const certificateChanged = (before, after) => before.arl !== after.arl || before.certificateOn !== after.certificateOn;
  const supportChanged = (before, after) => certificateChanged(before, after) || before.marina !== after.marina;
  const needsNewConfirmation = (before, after) => Boolean(before && before.access !== "pending" && supportChanged(before, after));
  const searchKey = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

  return { day, validate, attention, renewalPlan, invalidCoverageRange, certificateChanged, needsNewConfirmation, statusLabel, searchKey };
});
