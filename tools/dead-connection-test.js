/**
 * tools/dead-connection-test.js — how fast does the server notice a phone that VANISHED?
 * Owner: Member 1 (WebSocket heartbeat) + Member 2 (SSE heartbeat)
 *
 * A phone in airplane mode does not close its connection properly: the TCP
 * connection still looks open, it just goes silent. The server must notice by
 * itself (heartbeats) and drop it, so it leaves the online list and the counts.
 *
 * For each protocol this opens COUNT "silent" clients, all at the same time:
 *   - WebSocket: logs in with "hello", then never answers the server's pings
 *     (autoPong: false = the library does NOT answer "pong" for us).
 *   - HTTP (SSE): opens the event stream, then never answers the heartbeats
 *     (no POST /api/heartbeat).
 * We measure: client goes silent -> the server closes the connection.
 *
 * Usage (server must be running):
 *   node tools/dead-connection-test.js                   -> localhost:3000, 10 clients each
 *   node tools/dead-connection-test.js 192.168.1.7:3000 20
 * (It registers test users "deadNNNN_..." because the server requires a login.)
 */

const http = require("http");
const WebSocket = require("ws");

const HOST = process.argv[2] || "localhost:3000";
const COUNT = Number(process.argv[3]) || 10;
const RUN = Math.floor(Math.random() * 100000); // makes test names unique per run
const LIMIT_MS = 30000; // give up if the server has not dropped a client after 30 s

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function registerUser(username) {
  const res = await fetch(`http://${HOST}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: "deadtest" }),
  });
  return (await res.json()).token;
}

/** A WebSocket client that logs in, then never answers pings. Resolves with ms until dropped. */
async function silentWebSocket(token) {
  const socket = new WebSocket(`ws://${HOST}`, { autoPong: false });
  await new Promise((resolve, reject) => { socket.on("open", resolve); socket.on("error", reject); });
  socket.send(JSON.stringify({ type: "hello", token }));
  const silentSince = performance.now();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("WebSocket client was never dropped")), LIMIT_MS);
    socket.on("close", () => { clearTimeout(timer); resolve(performance.now() - silentSince); });
  });
}

/** An SSE client that opens the stream, then never answers heartbeats. Resolves with ms until dropped. */
function silentSse(token) {
  return new Promise((resolve, reject) => {
    http.get(`http://${HOST}/api/stream?token=${token}`, (res) => {
      const silentSince = performance.now();
      const timer = setTimeout(() => reject(new Error("SSE client was never dropped")), LIMIT_MS);
      res.resume(); // read and ignore the events (heartbeats are NOT answered)
      res.on("close", () => { clearTimeout(timer); resolve(performance.now() - silentSince); });
    }).on("error", reject);
  });
}

/** average / min / max of a list of milliseconds, in seconds */
function summary(name, times) {
  const s = times.map((t) => t / 1000);
  return {
    protocol: name,
    clients: s.length,
    "avg s": +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2),
    "min s": +Math.min(...s).toFixed(2),
    "max s": +Math.max(...s).toFixed(2),
  };
}

(async () => {
  console.log(`Dead-connection test -> ${HOST}, ${COUNT} silent clients per protocol\n`);
  const wsTokens = [];
  const sseTokens = [];
  for (let i = 0; i < COUNT; i++) {
    wsTokens.push(await registerUser(`dead${RUN}_ws${i}`));
    sseTokens.push(await registerUser(`dead${RUN}_sse${i}`));
  }
  // Start the clients at random moments within 4 s, so they go silent at different
  // points of the server's heartbeat timer (like real phones would).
  const start = (fn, token) => sleep(Math.random() * 4000).then(() => fn(token));
  const [wsTimes, sseTimes] = await Promise.all([
    Promise.all(wsTokens.map((t) => start(silentWebSocket, t))),
    Promise.all(sseTokens.map((t) => start(silentSse, t))),
  ]);
  console.table([summary("WebSocket", wsTimes), summary("HTTP (SSE)", sseTimes)]);
  process.exit(0);
})().catch((err) => {
  console.log("Test failed:", err.message, "\nIs the server running at", HOST, "?");
  process.exit(1);
});
