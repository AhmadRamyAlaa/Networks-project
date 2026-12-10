/**
 * server/websocket.js — PROTOCOL A: WebSocket + JSON messages.
 * Owner: Member 1
 *
 * A WebSocket is a TCP connection that stays OPEN, so the server can push
 * messages to the phone at any moment (no need for the phone to ask).
 *
 * Every message is a JSON text frame, see the design document (docs/Design-Document.pdf) for the format.
 */

const { WebSocketServer } = require("ws");
const router = require("./router");
const metrics = require("./metrics");
const { validateMessage } = require("./validate");
const store = require("./store");
const db = require("./db");

function startWebSocket(httpServer) {
  // Attach to the existing HTTP server, so WebSocket uses the same port (3000).
  const wss = new WebSocketServer({ server: httpServer });

  wss.on("connection", (socket, req) => {
    const ip = req.socket.remoteAddress;
    console.log(`[WS] phone connected from ${ip}`);
    metrics.connectionOpened("ws");

    // Each connected phone becomes a "client" object the router can send to.
    const client = {
      protocol: "ws",
      username: null, // filled in when the phone sends a "hello" message
      send: (msg) => {
        // Only send if the socket is still open (avoids crashing on a dead phone).
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
      },
    };

    // Heartbeat: this phone is alive now. Every "pong" answer marks it alive again.
    // The time from our ping to its pong = the network round-trip time (latency).
    socket.isAlive = true;
    socket.on("pong", () => {
      socket.isAlive = true;
      if (socket.pingSentAt) metrics.recordLatency(Date.now() - socket.pingSentAt);
    });

    socket.on("message", (data) => {
      metrics.messageReceived(data.length);

      // 1. Decode: text -> JavaScript object. Bad JSON must NOT crash the server.
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        client.send({ type: "error", reason: "invalid JSON" });
        return;
      }

      // 2. Check the message is complete and correct (rules in validate.js).
      const problem = validateMessage(msg, client.username);
      if (problem) {
        client.send({ type: "error", reason: problem });
        return; // stop here: bad messages are never delivered
      }

      // 3. Handle the message according to its "type".
      if (msg.type === "hello") {
        // Who is this? Look up the login token in the database.
        const username = db.userForToken(msg.token);
        if (!username) {
          client.send({ type: "error", reason: "not logged in" });
          return;
        }
        client.username = username;
        router.addClient(client);
        console.log(`[WS] ${client.username} joined`);

        // SYNC: if the phone says which message it has last, send everything
        // it missed while offline (no refresh needed).
        if (msg.lastSeq !== undefined) {
          for (const missed of store.since(msg.lastSeq, client.username)) client.send(missed);
        }
      } else if (msg.type === "chat") {
        // Give it a number; detect if we already have it (phone retried).
        const { seq, duplicate } = store.accept(msg);

        // ACK: "got it" receipt, sent even for duplicates, so the phone
        // stops retrying (its first ACK was probably lost).
        client.send({ type: "ack", id: msg.id, seq });

        if (!duplicate) router.deliver(msg); // never deliver the same message twice
      }
    });

    // Phone closed the page / lost Wi-Fi: clean up ONLY this client.
    // Other phones keep working.
    socket.on("close", () => {
      console.log(`[WS] ${client.username || ip} disconnected`);
      router.removeClient(client);
      metrics.connectionClosed("ws");
    });

    socket.on("error", (err) => console.log(`[WS] socket error: ${err.message}`));
  });

  // Heartbeat: every 4 seconds, for every phone:
  //  1. a WebSocket "ping" frame (the browser answers "pong" by itself).
  //     No answer since the previous ping = the phone vanished (airplane mode,
  //     Wi-Fi lost, battery died) without closing properly, so we drop it.
  //     -> a dead phone disappears from the connection count within 4-8 s.
  //  2. a tiny {"type":"heartbeat"} message. The PAGE expects one every few
  //     seconds; if they stop, it knows its connection silently died and
  //     reconnects by itself (and then gets the messages it missed).
  const HEARTBEAT_MS = 4000; // 2 missed checks = dropped within 8 s (rubric: about 10 s)
  const timer = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        console.log("[WS] no answer to ping, dropping dead connection");
        socket.terminate(); // triggers the "close" event above, which cleans up
        continue;
      }
      socket.isAlive = false; // must answer with "pong" before the next check
      socket.pingSentAt = Date.now();
      socket.ping();
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "heartbeat" }));
    }
  }, HEARTBEAT_MS);

  // Stop the timer if the WebSocket server ever shuts down.
  wss.on("close", () => clearInterval(timer));
}

module.exports = { startWebSocket };