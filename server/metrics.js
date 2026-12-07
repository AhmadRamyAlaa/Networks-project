/**
 * server/metrics.js — counters for monitoring and debugging.
 * Owner: Member 4
 *
 * Other files call these functions; GET /metrics returns snapshot() as JSON.
 */

const startedAt = Date.now();

const stats = {
  activeConnections: { ws: 0, http: 0 },
  messagesReceived: 0,
  messagesSent: 0,
  bytesReceived: 0,
};

function connectionOpened(protocol) {
  stats.activeConnections[protocol]++;
}

function connectionClosed(protocol) {
  stats.activeConnections[protocol]--;
}

function messageReceived(bytes) {
  stats.messagesReceived++;
  stats.bytesReceived += bytes;
}

function messageSent() {
  stats.messagesSent++;
}

// Round-trip times (ms) measured by the WebSocket heartbeat (ping -> pong).
// We keep the last 50 and show their average.
const latencies = [];

function recordLatency(ms) {
  latencies.push(ms);
  if (latencies.length > 50) latencies.shift();
}

function snapshot() {
  const uptimeSec = (Date.now() - startedAt) / 1000;
  return {
    uptimeSec: Math.round(uptimeSec),
    ...stats,
    // average messages per second since the server started
    messagesPerSec: +(stats.messagesReceived / uptimeSec).toFixed(2),
    // average network round-trip time to the phones (null until measured)
    avgLatencyMs: latencies.length
      ? +(latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1)
      : null,
  };
  // TODO (Member 4): rate over the LAST few seconds and a live HTML dashboard page.
}

module.exports = { connectionOpened, connectionClosed, messageReceived, messageSent, recordLatency, snapshot };
