"use strict";

const { createHash, randomUUID } = require("node:crypto");
const { privateRecords, readKey } = require("../_lib/operations-private-record");
const { calendarDaysUntil, operationsDay, slugify } = require("../../js/operations-engine");
const { fleetLog, validatePhotos, categories, classify, washSummary, present } = require("../_lib/operations-fleet-log");

const stages = new Set(["pending", "waiting", "scheduled", "test", "check", "arrange", "active", "done"]);
const boatId = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const validText = (value, limit = 500) => typeof value === "string" && value.length <= limit && Boolean(value.trim());
const optionalText = (value, limit) => value === undefined || value === "" || validText(value, limit);
const validDate = (value) => typeof value === "string" && calendarDaysUntil(value) !== null;
const validDetails = (items) => Array.isArray(items) && items.every((item) => validText(item?.label, 80) && validText(item.value));

function validUpdate(task) {
  return stages.has(task?.stage)
    && (task.category === undefined || categories.has(task.category))
    && (task.dateUnknown === undefined || typeof task.dateUnknown === "boolean")
    && !(task.dateUnknown && ["wash", "billing", "sale"].includes(task.category))
    && (task.title === undefined || validText(task.title, 120))
    && optionalText(task.detail, 500)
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
      if (request.method === "GET" && request.query?.access === "1") {
        return response.status(200).json({ authorized: true });
      }
      const db = firestore();
      const registry = privateRecords(db, user.uid, readKey(getKey()), {
        collection: "operaciones_flota_privada", namespace: "fleet", maxBytes: 720000,
      });
      const { records, seal, unseal } = registry;
      if (request.method === "GET") {
        const { boat, photo, cursor, gallery, job } = request.query || {};
        if (boat !== undefined) {
          if (typeof boat !== "string" || !boatId.test(boat) || (cursor && !validText(cursor, 95))
              || (job !== undefined && (typeof job !== "string" || (job && !uuid.test(job))))) {
            return response.status(400).json({ error: "Referencia de historial inválida." });
          }
          const log = fleetLog(registry, boat);
          if (photo !== undefined) {
            if (typeof photo !== "string" || !uuid.test(photo)) return response.status(400).json({ error: "Foto inválida." });
            const image = await log.photo(photo);
            if (!image) return response.status(404).json({ error: "Foto no disponible." });
            return response.status(200).json(image);
          }
          return response.status(200).json(await log.list(cursor, gallery === "1", job));
        }
        const display = request.query?.display;
        if (display !== undefined && (typeof display !== "string" || !/^[a-z0-9-]{1,100}$/.test(display))) {
          return response.status(400).json({ error: "Ficha inválida." });
        }
        const docs = display && display !== "list"
          ? [await records.doc(createHash("sha256").update(display).digest("hex")).get()]
          : (await records.get()).docs;
        const boats = await Promise.all(docs.filter((doc) => doc.exists).map(async (doc) => {
          const boat = unseal(doc);
          const slug = slugify(boat.name);
          const additional = display === "list" && !boat.sale ? [] : await fleetLog(registry, boat.id).jobs();
          const tasks = [...boat.tasks, ...additional].map((task) => ({ ...task, category: classify(task) }));
          // Derive the status without overwriting the original offer or exposing the private sale.
          const sold = tasks.find((task) => task.category === "sale" && task.stage === "done" && task.completedOn);
          if (sold) {
            boat.soldOn = sold.completedOn;
            delete boat.sale;
          }
          if (display === "list") return { name: boat.name, slug, model: boat.model, cover: boat.photos[0],
            forSale: Boolean(boat.sale), illustration: Boolean(boat.illustration) };
          if (display) return present({ ...boat, tasks }, slug);
          return { ...boat, tasks, washes: washSummary(tasks) };
        }));
        return response.status(200).json({ boats });
      }
      if (request.method === "POST" && request.body?.boats !== undefined) {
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

      const { id, revision, taskId = "", update, photos = [], eventOn = operationsDay(), operationId = randomUUID() } = request.body || {};
      if (request.method === "PATCH" && request.body?.kind === "owners") {
        const { owners } = request.body;
        if (typeof id !== "string" || !boatId.test(id) || !validText(revision, 36) || !validText(owners, 150)) {
          return response.status(400).json({ error: "Revisa los propietarios." });
        }
        const saved = await db.runTransaction(async (tx) => {
          const ref = records.doc(id);
          const doc = await tx.get(ref);
          if (!doc.exists) return null;
          const boat = unseal(doc);
          if (boat.revision !== revision) return null;
          boat.owners = owners.trim();
          boat.revision = randomUUID();
          tx.set(ref, seal(boat, id));
          return { owners: boat.owners, revision: boat.revision };
        });
        return saved ? response.status(200).json(saved)
          : response.status(409).json({ error: "Actualiza la ficha y vuelve a intentarlo." });
      }
      const kind = request.method === "PATCH" ? "edit" : request.body?.kind;
      if (typeof id !== "string" || !boatId.test(id) || typeof operationId !== "string" || !uuid.test(operationId)
          || typeof taskId !== "string" || (taskId && !uuid.test(taskId))
          || !validDate(eventOn) || eventOn > operationsDay() || !validatePhotos(photos)) {
        return response.status(400).json({ error: "Revisa el bote, las fotos y la fecha del registro. Usa hoy o una fecha anterior." });
      }
      if (kind === "photos") {
        if (!photos.length || !optionalText(update?.note, 600)) return response.status(400).json({ error: "Selecciona fotos y revisa la nota." });
      } else if (!validUpdate(update) || !["create", "edit"].includes(kind)
          || (kind === "create" && (taskId || !validText(update.title, 120)))
          || (kind === "edit" && (!taskId || !validText(revision, 36)))) {
        return response.status(400).json({ error: "Revisa el nombre, el estado, la fecha y las notas del trabajo." });
      }
      const saved = await fleetLog(registry, id).save(db, {
        kind, revision, taskId, update: update || {}, photos, eventOn, operationId,
      });
      if (!saved) return response.status(409).json({ error: "La ficha cambió. Actualízala antes de editar de nuevo." });
      return response.status(kind === "edit" ? 200 : 201).json(saved);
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
