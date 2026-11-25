/**
 * server/http-api.js — PROTOCOL B: HTTP requests + Server-Sent Events (SSE).
 * Owner: Member 2
 *
 * Difference from Protocol A (WebSocket):
 *   - Sending:   the phone makes a NEW HTTP request for every message (POST).
 *   - Receiving: the phone keeps one HTTP response open (SSE) and the server
 *                writes messages into it as they arrive.
 *
 * NOT IMPLEMENTED YET — the plan:
 *   POST /api/messages      body = a chat message (JSON)   -> router.deliver(msg)
 *   GET  /api/stream?user=x opens an SSE stream            -> router.addClient(...)
 */

// const router = require("./router");
// const metrics = require("./metrics");

function registerHttpApi(app) {
  // Simple test endpoint: open http://<laptop-ip>:3000/api/ping in a browser.
  app.get("/api/ping", (req, res) => res.json({ ok: true, time: Date.now() }));

  // TODO (Member 2): app.post("/api/messages", ...)
  // TODO (Member 2): app.get("/api/stream", ...)  (SSE)
}

module.exports = { registerHttpApi };
