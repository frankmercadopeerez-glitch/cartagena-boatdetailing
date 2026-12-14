"use strict";

function memoryFirestore() {
  const documents = new Map();
  const snap = (ref) => ({ id: ref.id, exists: documents.has(ref.path), data: () => structuredClone(documents.get(ref.path)) });
  const collection = (prefix) => ({
    doc: (id) => {
      const path = `${prefix}/${id}`;
      return {
        id, path, collection: (name) => collection(`${path}/${name}`),
        async get() { return snap({ path, id }); },
        async create(data) {
          if (documents.has(path)) throw new Error("duplicate document");
          documents.set(path, structuredClone(data));
        },
      };
    },
    async get() {
      const docs = [...documents.keys()].filter((path) => path.startsWith(`${prefix}/`) && !path.slice(prefix.length + 1).includes("/"));
      return { docs: docs.map((path) => snap({ path, id: path.slice(prefix.length + 1) })) };
    },
    orderBy(field, direction) {
      let cursor = "";
      let start, end;
      let limit = Infinity;
      return {
        startAfter(value) { cursor = value; return this; },
        startAt(value) { start = value; return this; },
        endAt(value) { end = value; return this; },
        limit(value) { limit = value; return this; },
        async get() {
          const all = await collection(prefix).get();
          const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0) * (direction === "desc" ? -1 : 1);
          const docs = all.docs.filter((doc) => {
            const value = doc.data()[field];
            return value !== undefined && (!cursor || compare(value, cursor) > 0)
              && (!start || compare(value, start) >= 0) && (!end || compare(value, end) <= 0);
          })
            .sort((a, b) => compare(a.data()[field], b.data()[field]));
          return { docs: docs.slice(0, limit) };
        },
      };
    },
  });
  return {
    collection,
    documents,
    async runTransaction(callback) {
      const writes = [];
      const result = await callback({ get: async (ref) => snap(ref), set: (ref, data) => writes.push([ref.path, structuredClone(data)]) });
      writes.forEach(([path, data]) => documents.set(path, data));
      return result;
    },
  };
}

module.exports = { memoryFirestore };
