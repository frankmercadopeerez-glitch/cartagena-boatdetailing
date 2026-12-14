"use strict";

const { createCipheriv, createDecipheriv, createHash, randomBytes } = require("node:crypto");

function readKey(value) {
  if (typeof value !== "string" || !/^[\w-]{43}$/.test(value)) throw new Error("private-key-unavailable");
  const key = Buffer.from(value, "base64url");
  if (key.length !== 32 || key.toString("base64url") !== value) throw new Error("private-key-invalid");
  return key;
}

// Bind every encrypted document to its registry, signed-in owner and Firestore ID.
function privateRecords(firestore, uid, key, { collection, namespace, maxBytes }) {
  const scope = createHash("sha256").update(uid).digest("hex");
  const records = firestore.collection(collection).doc(scope).collection("fichas");
  return encryptedCollection(records, key, `cbd:${namespace}:v1:${scope}`, maxBytes);
}

function encryptedCollection(records, key, prefix, maxBytes) {
  const binding = (id) => Buffer.from(`${prefix}:${id}`, "utf8");

  function seal(record, id) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(binding(id));
    const data = Buffer.concat([cipher.update(JSON.stringify(record), "utf8"), cipher.final()]);
    const packed = Buffer.concat([iv, cipher.getAuthTag(), data]);
    if (packed.length > maxBytes) throw new Error("private-record-too-large");
    return { version: 1, box: packed.toString("base64url") };
  }

  function unseal(doc) {
    const { version, box } = doc.data() || {};
    if (version !== 1 || typeof box !== "string") throw new Error("private-record-invalid");
    const packed = Buffer.from(box, "base64url");
    if (packed.length < 29 || packed.length > maxBytes) throw new Error("private-record-invalid");
    const decipher = createDecipheriv("aes-256-gcm", key, packed.subarray(0, 12), { authTagLength: 16 });
    decipher.setAAD(binding(doc.id));
    decipher.setAuthTag(packed.subarray(12, 28));
    const record = JSON.parse(Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]));
    return { ...record, id: doc.id };
  }

  function children(parentId, name, limit) {
    const nested = records.doc(parentId).collection(name);
    return encryptedCollection(nested, key, `${prefix}:${parentId}:${name}`, limit);
  }

  return { records, seal, unseal, children };
}

module.exports = { readKey, privateRecords };
