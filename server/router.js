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
  broadcastPresence(); // tell everyone someone joined
}

function removeClient(client) {
  clients.delete(client);
  broadcastPresence(); // tell everyone someone left
}

/** Send the list of online usernames to every connected client. */
function broadcastPresence() {
  const msg = { type: "presence", online: onlineUsers() };
  for (const client of clients) client.send(msg);
}

/**
 * May this user see this message?  (one rule, used for live delivery AND for sync)
 *
 * TODO (Member 4): if msg.to starts with "group:", check group membership here.
 */
function isFor(msg, username) {
  const isForEveryone = msg.to === "all";         // public message
  const isReceiver    = username === msg.to;      // the person it was sent to
  const isSender      = username === msg.from;    // sender sees their own message
  return isForEveryone || isReceiver || isSender;
}

/** Deliver a chat message to every connected client allowed to see it. */
function deliver(msg) {
  msg.serverTime = Date.now(); // when the server received it (useful for latency)

  for (const client of clients) {
    if (isFor(msg, client.username)) {
      client.send(msg);
      metrics.messageSent();
    }
  }
}

/** Usernames of everyone online, without duplicates (same user in 2 tabs = 1 name). */
function onlineUsers() {
  const names = [...clients].map((c) => c.username).filter(Boolean);
  return [...new Set(names)];
}

module.exports = { addClient, removeClient, deliver, onlineUsers, isFor };