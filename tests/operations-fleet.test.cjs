"use strict";

const assert = require("node:assert/strict");
const { createHandler } = require("../api/operaciones/flota");
const { memoryFirestore } = require("./helpers/personnel-firestore.cjs");

const db = memoryFirestore();
const handler = createHandler({
  authorize: async ({ uid }) => {
    if (!uid) throw Object.assign(new Error(), { statusCode: 401 });
    return { uid };
  },
  getKey: () => Buffer.alloc(32, 3).toString("base64url"),
  firestore: () => db,
});

async function send(method, body, uid = "owner") {
  const result = {};
  const response = {
    setHeader(name, value) { result[name] = value; },
    status(code) { result.code = code; return response; },
    json(data) { result.data = data; },
  };
  await handler({ uid, method, body }, response);
  assert.match(result["Cache-Control"], /private, no-store/);
  return result;
}

const boat = {
  name: "Ejemplo", model: "Modelo", manager: "Prueba", caption: "Archivo",
  photos: [{ alt: "Costado", src: "data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA" }],
  facts: [], sections: [],
  tasks: [{ title: "Visita", stage: "scheduled", dueDate: "2026-12-10", detail: "Revisar" }],
};

async function run() {
  assert.equal((await send("GET", null, "")).code, 401);
  assert.equal((await send("POST", { boats: [boat, { ...boat, name: "Ejemplo 2", photos: [] }] })).code, 400);
  assert.equal(db.documents.size, 0);
  assert.equal((await send("POST", { boats: [boat] })).code, 201);
  assert.equal((await send("POST", { boats: [{ ...boat, name: "Nuevo" }, boat] })).code, 409);
  assert.equal(db.documents.size, 1, "a failed batch must not partially import boats");
  assert.ok(!JSON.stringify([...db.documents]).includes(boat.name));
  assert.deepEqual((await send("GET", null, "other")).data.boats, []);

  const [saved] = (await send("GET")).data.boats;
  const edit = {
    id: saved.id, revision: saved.revision, taskId: saved.tasks[0].id,
    update: { stage: "done", note: "Visita realizada", responsible: "Encargado", dueDate: "2026-12-10" },
  };
  assert.equal((await send("PATCH", { ...edit, update: { stage: "done", dueDate: "2026-02-30" } })).code, 400);
  assert.equal((await send("PATCH", edit, "other")).code, 409);
  assert.equal((await send("PATCH", edit)).code, 200);
  assert.equal((await send("PATCH", edit)).code, 409, "a stale edit must not overwrite the latest status");
  const [updated] = (await send("GET")).data.boats;
  assert.equal(updated.tasks[0].stage, "done");
  assert.equal(updated.tasks[0].note, edit.update.note);
  assert.deepEqual(updated.photos, boat.photos);
}

run().then(() => console.log("operations-fleet: private import, isolation and edits passed"))
  .catch((error) => { console.error(error); process.exitCode = 1; });
