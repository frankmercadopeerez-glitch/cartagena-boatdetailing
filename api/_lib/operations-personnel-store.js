"use strict";

const { randomUUID } = require("node:crypto");
const { privateRecords, readKey } = require("./operations-private-record");
const { certificateChanged, invalidCoverageRange, needsNewConfirmation } = require("../../js/operations-arl");

function createPersonnelStore(firestore, uid, key) {
  const { records, seal, unseal } = privateRecords(firestore, uid, key, {
    collection: "operaciones_personal_privado", namespace: "arl", maxBytes: 8192,
  });

  const nextRecord = (worker) => ({ ...worker, revision: randomUUID(), updatedAt: new Date().toISOString() });

  return {
    async list() {
      const snapshot = await records.get();
      return snapshot.docs.map(unseal);
    },
    async create(worker) {
      const ref = records.doc(randomUUID());
      const record = nextRecord(worker);
      await ref.create(seal(record, ref.id));
      return { ...record, id: ref.id };
    },
    async update(id, revision, worker, { coverageProvided = true, coverageEndProvided = true } = {}) {
      const ref = records.doc(id);
      return firestore.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists) return null;
        const previous = unseal(snapshot);
        if (previous.revision !== revision) return null;
        // Tabs opened before a field existed must not erase it while editing the same certificate.
        const sameCertificate = !certificateChanged(previous, worker);
        const draft = {
          ...worker,
          ...(!coverageProvided && sameCertificate ? { coverageOn: previous.coverageOn || "" } : {}),
          ...(!coverageEndProvided && sameCertificate ? { coverageEndsOn: previous.coverageEndsOn || "" } : {}),
        };
        if (invalidCoverageRange(draft)) return null;
        const record = nextRecord(needsNewConfirmation(previous, draft) ? { ...draft, access: "pending", confirmedOn: "" } : draft);
        transaction.set(ref, seal(record, id));
        return { ...record, id };
      });
    },
  };
}

module.exports = { createPersonnelStore, readKey };
