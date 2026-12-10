/**
 * tools/load-test.js — SCALABILITY test: how does the server behave with more users?
 * Owner: Member 4
 *
 * For each size N (2, 5, 10, 20, 50 by default; a group needs at least 2 people):
 *   1. register N test users and connect them all with WebSocket
 *   2. put them all in one GROUP (our extra feature)
 *   3. user #1 sends 20 messages to the group, one after another, and we measure:
 *        - ACK time:      send -> server's "ack" comes back to the sender
 *        - delivery time: send -> the LAST of the N members has received it
 *
 * Delivery time grows with N because the server sends one copy per member
 * (fan-out). That is our "performance under varying numbers of connections"
 * metric AND the comparison for the group-chat feature.
 *
 * Usage (server must be running):
 *   node tools/load-test.js                         -> localhost:3000
 *   node tools/load-test.js 192.168.1.7:3000        -> another laptop over Wi-Fi
 *   node tools/load-test.js localhost:3000 2,10,100 -> your own sizes
 */

const WebSocket = require("ws");

const HOST = process.argv[2] || "localhost:3000";
const SIZES = (process.argv[3] || "2,5,10,20,50").split(",").map(Number).filter((n) => n >= 2);
const MESSAGES = 20;
const TIMEOUT_MS = 5000; // give up on a message after 5 s (instead of waiting forever)
const RUN = Math.floor(Math.random() * 100000); // makes test names unique per run

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const average = (list) => list.reduce((a, b) => a + b, 0) / list.length;

async function post(path, body, token) {
  const res = await fetch(`http://${HOST}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return res.json();
}

/** Register a user and open a logged-in WebSocket for it. */
async function connectUser(username) {
  const { token } = await post("/api/register", { username, password: "loadtest" });
  const socket = new WebSocket(`ws://${HOST}`);
  await new Promise((resolve, reject) => { socket.on("open", resolve); socket.on("error", reject); });
  socket.send(JSON.stringify({ type: "hello", token }));
  return { username, token, socket };
}

async function runSize(n) {
  const users = [];
  for (let i = 0; i < n; i++) users.push(await connectUser(`load${RUN}_${n}_${i}`));
  const group = `load ${RUN} ${n}`;
  const created = await post("/api/groups", { name: group, members: users.slice(1).map((u) => u.username) }, users[0].token);
  if (created.type === "error") throw new Error(`could not create the group: ${created.reason}`);
  await sleep(300); // let everything settle

  const ackTimes = [];
  const deliveryTimes = [];
  for (let m = 0; m < MESSAGES; m++) {
    const id = `${group}-${m}`;
    const start = performance.now();
    let received = 0;
    let ackAt = 0;

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`message ${m} not delivered to all ${n} clients within ${TIMEOUT_MS} ms`)), TIMEOUT_MS);
      const onMessage = (data) => {
        const msg = JSON.parse(data);
        if (msg.type === "error") return reject(new Error(`server error: ${msg.reason}`));
        if (msg.id !== id) return;
        if (msg.type === "ack") ackAt = performance.now();
        if (msg.type === "chat" && ++received === n) {           // the last member got it
          deliveryTimes.push(performance.now() - start);
          clearTimeout(timer);
          for (const u of users) u.socket.off("message", onMessage);
          resolve();
        }
      };
      for (const u of users) u.socket.on("message", onMessage);
      users[0].socket.send(JSON.stringify({
        type: "chat", id, from: users[0].username, to: `group:${group}`, body: "load test", sentAt: Date.now(),
      }));
    });
    if (!ackAt) await sleep(20); // the ack can arrive just after the last delivery
    ackTimes.push((ackAt || performance.now()) - start);
  }

  for (const u of users) u.socket.close();
  return {
    "clients (group size)": n,
    messages: MESSAGES,
    "avg ACK ms": +average(ackTimes).toFixed(2),
    "avg delivery to ALL ms": +average(deliveryTimes).toFixed(2),
    "max delivery ms": +Math.max(...deliveryTimes).toFixed(2),
  };
}

(async () => {
  console.log(`Load test -> ${HOST}, group sizes ${SIZES.join(", ")}, ${MESSAGES} messages each\n`);
  const results = [];
  for (const n of SIZES) {
    process.stdout.write(`  testing ${n} clients...`);
    results.push(await runSize(n));
    console.log(" done");
  }
  console.log();
  console.table(results);
  process.exit(0);
})().catch((err) => {
  console.log("\nLoad test failed:", err.message, "\nIs the server running at", HOST, "?");
  process.exit(1);
});
