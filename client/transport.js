/**
 * client/transport.js — the two ways the page can talk to the server.
 * Owner: Member 3
 *
 * Both classes have the SAME methods, so app.js does not care which protocol
 * is used (it just calls transport.send(...)):
 *
 *   connect(token, getLastSeq) open the connection, say who we are; reconnects
 *                              by itself if the connection drops
 *   send(msg)                  send one chat message (a JS object)
 *   restart()                  drop the connection (even if it LOOKS open) and reconnect now
 *   checkAlive()               restart if the server has been silent too long,
 *                              or if connecting takes too long
 *   close()                    disconnect for good (e.g. when switching protocol)
 *   isOpen                     true while connected
 *
 * app.js sets three callbacks:  onOpen(), onClose(), onMessage(msg)
 *
 * WHY "silent too long"? After airplane mode a phone's connection can die
 * WITHOUT the browser noticing: it still looks open but nothing arrives.
 * The server sends a {"type":"heartbeat"} every few seconds, so if we hear
 * NOTHING for 10 s we know the connection is dead and reconnect (and the
 * server then sends the messages we missed).
 * Also, a reconnect attempt can get stuck on an old dead connection, so an
 * attempt that hasn't succeeded after 5 s is cancelled and tried again.
 */

const RECONNECT_MS = 2000; // wait 2 s before reconnecting after a drop
const SILENCE_MS = 10000;  // nothing from the server for 10 s = dead connection
const CONNECT_LIMIT_MS = 5000; // a connection attempt taking longer than 5 s is stuck
const WATCH_MS = 2000;     // how often we check for silence
const REQUEST_LIMIT_MS = 5000; // give up on an HTTP request after 5 s
// (a request stuck on a dead connection would otherwise block the browser's
//  few connection slots forever, and the stream could never reconnect)

/** Protocol A: one WebSocket connection, used in both directions. */
class WsTransport {
  constructor() {
    this.label = "WS";
    this.isOpen = false;
    this.stopped = false; // true after close(): never reconnect again
    this.lastHeard = 0;   // when we last received anything from the server
    this.connectingSince = 0; // when the current connection attempt started (0 = connected)
    this.watchdog = setInterval(() => this.checkAlive(), WATCH_MS);
  }

  connect(token, getLastSeq) {
    this.token = token;
    this.getLastSeq = getLastSeq;
    this.stopped = false;
    this.connectingSince = Date.now();
    const socket = new WebSocket(`ws://${location.host}`);
    this.socket = socket;

    socket.onopen = () => {
      // Say who we are (login token) + the last message number we have
      // (the server then sends what we missed).
      socket.send(JSON.stringify({ type: "hello", token, lastSeq: getLastSeq() }));
      this.isOpen = true;
      this.connectingSince = 0;
      this.lastHeard = Date.now();
      this.onOpen();
    };
    socket.onmessage = (event) => {
      this.lastHeard = Date.now();
      const msg = JSON.parse(event.data);
      if (msg.type !== "heartbeat") this.onMessage(msg); // heartbeats only prove we're alive
    };
    socket.onclose = () => {
      if (socket !== this.socket) return; // an old connection we already replaced
      this.isOpen = false;
      this.onClose();
      // Connection lost (Wi-Fi, server restart...): try again in 2 seconds.
      setTimeout(() => {
        if (!this.stopped && socket === this.socket) this.connect(token, getLastSeq);
      }, RECONNECT_MS);
    };
  }

  restart() {
    if (this.stopped || !this.token) return;
    const old = this.socket;
    this.socket = null;
    if (old) {
      old.onopen = old.onmessage = old.onclose = null; // forget the old connection completely
      try { old.close(); } catch { /* already dead */ }
    }
    this.isOpen = false;
    this.onClose();
    this.connect(this.token, this.getLastSeq);
  }

  checkAlive() {
    const now = Date.now();
    const silent = this.isOpen && now - this.lastHeard > SILENCE_MS;
    const stuck = !this.isOpen && this.connectingSince && now - this.connectingSince > CONNECT_LIMIT_MS;
    if (silent || stuck) this.restart();
  }

  send(msg) {
    if (this.isOpen) this.socket.send(JSON.stringify(msg));
  }

  close() {
    this.stopped = true;
    this.isOpen = false;
    clearInterval(this.watchdog);
    if (this.socket) this.socket.close();
  }
}

/**
 * Protocol B: HTTP.
 *   receiving = one Server-Sent Events stream (EventSource) that stays open
 *   sending   = a new POST request for every message; the reply is the ACK
 */
class HttpTransport {
  constructor() {
    this.label = "HTTP";
    this.isOpen = false;
    this.stopped = false;
    this.lastHeard = 0;
    this.connectingSince = 0;
    this.watchdog = setInterval(() => this.checkAlive(), WATCH_MS);
  }

  connect(token, getLastSeq) {
    this.token = token; // also needed for every POST
    this.getLastSeq = getLastSeq;
    this.stopped = false;
    this.connectingSince = Date.now();
    // EventSource can't send headers, so the token goes in the URL.
    const url = `/api/stream?token=${encodeURIComponent(token)}&lastSeq=${getLastSeq()}`;
    const stream = new EventSource(url);
    this.stream = stream;

    stream.onopen = () => {
      this.isOpen = true;
      this.connectingSince = 0;
      this.lastHeard = Date.now();
      this.onOpen();
    };
    stream.onmessage = (event) => {
      this.lastHeard = Date.now();
      const msg = JSON.parse(event.data);
      if (msg.type === "welcome") this.streamId = msg.streamId;   // our stream's id
      else if (msg.type === "heartbeat") this.answerHeartbeat(msg); // "I'm still here"
      else this.onMessage(msg);
    };
    stream.onerror = () => {
      if (stream !== this.stream) return; // an old stream we already replaced
      this.isOpen = false;
      if (!this.connectingSince) this.connectingSince = Date.now(); // the browser is retrying
      this.onClose();
      // Usually the browser reconnects by itself (and sends Last-Event-ID so the
      // server knows what we missed). If it gave up completely, we retry ourselves.
      if (stream.readyState === EventSource.CLOSED) {
        setTimeout(() => {
          if (!this.stopped && stream === this.stream) this.connect(token, getLastSeq);
        }, RECONNECT_MS);
      }
    };
  }

  /** Answer the server's heartbeat; it drops streams that stay silent for 8 s. */
  answerHeartbeat(msg) {
    fetch("/api/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ streamId: this.streamId, t: msg.t }),
      signal: AbortSignal.timeout(REQUEST_LIMIT_MS),
    }).catch(() => { /* offline: the server will drop us, we'll reconnect */ });
  }

  restart() {
    if (this.stopped || !this.token) return;
    const old = this.stream;
    this.stream = null;
    if (old) {
      old.onopen = old.onmessage = old.onerror = null;
      old.close();
    }
    this.isOpen = false;
    this.onClose();
    this.connect(this.token, this.getLastSeq);
  }

  checkAlive() {
    const now = Date.now();
    const silent = this.isOpen && now - this.lastHeard > SILENCE_MS;
    const stuck = !this.isOpen && this.connectingSince && now - this.connectingSince > CONNECT_LIMIT_MS;
    if (silent || stuck) this.restart();
  }

  async send(msg) {
    if (!this.isOpen) return;
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.token}` },
        body: JSON.stringify(msg),
        signal: AbortSignal.timeout(REQUEST_LIMIT_MS),
      });
      const reply = await res.json(); // { type: "ack", ... } or { type: "error", ... }
      // Hand it to app.js exactly like a WebSocket message. Errors get the
      // message id so app.js knows WHICH message was rejected.
      this.onMessage({ ...reply, id: reply.id || msg.id });
    } catch {
      // Network problem: nothing to do, the message stays in the outbox
      // and app.js will send it again.
    }
  }

  close() {
    this.stopped = true;
    this.isOpen = false;
    clearInterval(this.watchdog);
    if (this.stream) this.stream.close();
  }
}
