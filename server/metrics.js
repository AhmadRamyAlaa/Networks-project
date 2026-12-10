/**
 * server/metrics.js — live numbers for monitoring and debugging.
 * Owner: Member 4
 *
 * Other files call these functions when something happens; GET /metrics returns
 * snapshot() as JSON and client/dashboard.html shows it live.
 *
 * Rates (messages/second, bytes/second) are measured over the LAST 10 SECONDS,
 * using one "bucket" of counters per second (the last 60 seconds are kept).
 */

const startedAt = Date.now();
const RATE_WINDOW = 10;  // seconds used for "per second" rates
const KEEP_SECONDS = 60; // seconds of history kept for the dashboard chart

const totals = {
  activeConnections: { ws: 0, http: 0 },
  messagesReceived: 0, // frames/requests that arrived at the server
  messagesSent: 0,     // chat messages delivered to phones
  bytesReceived: 0,
  bytesSent: 0,
};

const buckets = []; // [{ second, received, sent, bytesIn, bytesOut }] oldest -> newest

// Round-trip times (ms) measured by the heartbeats (WebSocket ping -> pong,
// HTTP heartbeat -> answer). We keep the last 50 and show their average.
const latencies = [];

function recordLatency(ms) {
  latencies.push(ms);
  if (latencies.length > 50) latencies.shift();
}

/** The counters for the current second (created when the second starts). */
function currentBucket() {
  const second = Math.floor(Date.now() / 1000);
  let bucket = buckets[buckets.length - 1];
  if (!bucket || bucket.second !== second) {
    bucket = { second, received: 0, sent: 0, bytesIn: 0, bytesOut: 0 };
    buckets.push(bucket);
    while (buckets.length > KEEP_SECONDS) buckets.shift(); // forget old seconds
  }
  return bucket;
}

function connectionOpened(protocol) {
  totals.activeConnections[protocol]++;
}

function connectionClosed(protocol) {
  totals.activeConnections[protocol]--;
}

function messageReceived(bytes = 0) {
  totals.messagesReceived++;
  totals.bytesReceived += bytes;
  const b = currentBucket();
  b.received++;
  b.bytesIn += bytes;
}

function messageSent(bytes = 0) {
  totals.messagesSent++;
  totals.bytesSent += bytes;
  const b = currentBucket();
  b.sent++;
  b.bytesOut += bytes;
}

/** Everything as one JSON-friendly object. */
function snapshot() {
  const now = Math.floor(Date.now() / 1000);

  // One entry per second for the last 60 s (0 for seconds with no traffic).
  const bySecond = new Map(buckets.map((b) => [b.second, b]));
  const history = [];
  for (let s = now - KEEP_SECONDS + 1; s <= now; s++) {
    const b = bySecond.get(s);
    history.push({ second: s, received: b ? b.received : 0, sent: b ? b.sent : 0 });
  }

  // Rates over the last RATE_WINDOW complete seconds.
  const recent = buckets.filter((b) => b.second >= now - RATE_WINDOW && b.second < now);
  const sum = (key) => recent.reduce((total, b) => total + b[key], 0);

  return {
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    ...totals,
    rates: {
      receivedPerSec: +(sum("received") / RATE_WINDOW).toFixed(2),
      sentPerSec: +(sum("sent") / RATE_WINDOW).toFixed(2),
      bytesInPerSec: Math.round(sum("bytesIn") / RATE_WINDOW),
      bytesOutPerSec: Math.round(sum("bytesOut") / RATE_WINDOW),
    },
    avgLatencyMs: latencies.length
      ? +(latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1)
      : null,
    history,
  };
}

module.exports = { connectionOpened, connectionClosed, messageReceived, messageSent, recordLatency, snapshot };
