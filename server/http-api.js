/**
 * server/http-api.js — PROTOCOL B: HTTP requests + Server-Sent Events (SSE).
 * Owner: Member 2
 *
 * Difference from Protocol A (WebSocket):
 *   - Sending:   the phone makes a NEW HTTP request for every message (POST).
 *   - Receiving: the phone keeps ONE HTTP response open (SSE) and the server
 *                writes each new message into it as it arrives.
 *
 * Both protocols use the SAME message format (docs/protocol.md), the SAME
 * validation rules (validate.js) and the SAME router, so a WebSocket user
 * and an HTTP user can chat with each other.
 */

const router = require("./router");
const metrics = require("./metrics");
const { validateMessage } = require("./validate");

const KEEP_ALIVE_MS = 25000; // send a tiny comment every 25s so the stream stays open

function registerHttpApi(app) {
  // Simple test endpoint: open http://<laptop-ip>:3000/api/ping in a browser.
  app.get("/api/ping", (req, res) => res.json({ ok: true, time: Date.now() }));

  // ---------------------------------------------------------------------------
  // RECEIVING — GET /api/stream?user=reem   (Server-Sent Events)
  // The phone opens this once and keeps it open. Every message for this user
  // is written into the open response as:   data: {...json...}\n\n
  // ---------------------------------------------------------------------------
  app.get("/api/stream", (req, res) => {
    const username = req.query.user;

    // Same rules as a WebSocket "hello": a name is required.
    const problem = validateMessage({ type: "hello", from: username }, null);
    if (problem) return res.status(400).json({ type: "error", reason: problem });

    // These headers tell the browser: "this response never ends, it's a stream".
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });

    // To the router, an HTTP user looks exactly like a WebSocket user:
    // an object with a username and a send() function.
    const client = {
      protocol: "http",
      username,
      send: (msg) => res.write(`data: ${JSON.stringify(msg)}\n\n`),
    };
    router.addClient(client); // also tells everyone the new online list
    metrics.connectionOpened("http");
    console.log(`[HTTP] ${username} joined (SSE stream)`);

    // Lines starting with ":" are SSE comments: the browser ignores them, but
    // they stop phones/routers from closing a stream that looks idle.
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), KEEP_ALIVE_MS);

    // Phone closed the page or lost the connection: clean up ONLY this user.
    req.on("close", () => {
      clearInterval(keepAlive);
      router.removeClient(client);
      metrics.connectionClosed("http");
      console.log(`[HTTP] ${username} disconnected`);
    });
  });

  // ---------------------------------------------------------------------------
  // SENDING — POST /api/messages     body = a chat message (JSON)
  // ---------------------------------------------------------------------------
  app.post("/api/messages", (req, res) => {
    const msg = req.body;
    metrics.messageReceived(Buffer.byteLength(JSON.stringify(msg || {})));

    // HTTP requests are separate: no open connection remembers who you are.
    // So we only accept messages from a user who currently has a stream open.
    const sender = msg && router.onlineUsers().includes(msg.from) ? msg.from : null;

    const problem = validateMessage(msg, sender);
    if (problem) return res.status(400).json({ type: "error", reason: problem });

    router.deliver(msg); // the receiver gets it via WebSocket OR their SSE stream
    res.json({ ok: true });
  });

  // If the POST body is not valid JSON, reply in our normal error format
  // (instead of Express's default HTML error page).
  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({ type: "error", reason: "invalid JSON" });
    }
    next(err);
  });
}

module.exports = { registerHttpApi };