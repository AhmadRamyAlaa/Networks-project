/**
 * server/index.js — ENTRY POINT of the server (runs on the laptop).
 *
 * What it does:
 *   1. Serves the chat web page (client/ folder) to the phones over HTTP.
 *   2. Starts Protocol A (WebSocket) on the same port.
 *   3. Starts Protocol B (HTTP API) on the same port.
 *   4. Accounts + groups API (register, login, groups).
 *   5. Exposes /metrics (JSON) and /dashboard.html (live page) for monitoring.
 *
 * Run with:  npm start
 */

const path = require("path");
const http = require("http");
const os = require("os");
const express = require("express");

const { startWebSocket } = require("./websocket");
const { registerHttpApi } = require("./http-api");
const { registerAuthApi } = require("./auth-api");
const metrics = require("./metrics");
const router = require("./router");
const db = require("./db");

const PORT = 3000;

const app = express();
app.use(express.json()); // lets the HTTP API read JSON bodies

// Send the files in client/ (index.html, app.js, style.css) to any browser that asks.
app.use(express.static(path.join(__dirname, "..", "client")));

// Accounts + groups (owned by Member 4).
registerAuthApi(app);

// Protocol B: HTTP endpoints (owned by Member 2).
registerHttpApi(app);

// Monitoring (owned by Member 4): JSON at /metrics, live page at /dashboard.html
app.get("/metrics", (req, res) => {
  res.json({
    ...metrics.snapshot(),
    onlineUsers: router.onlineUsers(),
    registeredUsers: db.allUsers().length,
    storedMessages: db.messageCount(),
  });
});

// One HTTP server is shared by Express AND the WebSocket server (same port 3000).
const server = http.createServer(app);

// If the port is taken (usually: the server is ALREADY running in another
// terminal), print a clear message instead of a scary crash.
// Registered BEFORE startWebSocket so it runs first.
server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.log(`Port ${PORT} is already in use: the server is probably already running`);
    console.log("in another terminal. Stop it there (Ctrl + C) or just use that one.");
  } else {
    console.log("Server error:", err.message);
  }
  process.exit(1);
});

startWebSocket(server);

// "0.0.0.0" = listen on ALL network interfaces, so phones on the Wi-Fi can reach us
// (the default "localhost" would only accept connections from the laptop itself).
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
  const ips = getLocalIPs();
  if (ips.length === 0) {
    console.log("No Wi-Fi address found. Is this laptop connected to Wi-Fi/hotspot?");
    console.log("Find it manually: Windows -> ipconfig | Mac -> ipconfig getifaddr en0");
    return;
  }
  console.log("Open one of these on the phones (same Wi-Fi):");
  for (const ip of ips) console.log(`   http://${ip}:${PORT}`);
});

/** Returns the laptop's IPv4 addresses on the local network (e.g. 192.168.1.5). */
function getLocalIPs() {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list) {
      // Some Node versions say "IPv4", others say 4 (a number) — accept both.
      const isIPv4 = net.family === "IPv4" || net.family === 4;
      if (isIPv4 && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}
