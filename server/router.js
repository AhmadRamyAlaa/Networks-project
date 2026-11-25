/**
 * server/router.js — decides WHO receives each message.
 * Shared by both protocols, so a WebSocket user can chat with an HTTP user.
 *
 * The router does not care HOW a client is connected. Every client is just an
 * object with { username, protocol, send(msg) }.
 */

const metrics = require("./metrics");

// All currently connected clients.
const clients = new Set();

function addClient(client) {
  clients.add(client);
}

function removeClient(client) {
  clients.delete(client);
}

/**
 * Deliver a chat message.
 * For now: everyone receives every message (one public room).
 *
 * TODO (Member 1): if msg.to is a username, send only to that user + the sender.
 * TODO (Member 4): if msg.to starts with "group:", send to the group's members.
 * TODO (Member 2): give each message a sequence number (seq) and save it, so
 *                  phones that were offline can sync later.
 */
function deliver(msg) {
  msg.serverTime = Date.now(); // when the server received it (useful for latency)

  for (const client of clients) {
    // Decide if this client should receive the message:
    const isForEveryone = msg.to === "all";            // public message
    const isReceiver    = client.username === msg.to;  // the person it was sent to
    const isSender      = client.username === msg.from; // sender sees their own message

    if (isForEveryone || isReceiver || isSender) {
      client.send(msg);
      metrics.messageSent();
    }
  }
}

function onlineUsers() {
  return [...clients].map((c) => c.username);
}

module.exports = { addClient, removeClient, deliver, onlineUsers };
