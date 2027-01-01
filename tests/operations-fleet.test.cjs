"use strict";

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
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

async function send(method, body, uid = "owner", query = {}) {
  const result = {};
  const response = {
    setHeader(name, value) { result[name] = value; },
    status(code) { result.code = code; return response; },
    json(data) { result.data = data; },
  };
  await handler({ uid, method, body, query }, response);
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
  assert.equal((await send("GET", null, "", { access: "1" })).code, 401);
  assert.deepEqual((await send("GET", null, "owner", { access: "1" })).data, { authorized: true });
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

  const getLog = async (boat, query = {}, account = "owner") =>
    (await send("GET", null, account, { boat, ...query })).data;
  const id = saved.id;
  const jpeg = "data:image/jpeg;base64," + Buffer.from("ffd8ffe0" + "aa".repeat(64) + "ffd9", "hex").toString("base64");
  const photo = { src: jpeg, thumb: jpeg };
  const create = {
    id, kind: "create", eventOn: "2025-01-08", operationId: randomUUID(),
    update: { title: "Revisión", stage: "active", responsible: "Equipo", note: "Inicio del trabajo" },
    photos: [photo, photo],
  };
  assert.equal((await send("POST", { ...create, photos: [photo, { ...photo, src: "blob:local" }] })).code, 400);
  assert.equal((await send("POST", { ...create, photos: Array(7).fill(photo) })).code, 400);
  assert.equal((await send("POST", { ...create, eventOn: "2099-01-01" })).code, 400);
  assert.equal((await send("POST", create, "other")).code, 409);
  const created = await send("POST", create);
  assert.equal(created.code, 201);
  const { task } = created.data;
  const retry = await send("POST", create);
  assert.equal(retry.data.replayed, true);
  assert.equal(retry.data.task.id, task.id);
  assert.equal((await send("POST", { ...create, photos: [] })).code, 409);
  const current = (await send("GET")).data.boats[0];
  assert.equal(current.tasks.length, 2);
  assert.ok(!JSON.stringify(current).includes(jpeg), "large images must be fetched on demand");
  const close = {
    id, taskId: task.id, revision: task.revision, eventOn: "2025-01-09",
    update: { stage: "done", note: "Terminado", responsible: "Equipo" },
  };
  assert.equal((await send("PATCH", close)).data.task.completedOn, close.eventOn);
  assert.equal((await send("PATCH", close)).code, 409);
  const picture = { id, kind: "photos", eventOn: "2025-01-07", photos: [photo] };
  assert.equal((await send("POST", picture)).code, 201);
  assert.equal((await send("POST", { ...picture, taskId: task.id, eventOn: "2025-01-10" })).code, 201);
  const log = await getLog(id);
  const events = log.entries.filter((item) => item.taskId === task.id);
  assert.deepEqual(events.map((entry) => entry.kind), ["photos", "edit", "create"]);
  assert.equal(events[1].previous.note, create.update.note);
  assert.equal(events[2].note, create.update.note);
  assert.equal(events[2].photos.length, 2);
  const gallery = await getLog(id, { gallery: "1" });
  assert.equal(gallery.entries.length, 3);
  const photoId = gallery.entries[0].photos[0].id;
  assert.equal((await getLog(id, { photo: photoId })).src, jpeg);
  assert.ok((await getLog(id, { photo: photoId }, "other")).error);
  assert.deepEqual((await getLog(id, {}, "other")).entries, []);
  await send("POST", { boats: [{ ...boat, name: "Otra embarcación" }] });
  const other = (await send("GET")).data.boats.find((item) => item.id !== id);
  assert.equal(other.tasks.length, 1);
  assert.deepEqual((await getLog(other.id)).entries, []);
  assert.ok((await getLog(other.id, { photo: photoId })).error);
  assert.equal((await send("POST", { ...picture, id: other.id, taskId: task.id })).code, 409);
  for (let index = 0; index < 10; index++) await send("POST", picture);
  const first = await getLog(id);
  const second = await getLog(id, { cursor: first.cursor });
  assert.equal(first.entries.length, 12);
  assert.equal(second.cursor, "");
  assert.equal(new Set([...first.entries, ...second.entries].map((item) => item.id)).size, 15);
  assert.deepEqual((await getLog(id, { job: task.id })).entries, events);
  assert.equal((await getLog(id, { job: task.id, gallery: "1" })).entries.length, 2);
  assert.equal((await send("GET", null, "owner", { boat: id, job: "invalid" })).code, 400);
  for (let i = 0; i < 11; i++) await send("POST", { ...picture, taskId: task.id });
  const filtered = await getLog(id, { job: task.id });
  const rest = await getLog(id, { job: task.id, cursor: filtered.cursor });
  assert.equal(filtered.entries.length, 12);
  assert.equal(rest.entries.length, 2);
  assert.ok([...filtered.entries, ...rest.entries].every((entry) => entry.taskId === task.id));
  const initial = { title: "Visita inicial", detail: "Por confirmar", stage: "check", recordedOn: "2025-01-01" };
  await send("POST", { boats: [{ ...boat, name: "Registro previo", tasks: [initial] }] });
  const legacy = (await send("GET")).data.boats.find((item) => item.name === "Registro previo");
  const change = {
    id: legacy.id, taskId: legacy.tasks[0].id, revision: legacy.revision,
    update: { title: "Primera revisión", detail: "Verificado", stage: "done" },
  };
  const revision = (await send("PATCH", change)).data.revision;
  const revised = await send("PATCH", { ...change, revision, update: { stage: "active" } });
  assert.equal(revised.data.task.initialRecord.title, initial.title);
  assert.equal(revised.data.task.initialRecord.detail, initial.detail);
  assert.equal(revised.data.task.completedOn, "");
  const owners = { id, kind: "owners", owners: "Persona de prueba", revision: updated.revision };
  assert.equal((await send("PATCH", owners, "other")).code, 409);
  assert.equal((await send("PATCH", owners)).code, 200);
  assert.equal((await send("PATCH", owners)).code, 409);
  const service = (category, eventOn, stage = "done") => send("POST", {
    kind: "create", id, eventOn,
    update: { title: category, category, stage, note: "Apunte reservado", detail: "Descripción de " + category },
  });
  assert.equal((await service("other", "2025-01-01")).code, 400);
  await service("wash", "2025-02-01");
  await service("billing", "2025-02-01");
  await service("movement", "2025-02-02");
  await service("internal", "2025-02-03");
  await service("wash", "2025-02-04", "check");
  await service("wash", "2025-02-05");
  const managed = (await send("GET")).data.boats.find((b) => b.id === id);
  assert.deepEqual(managed.washes, { cutoff: "2025-02-01", dates: ["2025-02-05"] });
  assert.equal(managed.owners, owners.owners);
  const display = (uid, slug) => send("GET", null, uid, { display: slug });
  assert.equal((await display("", "ejemplo")).code, 401);
  assert.equal((await display("other", "ejemplo")).data.boats.length, 0);
  const report = (await display("owner", "ejemplo")).data.boats;
  assert.equal(report.length, 1);
  assert.deepEqual(report[0].washDates, ["2025-02-01", "2025-02-05"]);
  assert.doesNotMatch(JSON.stringify(report), /Persona de prueba|billing|internal|Apunte reservado|Encargado|Otra embarcación|revision/);
  assert.ok((await display("owner", "list")).data.boats.every((b) => !b.tasks && !b.owners));

  const offer = { price: 5000, reference: "Oferta", scope: "Casco", condition: "Usado", terms: "Contado" };
  assert.equal((await send("POST", { boats: [{ ...boat, name: "Demo", sale: offer }] })).code, 201);
  const listing = async () => (await send("GET")).data.boats.find((b) => b.name === "Demo");
  const sale = { kind: "create", id: (await listing()).id, eventOn: "2025-02-01",
    update: { category: "sale", stage: "done", title: "Venta privada", detail: "Liquidación privada" } };
  assert.equal((await listing()).sale.price, offer.price);
  assert.equal((await send("POST", { ...sale, update: { ...sale.update, dateUnknown: true } })).code, 400);
  await send("POST", sale);
  const sold = await listing();
  assert.equal(sold.soldOn, sale.eventOn);
  assert.equal(sold.sale, undefined);
  assert.equal((await display("owner", "list")).data.boats.find((b) => b.name === "Demo").forSale, false);
  const shown = (await display("owner", "demo")).data.boats[0];
  assert.equal(shown.forSale, false);
  assert.doesNotMatch(JSON.stringify(shown), /Venta privada|Liquidación|5000|soldOn/);

  const { classify } = require("../api/_lib/operations-fleet-log");
  assert.equal(classify({ title: "Lavado en marina · 5 de mayo de 2026" }), "wash");
  assert.equal(classify({ title: "Cuenta de lavados 004" }), "billing");
  assert.equal(classify({ title: "Lavado y revisión" }), "general");
  assert.ok(!JSON.stringify([...db.documents]).includes(create.update.note));
  assert.ok(!JSON.stringify([...db.documents]).includes(jpeg));
}

run().then(() => console.log("operations-fleet: private jobs, retries, photos and paginated history passed"))
  .catch((error) => { console.error(error); process.exitCode = 1; });
