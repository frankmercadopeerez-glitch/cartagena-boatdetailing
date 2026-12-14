"use strict";

const { createHash, randomUUID } = require("node:crypto");
const { privateRecords, readKey } = require("../_lib/operations-private-record");
const { calendarDaysUntil, slugify } = require("../../js/operations-engine");

const stages = new Set(["waiting", "scheduled", "test", "check", "arrange", "active", "done"]);
const validText = (value, limit = 500) => typeof value === "string" && value.length <= limit && Boolean(value.trim());
const optionalText = (value, limit) => value === undefined || value === "" || validText(value, limit);
const validDate = (value) => typeof value === "string" && calendarDaysUntil(value) !== null;
const validDetails = (items) => Array.isArray(items) && items.every((item) => validText(item?.label, 80) && validText(item.value));

function validUpdate(task) {
  return stages.has(task?.stage)
    && (task.dueDate === undefined || task.dueDate === "" || validDate(task.dueDate))
    && optionalText(task.responsible, 90) && optionalText(task.note, 600);
}

function validVessel(boat) {
  if (!validText(boat?.name, 70) || !validText(boat.manager, 90) || !validText(boat.model, 100)) return false;
  if (Buffer.byteLength(JSON.stringify(boat)) > 550000) return false;
  if (boat.aliases && (!Array.isArray(boat.aliases) || !boat.aliases.every((name) => validText(name, 70)))) return false;
  if (!validDetails(boat.facts) || !Array.isArray(boat.sections)
    || !boat.sections.every((section) => validText(section?.title, 80) && validDetails(section.items))) return false;
  if (!Array.isArray(boat.photos) || !boat.photos.length || !validText(boat.caption, 160)) return false;
  for (const photo of boat.photos) {
    if (!validText(photo?.alt, 120) || typeof photo.src !== "string"
      || !/^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2}$/.test(photo.src)) return false;
  }
  if (boat.sale) {
    const { price, scope, condition, reference, terms } = boat.sale;
    if (!Number.isSafeInteger(price) || price <= 0 || ![scope, condition, reference, terms].every((field) => validText(field))) return false;
  }
  return Array.isArray(boat.tasks) && boat.tasks.length <= 50 && boat.tasks.every((task) =>
    validText(task?.title, 120) && validText(task.detail) && (task.recordedOn === undefined || validDate(task.recordedOn))
    && (task.stage === "record" ? validDate(task.recordedOn) && !task.dueDate : validUpdate(task)));
}

function createHandler({ authorize, firestore, getKey, report = console.error }) {
  return async (request, response) => {
    response.setHeader("Cache-Control", "private, no-store, max-age=0");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
    if (!["GET", "POST", "PATCH"].includes(request.method)) {
      response.setHeader("Allow", "GET, POST, PATCH");
      return response.status(405).json({ error: "Método no permitido." });
    }
    try {
      const user = await authorize(request);
      const db = firestore();
      const { records, seal, unseal } = privateRecords(db, user.uid, readKey(getKey()), {
        collection: "operaciones_flota_privada", namespace: "fleet", maxBytes: 720000,
      });
      if (request.method === "GET") {
        const snapshot = await records.get();
        return response.status(200).json({ boats: snapshot.docs.map(unseal) });
      }
      if (request.method === "POST") {
        const boats = request.body?.boats;
        if (!Array.isArray(boats) || !boats.length || boats.length > 6 || !boats.every(validVessel)) {
          return response.status(400).json({ error: "Revisa los datos y las fotos de las fichas." });
        }
        // Import the complete initial register atomically. A retry cannot overwrite progress.
        const entries = boats.map((boat) => {
          const id = createHash("sha256").update(slugify(boat.name)).digest("hex");
          const tasks = boat.tasks.map((task) => ({ ...task, id: randomUUID(), updatedAt: null }));
          return { ref: records.doc(id), data: seal({ ...boat, tasks, revision: randomUUID() }, id) };
        });
        if (new Set(entries.map(({ ref }) => ref.id)).size !== entries.length) {
          return response.status(400).json({ error: "Hay embarcaciones repetidas en el archivo." });
        }
        const created = await db.runTransaction(async (transaction) => {
          const existing = await Promise.all(entries.map(({ ref }) => transaction.get(ref)));
          if (existing.some((doc) => doc.exists)) return false;
          entries.forEach(({ ref, data }) => transaction.set(ref, data));
          return true;
        });
        if (!created) return response.status(409).json({ error: "Ya existe una de las fichas. Actualiza la lista." });
        return response.status(201).json({ count: boats.length });
      }

      const { id, revision, taskId, update } = request.body || {};
      if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id) || !validText(revision, 36)
          || !validText(taskId, 36) || !validUpdate(update)) {
        return response.status(400).json({ error: "Revisa el estado, la fecha y las notas del trabajo." });
      }
      const ref = records.doc(id);
      const saved = await db.runTransaction(async (transaction) => {
        const doc = await transaction.get(ref);
        if (!doc.exists) return null;
        const boat = unseal(doc);
        if (boat.revision !== revision) return null;
        const task = boat.tasks.find((item) => item.id === taskId && item.stage !== "record");
        if (!task) return null;
        const { stage, dueDate = "", responsible = "", note = "" } = update;
        Object.assign(task, { stage, dueDate, responsible, note, updatedAt: new Date().toISOString() });
        boat.revision = randomUUID();
        transaction.set(ref, seal(boat, id));
        return { revision: boat.revision, task };
      });
      if (!saved) return response.status(409).json({ error: "La ficha cambió. Actualízala antes de editar de nuevo." });
      return response.status(200).json(saved);
    } catch (error) {
      if (error.statusCode === 401 || error.statusCode === 403) {
        return response.status(error.statusCode).json({ error: "Se requiere una cuenta de Operaciones autorizada." });
      }
      report("operations-fleet: registry unavailable");
      return response.status(503).json({ error: "No se pudo consultar la flota. Intenta de nuevo." });
    }
  };
}

module.exports = createHandler({
  authorize: (request) => require("../_lib/firebase-admin").requireOperationsUser(request, { requireAllowlist: true }),
  firestore: () => require("../_lib/firebase-admin").getFirestore(),
  getKey: () => process.env.OPERATIONS_FLEET_ENCRYPTION_KEY,
});
module.exports.createHandler = createHandler;
