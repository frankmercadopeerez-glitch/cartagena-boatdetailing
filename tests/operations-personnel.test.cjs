"use strict";

const assert = require("node:assert/strict");
const Arl = require("../js/operations-arl");
const { createHandler } = require("../api/operaciones/personal");
const { memoryFirestore } = require("./helpers/personnel-firestore.cjs");

const today = "2026-12-03";
const initial = { name: "Lucía de Prueba", role: "Pintura", arl: "ARL ficticia", certificateOn: "2026-11-27", confirmedOn: "2026-12-01", requestOn: "2026-12-09", marina: "Marina de prueba", responsible: "Coordinador de prueba", access: "accepted" };
assert.equal(Arl.day(new Date("2026-12-04T04:59:59Z")), today);
assert.equal(Arl.day(new Date("2026-12-04T05:00:00Z")), "2026-12-04");
assert.equal(Arl.validate(initial, today).worker.archived, false);
assert.match(Arl.validate({ ...initial, certificateOn: "2026-11-31" }, today).error, /fechas/);
assert.match(Arl.validate({ ...initial, certificateOn: "2026-12-04" }, today).error, /futura/);
assert.match(Arl.validate({ ...initial, confirmedOn: "2026-11-25" }, today).error, /anterior/);
assert.match(Arl.validate({ ...initial, marina: "" }, today).error, /marina/);
assert.match(Arl.validate({ ...initial, certificateOn: "" }, today).error, /emisión/);
assert.match(Arl.validate({ ...initial, cedula: "NO-SE-ADMITE" }, today).error, /solo admite/);
assert.match(Arl.validate({ ...initial, pdf: "NO-SE-ADMITE" }, today).error, /solo admite/);
assert.equal(Arl.attention(initial, today).key, "confirmed");
assert.equal(Arl.attention({ ...initial, requestOn: today }, today).key, "due", "operational follow-up takes priority over old acceptance");
assert.equal(Arl.attention({ ...initial, archived: true }, today).key, "archived");
assert.equal(Arl.validate({ ...initial, access: "pending" }, today).worker.confirmedOn, "");
assert.equal(Arl.needsNewConfirmation(initial, { ...initial, marina: "Otra marina" }), true);
assert.equal(Arl.needsNewConfirmation(initial, { ...initial, role: "Mecánica" }), false);
assert.equal(Arl.searchKey("LUCÍA"), "lucia");

async function checkApi() {
  const db = memoryFirestore();
  let backendCalls = 0;
  let logs = 0;
  const handler = createHandler({
    authorize: async ({ headers }) => {
      if (headers.authorization === "Bearer mock-owner") return { uid: "owner" };
      if (headers.authorization === "Bearer mock-other-owner") return { uid: "other-owner" };
      throw Object.assign(new Error("private token detail"), { statusCode: headers.authorization ? 403 : 401 });
    },
    firestore: () => { backendCalls += 1; return db; },
    getKey: () => Buffer.alloc(32, 8).toString("base64url"),
    report: () => { logs += 1; },
  });
  async function send(method, token, body) {
    const reply = { headers: {} };
    const response = {
      setHeader(name, value) { reply.headers[name.toLowerCase()] = value; },
      status(code) { reply.code = code; return response; },
      json(payload) { reply.payload = payload; return response; },
    };
    await handler({ method, headers: token ? { authorization: `Bearer ${token}` } : {}, body }, response);
    assert.match(reply.headers["cache-control"], /private, no-store/);
    return reply;
  }
  assert.equal((await send("GET")).code, 401);
  assert.equal((await send("POST", "mock-not-whitelisted", { worker: initial })).code, 403);
  assert.equal((await send("DELETE", "mock-owner")).code, 405);
  assert.equal(backendCalls, 0, "denied requests must not read or change Firestore");
  assert.equal((await send("POST", "mock-owner", { worker: initial, file: "no" })).code, 400);
  assert.equal((await send("POST", "mock-owner", { worker: { ...initial, pdfUrl: "no" } })).code, 400);
  const record = { ...initial, certificateOn: "2020-11-27", confirmedOn: "2020-12-01" };
  const created = await send("POST", "mock-owner", { worker: record });
  assert.equal(created.code, 201);
  const { id, revision } = created.payload.worker;
  const [key, envelope] = [...db.documents.entries()][0];
  assert.match(key, /^operaciones_personal_privado\/[a-f0-9]{64}\/fichas\//);
  assert.deepEqual(Object.keys(envelope).sort(), ["box", "version"]);
  assert.ok(!JSON.stringify(envelope).includes(record.name));
  assert.equal((await send("GET", "mock-owner")).payload.workers[0].name, record.name);
  assert.deepEqual((await send("GET", "mock-other-owner")).payload.workers, []);
  assert.equal((await send("POST", "mock-other-owner", { id, revision, worker: record })).code, 409);
  const moved = await send("POST", "mock-owner", { id, revision, worker: { ...record, marina: "Otra marina" } });
  assert.equal(moved.code, 200);
  assert.equal(moved.payload.worker.access, "pending", "changing a marina never carries over the old acceptance");
  assert.equal(moved.payload.worker.confirmedOn, "");
  const updated = await send("POST", "mock-owner", { id, revision: moved.payload.worker.revision, worker: { ...record, archived: true } });
  assert.equal(updated.code, 200);
  assert.notEqual(updated.payload.worker.revision, revision);
  assert.equal((await send("POST", "mock-owner", { id, revision, worker: record })).code, 409, "stale edits do not overwrite a newer ficha");
  assert.equal((await send("GET", "mock-owner")).payload.workers[0].archived, true);
  assert.equal(db.documents.size, 1);
  assert.equal(logs, 0);
}

checkApi().then(() => console.log("operations-personnel: validations, private API, encrypted storage and edits passed"))
  .catch((error) => { console.error(error); process.exitCode = 1; });
