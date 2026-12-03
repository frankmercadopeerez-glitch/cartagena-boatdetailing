"use strict";

const { createHash, createCipheriv, createDecipheriv, randomBytes, randomUUID } = require("node:crypto");
const { certificateChanged, invalidCoverageRange, needsNewConfirmation } = require("../../js/operations-arl");

function readKey(value) {
  if (typeof value !== "string" || !/^[\w-]{43}$/.test(value)) throw new Error("operations-arl-key-unavailable");
  const key = Buffer.from(value, "base64url");
  if (key.length !== 32 || key.toString("base64url") !== value) throw new Error("operations-arl-key-invalid");
  return key;
}

function createPersonnelStore(firestore, uid, key) {
  const scope = createHash("sha256").update(uid).digest("hex");
  const records = firestore.collection("operaciones_personal_privado").doc(scope).collection("fichas");
  const binding = (id) => Buffer.from(`cbd:arl:v1:${scope}:${id}`, "utf8");

  function seal(record, id) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(binding(id));
    const data = Buffer.concat([cipher.update(JSON.stringify(record), "utf8"), cipher.final()]);
    return { version: 1, box: Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url") };
  }

  function unseal(doc) {
    const { version, box } = doc.data() || {};
    if (version !== 1 || typeof box !== "string") throw new Error("operations-arl-record-invalid");
    const packed = Buffer.from(box, "base64url");
    if (packed.length < 29 || packed.length > 8192) throw new Error("operations-arl-record-invalid");
    const decipher = createDecipheriv("aes-256-gcm", key, packed.subarray(0, 12), { authTagLength: 16 });
    decipher.setAAD(binding(doc.id));
    decipher.setAuthTag(packed.subarray(12, 28));
    const record = JSON.parse(Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]));
    return { ...record, id: doc.id };
  }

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
