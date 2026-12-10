/**
 * server/http-api.js — PROTOCOL B: HTTP requests + Server-Sent Events (SSE).
 * Owner: Member 2
 *
 * Difference from Protocol A (WebSocket):
 *   - Sending:   the phone makes a NEW HTTP request for every message (POST).
 *   - Receiving: the phone keeps ONE HTTP response open (SSE) and the server
 *                writes each new message into it as it arrives.
 *
 * Both protocols use the SAME message format (docs/Design-Document.pdf), the SAME
 * validation rules (validate.js) and the SAME router, so a WebSocket user
 * and an HTTP user can chat with each other.
 */

const router = require("./router");
const metrics = require("./metrics");
const { validateMessage, isSeq } = require("./validate");
const store = require("./store");
const db = require("./db");
const { userFromRequest } = require("./auth-api");

const crypto = require("crypto");

const HEARTBEAT_MS = 3000; // send {"type":"heartbeat"} to every stream every 3 s
const TIMEOUT_MS = 8000;   // a page that hasn't answered for 8 s is gone -> drop its stream

// Open streams by id: { username, lastSeen, heartbeat(), drop() }
const streams = new Map();

function registerHttpApi(app) {
  // Heartbeats to every open stream, and drop the ones whose page went silent.
  setInterval(() => {
    for (const stream of streams.values()) stream.heartbeat();
  }, HEARTBEAT_MS);
  setInterval(() => {
    const now = Date.now();
    for (const stream of streams.values()) {
      if (now - stream.lastSeen > TIMEOUT_MS) {
        console.log(`[HTTP] ${stream.username} stopped answering, dropping stream`);
        stream.drop();
      }
    }
  }, 1000);

  // Simple test endpoint: open http://<laptop-ip>:3000/api/ping in a browser.
  app.get("/api/ping", (req, res) => res.json({ ok: true, time: Date.now() }));

  // ---------------------------------------------------------------------------
  // RECEIVING — GET /api/stream?token=<login token>   (Server-Sent Events)
  // The phone opens this once and keeps it open. Every message for this user
  // is written into the open response as:   data: {...json...}\n\n
  // (EventSource can't send headers, so the token goes in the URL here.)
  // ---------------------------------------------------------------------------
  app.get("/api/stream", (req, res) => {
    // Who is this? Look up the login token in the database (same as WebSocket "hello").
    const username = db.userForToken(req.query.token);
    if (!username) return res.status(401).json({ type: "error", reason: "not logged in" });

    // SYNC: which message does this phone have last?
    //  - "Last-Event-ID" header: the browser's EventSource sends this BY ITSELF
    //    when it reconnects after a drop (it remembers the last "id:" we sent).
    //  - ?lastSeq=41 in the URL: the page can also ask explicitly.
    const lastSeqText = req.headers["last-event-id"] ?? req.query.lastSeq;
    const lastSeq = lastSeqText === undefined ? undefined : Number(lastSeqText);
    if (lastSeq !== undefined && !isSeq(lastSeq)) {
      return res.status(400).json({ type: "error", reason: "lastSeq must be a whole number >= 0" });
    }

    // These headers tell the browser: "this response never ends, it's a stream".
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write("retry: 1000\n\n"); // if the stream drops, the browser reconnects after 1 s

    // To the router, an HTTP user looks exactly like a WebSocket user:
    // an object with a username and a send() function.
    // Chat messages also get an "id:" line = their seq, so the browser
    // remembers the last one it received (used for automatic sync above).
    const client = {
      protocol: "http",
      username,
      send: (msg) => {
        const idLine = msg.seq ? `id: ${msg.seq}\n` : "";
        res.write(`${idLine}data: ${JSON.stringify(msg)}\n\n`);
      },
    };
    router.addClient(client); // also tells everyone the new online list
    metrics.connectionOpened("http");
    console.log(`[HTTP] ${username} joined (SSE stream)`);

    // Send everything this phone missed while it was offline.
    if (lastSeq !== undefined) {
      for (const missed of store.since(lastSeq, username)) client.send(missed);
    }

    // HEARTBEAT: this stream gets a random id. Every 3 s the server sends
    // {"type":"heartbeat"} and the page answers with POST /api/heartbeat.
    // If the page stays silent for 8 s (airplane mode, Wi-Fi lost ...), we drop
    // the stream, so it leaves the connection count within about 10 s.
    const streamId = crypto.randomBytes(8).toString("hex");
    let closed = false;
    const cleanup = () => {
      if (closed) return; // can be called twice: by drop() and by the "close" event
      closed = true;
      streams.delete(streamId);
      router.removeClient(client);
      metrics.connectionClosed("http");
      console.log(`[HTTP] ${username} disconnected`);
    };
    streams.set(streamId, {
      username,
      lastSeen: Date.now(),
      heartbeat: () => client.send({ type: "heartbeat", t: Date.now() }),
      drop: () => {
        cleanup();
        res.destroy();
      },
    });
    client.send({ type: "welcome", streamId }); // tell the page its stream id

    // Phone closed the page or lost the connection: clean up ONLY this user.
    req.on("close", cleanup);
  });

  // ---------------------------------------------------------------------------
  // HEARTBEAT ANSWER — POST /api/heartbeat   { streamId, t }
  // The page says "my stream is still alive". t = time of the heartbeat we sent,
  // so now - t = the round-trip time over HTTP (for the latency metric).
  // ---------------------------------------------------------------------------
  app.post("/api/heartbeat", (req, res) => {
    const { streamId, t } = req.body || {};
    const stream = streams.get(streamId);
    if (!stream) return res.status(404).json({ type: "error", reason: "unknown stream" });
    stream.lastSeen = Date.now();
    if (typeof t === "number") metrics.recordLatency(Date.now() - t);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // SENDING — POST /api/messages     body = a chat message (JSON)
  // ---------------------------------------------------------------------------
  app.post("/api/messages", (req, res) => {
    const msg = req.body;
    metrics.messageReceived(Buffer.byteLength(JSON.stringify(msg || {})));

    // HTTP requests are separate: no open connection remembers who you are.
    // So every POST carries the login token:  Authorization: Bearer <token>
    const sender = userFromRequest(req);

    const problem = validateMessage(msg, sender);
    if (problem) return res.status(400).json({ type: "error", reason: problem });

    // Give it a number; detect if we already have it (phone retried).
    const { seq, duplicate } = store.accept(msg);
    if (!duplicate) router.deliver(msg); // receiver gets it via WebSocket OR SSE

    // ACK: the HTTP reply itself is the "got it" receipt (also for duplicates,
    // so the phone stops retrying).
    res.json({ type: "ack", id: msg.id, seq });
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