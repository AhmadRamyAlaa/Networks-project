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

function snapshot() {
  const uptimeSec = (Date.now() - startedAt) / 1000;
  return {
    uptimeSec: Math.round(uptimeSec),
    ...stats,
    // average messages per second since the server started
    messagesPerSec: +(stats.messagesReceived / uptimeSec).toFixed(2),
  };
  // TODO (Member 4): rate over the LAST few seconds, average latency, and a
  //                  nice live HTML dashboard page.
}

module.exports = { connectionOpened, connectionClosed, messageReceived, messageSent, snapshot };
