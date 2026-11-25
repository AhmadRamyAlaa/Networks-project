/**
 * server/index.js — ENTRY POINT of the server (runs on the laptop).
 *
 * What it does:
 *   1. Serves the chat web page (client/ folder) to the phones over HTTP.
 *   2. Starts Protocol A (WebSocket) on the same port.
 *   3. Starts Protocol B (HTTP API) on the same port.
 *   4. Exposes /metrics so we can monitor the server.
 *
 * Run with:  npm start
 */

const path = require("path");
const http = require("http");
const os = require("os");
const express = require("express");

const { startWebSocket } = require("./websocket");
const { registerHttpApi } = require("./http-api");
const metrics = require("./metrics");

const PORT = 3000;

const app = express();
app.use(express.json()); // lets the HTTP API read JSON bodies

// Send the files in client/ (index.html, app.js, style.css) to any browser that asks.
app.use(express.static(path.join(__dirname, "..", "client")));

// Protocol B: HTTP endpoints (owned by Member 2).
registerHttpApi(app);

// Monitoring endpoint (owned by Member 4): open http://<laptop-ip>:3000/metrics
app.get("/metrics", (req, res) => res.json(metrics.snapshot()));

// One HTTP server is shared by Express AND the WebSocket server (same port 3000).
const server = http.createServer(app);
startWebSocket(server);

// "0.0.0.0" = listen on ALL network interfaces, so phones on the Wi-Fi can reach us
// (the default "localhost" would only accept connections from the laptop itself).
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
  console.log("Open one of these on the phones (same Wi-Fi):");
  for (const ip of getLocalIPs()) console.log(`   http://${ip}:${PORT}`);
});

/** Returns the laptop's IPv4 addresses on the local network (e.g. 192.168.1.5). */
function getLocalIPs() {
  const ips = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list) {
      if (net.family === "IPv4" && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}
