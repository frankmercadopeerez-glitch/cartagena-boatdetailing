"use strict";

function memoryFirestore() {
  const documents = new Map();
  const snap = (ref) => ({ id: ref.id, exists: documents.has(ref.path), data: () => structuredClone(documents.get(ref.path)) });
  const collection = (prefix) => ({
    doc: (id) => {
      const path = `${prefix}/${id}`;
      return {
        id, path, collection: (name) => collection(`${path}/${name}`),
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
