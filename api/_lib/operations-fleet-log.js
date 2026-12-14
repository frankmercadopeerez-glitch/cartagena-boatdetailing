"use strict";

const { createHash, randomUUID } = require("node:crypto");

const pageSize = 12;
const photoLimit = 500000;
const thumbnailLimit = 24000;

function isJpeg(value, limit) {
  if (typeof value !== "string" || value.length > limit
    || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  const data = Buffer.from(value.slice("data:image/jpeg;base64,".length), "base64");
  return data.length > 32 && data.readUInt16BE(data.length - 2) === 0xffd9;
}

function validatePhotos(photos) {
  return Array.isArray(photos) && photos.length <= 6 && photos.every((photo) =>
    isJpeg(photo?.src, photoLimit) && isJpeg(photo.thumb, thumbnailLimit));
}

// Keep the original encrypted boat record readable. New jobs, log entries and full
// photos live in separate documents so adding evidence never fills that record.
function fleetLog(registry, id) {
  const boatRef = registry.records.doc(id);
  const jobs = registry.children(id, "trabajos", 12000);
  const history = registry.children(id, "historial", 200000);
  const images = registry.children(id, "fotos", photoLimit + 1000);

  async function list(cursor, gallery, taskId) {
    const order = taskId ? (gallery ? "jobPhotoOrder" : "jobOrder") : (gallery ? "photoOrder" : "eventOrder");
    const prefix = taskId ? `${taskId}:` : "";
    let query = history.records.orderBy(order, "desc");
    if (prefix) query = query.endAt(prefix);
    if (cursor) query = query.startAfter(prefix + cursor);
    else if (prefix) query = query.startAt(prefix + "\uf8ff");
    const snapshot = await query.limit(pageSize + 1).get();
    const page = snapshot.docs.slice(0, pageSize);
    const entries = page.map((doc) => {
      const { entry } = history.unseal(doc);
      return entry;
    });
    return { entries, cursor: snapshot.docs.length > pageSize ? page.at(-1).data().eventOrder : "" };
  }

  async function save(db, change) {
    const { kind, revision, taskId, update, eventOn, operationId, photos } = change;
    const eventRef = history.records.doc(operationId);
    const digest = createHash("sha256").update(JSON.stringify(change)).digest("hex");
    const createdAt = new Date().toISOString();

    return db.runTransaction(async (transaction) => {
      const [boatDoc, prior] = await Promise.all([transaction.get(boatRef), transaction.get(eventRef)]);
      if (!boatDoc.exists) return null;
      // A retry after losing the response must not create a second job or gallery.
      if (prior.exists) {
        const saved = history.unseal(prior);
        return saved.digest === digest ? { ...saved.result, replayed: true } : null;
      }

      const boat = registry.unseal(boatDoc);
      const originalIndex = boat.tasks.findIndex((task) => task.id === taskId);
      let previous = boat.tasks[originalIndex];
      if (taskId && !previous) {
        const doc = await transaction.get(jobs.records.doc(taskId));
        if (!doc.exists) return null;
        previous = jobs.unseal(doc);
      }
      if (kind === "edit" && (previous.stage === "record" || revision !== (previous.revision || boat.revision))) return null;

      let task = previous;
      if (kind !== "photos") {
        const { stage, dueDate = "", responsible = "", note = "" } = update;
        task = {
          ...previous, id: taskId || randomUUID(),
          title: (update.title ?? previous?.title).trim(),
          detail: (update.detail ?? previous?.detail ?? "").trim(),
          stage, dueDate, responsible: responsible.trim(), note: note.trim() || previous?.note || "",
          updatedAt: createdAt, lastEventOn: eventOn,
          completedOn: stage === "done" ? eventOn : "",
        };
        if (originalIndex >= 0) {
          // Preserve the dated source entry even if the task gets renamed later.
          if (previous.recordedOn && !previous.initialRecord) {
            const { title, detail, stage, responsible, note } = previous;
            task.initialRecord = { title, detail, stage, responsible, note };
          }
          boat.tasks[originalIndex] = task;
          boat.revision = randomUUID();
          transaction.set(boatRef, registry.seal(boat, id));
        } else {
          task.revision = randomUUID();
          transaction.set(jobs.records.doc(task.id), jobs.seal(task, task.id));
        }
      }

      const pictures = photos.map(({ src, thumb }) => {
        const photoId = randomUUID();
        transaction.set(images.records.doc(photoId), images.seal({ src }, photoId));
        return { id: photoId, thumb };
      });
      const entry = {
        id: operationId, kind, eventOn, createdAt, photos: pictures,
        taskId: task?.id || "", title: task?.title || "Fotos de la embarcación",
        note: (update.note || "").trim(),
      };
      if (kind !== "photos") {
        Object.assign(entry, {
          detail: task.detail, stage: task.stage, responsible: task.responsible, dueDate: task.dueDate,
          previous: previous || null,
        });
      }
      const result = { revision: boat.revision, task: kind === "photos" ? null : task };
      const order = `${eventOn}:${createdAt}:${operationId}`;
      const sealed = history.seal({ digest, result, entry }, operationId);
      // Prefix the same date key with the random job ID to page a single job
      // without reading unrelated photo thumbnails or indexing encrypted fields.
      const indices = { eventOrder: order };
      if (pictures.length) indices.photoOrder = order;
      if (task) {
        indices.jobOrder = `${task.id}:${order}`;
        if (pictures.length) indices.jobPhotoOrder = indices.jobOrder;
      }
      transaction.set(eventRef, { ...sealed, ...indices });
      return result;
    });
  }

  return {
    save, list,
    async jobs() {
      const snapshot = await jobs.records.get();
      return snapshot.docs.map(jobs.unseal);
    },
    async photo(photoId) {
      const doc = await images.records.doc(photoId).get();
      return doc.exists ? images.unseal(doc) : null;
    },
  };
}

module.exports = { fleetLog, validatePhotos };
