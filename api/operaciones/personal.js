"use strict";

const Arl = require("../../js/operations-arl");
const { createPersonnelStore, readKey } = require("../_lib/operations-personnel-store");
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/;
const denied = {
  401: "Vuelve a iniciar sesión para consultar el personal.",
  403: "Esta cuenta no tiene acceso al control de ARL.",
  503: "El control de ARL no está disponible. Intenta de nuevo más tarde.",
};

function createHandler({ authorize, firestore, getKey, report = console.error }) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
    if (req.method !== "GET" && req.method !== "POST") {
      res.setHeader("Allow", "GET, POST");
      return res.status(405).json({ error: "Método no permitido." });
    }
    try {
      const user = await authorize(req);
      const key = readKey(getKey());
      const registry = createPersonnelStore(firestore(), user.uid, key);
      if (req.method === "GET") return res.status(200).json({ workers: await registry.list() });
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((field) => !["id", "revision", "worker"].includes(field))) {
        return res.status(400).json({ error: "Envía solo los campos de seguimiento de la ficha." });
      }
      const { id = "", revision = "" } = body;
      if ((id || revision) && (typeof id !== "string" || !uuid.test(id) || typeof revision !== "string" || !uuid.test(revision))) {
        return res.status(400).json({ error: "La referencia de la ficha no es válida." });
      }
      const { worker, error } = Arl.validate(body.worker);
      if (error) return res.status(400).json({ error });
      const saved = id
        ? await registry.update(id, revision, worker, {
          coverageProvided: Object.hasOwn(body.worker, "coverageOn"),
          coverageEndProvided: Object.hasOwn(body.worker, "coverageEndsOn"),
        })
        : await registry.create(worker);
      if (!saved) return res.status(409).json({ error: "La ficha cambió en otro dispositivo. Cancela, actualiza la lista y vuelve a editarla." });
      return res.status(id ? 200 : 201).json({ worker: saved });
    } catch (error) {
      if (Object.hasOwn(denied, error.statusCode)) return res.status(error.statusCode).json({ error: denied[error.statusCode] });
      // Never log a body, decrypted document, token, encryption key, or raw exception.
      report("operations-personnel: registry request failed");
      return res.status(503).json({ error: denied[503] });
    }
  };
}

module.exports = createHandler({
  authorize: (req) => require("../_lib/firebase-admin").requireOperationsUser(req, { requireAllowlist: true }),
  firestore: () => require("../_lib/firebase-admin").getFirestore(),
  getKey: () => process.env.OPERATIONS_ARL_ENCRYPTION_KEY,
});
module.exports.createHandler = createHandler;
