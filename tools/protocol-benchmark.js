/**
 * tools/protocol-benchmark.js — compares Protocol A (WebSocket) vs Protocol B (HTTP).
 * Owner: Member 2
 *
 * For each protocol it sends COUNT chat messages, one after another, and measures
 * the time from "send" until the server's ACK comes back (round-trip time).
 *
 * Usage (the server must be running):
 *   node tools/protocol-benchmark.js                       -> localhost:3000, 50 messages
 *   node tools/protocol-benchmark.js 192.168.1.7:3000 100  -> another laptop over Wi-Fi
 *
 * Run it from a SECOND laptop over Wi-Fi for realistic numbers for the report.
 * (It registers a test user "benchNNNN" because the server requires a login.)
 */

const http = require("http");
const WebSocket = require("ws");

const HOST = process.argv[2] || "localhost:3000";
const COUNT = Number(process.argv[3]) || 50;
const USER = "bench" + Math.floor(Math.random() * 10000); // unique test user name

let TOKEN = ""; // login token, filled in by registerTestUser()
let counter = 0;
const newId = () => `${USER}-${Date.now()}-${counter++}`;
const chat = () => ({ type: "chat", id: newId(), from: USER, to: USER, body: "benchmark" });

/** average / min / max of a list of milliseconds */
function summary(name, times) {
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  return {
    protocol: name,
    messages: times.length,
    "avg ms": +avg.toFixed(2),
    "min ms": +Math.min(...times).toFixed(2),
    "max ms": +Math.max(...times).toFixed(2),
  };
}

// ---- Protocol A: WebSocket — send a frame, wait for the "ack" frame ----
function benchWebSocket() {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://${HOST}`);
    const times = [];
    let sentAt = 0;

    const sendNext = () => {
      if (times.length === COUNT) {
        socket.close();
        return resolve(summary("WebSocket", times));
      }
      sentAt = performance.now();
      socket.send(JSON.stringify(chat()));
    };

    socket.on("error", reject);
    socket.on("open", () => {
      socket.send(JSON.stringify({ type: "hello", token: TOKEN }));
      setTimeout(sendNext, 200); // give the server a moment to register us
    });
    socket.on("message", (data) => {
      const msg = JSON.parse(data);
      if (msg.type === "ack") {
        times.push(performance.now() - sentAt);
        sendNext();
      }
    });
  });
}

// ---- Protocol B: HTTP — one POST per message; the reply is the ACK ----
function postMessage(msg) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(msg);
    const [hostname, port] = HOST.split(":");
    const req = http.request(
      { hostname, port, path: "/api/messages", method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body),
                   Authorization: `Bearer ${TOKEN}` } },
      (res) => { res.resume(); res.on("end", resolve); }
    );
    req.on("error", reject);
    req.end(body);
  });
}

async function benchHttp() {
  // HTTP users must have a stream open to be "online" (see http-api.js).
  const stream = await new Promise((resolve, reject) => {
    http.get(`http://${HOST}/api/stream?token=${TOKEN}`, resolve).on("error", reject);
  });
  stream.resume(); // read and ignore the incoming events
  await new Promise((r) => setTimeout(r, 200));

  const times = [];
  for (let i = 0; i < COUNT; i++) {
    const start = performance.now();
    await postMessage(chat());
    times.push(performance.now() - start);
  }
  stream.destroy();
  return summary("HTTP (POST)", times);
}

/** The server needs a logged-in user: register a fresh test user and keep its token. */
async function registerTestUser() {
  const res = await fetch(`http://${HOST}/api/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: USER, password: "benchmark" }),
  });
  TOKEN = (await res.json()).token;
}

(async () => {
  console.log(`Benchmark: ${COUNT} messages per protocol -> server ${HOST}\n`);
  await registerTestUser();
  const results = [await benchWebSocket(), await benchHttp()];
  console.table(results);
  const [ws, httpRes] = results.map((r) => r["avg ms"]);
  const [fast, slow] = ws <= httpRes ? ["WebSocket", "HTTP"] : ["HTTP", "WebSocket"];
  console.log(`${fast} was ${(Math.max(ws, httpRes) / Math.min(ws, httpRes)).toFixed(1)}x faster than ${slow} on average.`);
  process.exit(0);
})().catch((err) => {
  console.log("Benchmark failed:", err.message, "\nIs the server running at", HOST, "?");
  process.exit(1);
});