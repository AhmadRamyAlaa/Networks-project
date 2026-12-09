/**
 * server/router.js — decides WHO receives each message.
 * Shared by both protocols, so a WebSocket user can chat with an HTTP user.
 *
 * The router does not care HOW a client is connected. Every client is just an
 * object with { username, protocol, send(msg) }.
 */

const metrics = require("./metrics");
const db = require("./db");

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
 *   to = "all"           -> everyone
 *   to = "group:<name>"  -> only the group's members
 *   to = "<username>"    -> only that person (+ the sender)
 */
function isFor(msg, username) {
  if (msg.to === "all") return true;
  if (msg.to.startsWith("group:")) return db.isMember(msg.to.slice("group:".length), username);
  return username === msg.to || username === msg.from;
}

/** Deliver a chat message to every connected client allowed to see it. */
function deliver(msg) {
  if (!msg.serverTime) msg.serverTime = Date.now(); // when the server received it
  const bytes = Buffer.byteLength(JSON.stringify(msg));

  for (const client of clients) {
    if (isFor(msg, client.username)) {
      client.send(msg);
      metrics.messageSent(bytes);
    }
  }
}

/** Send a message to specific users (all their open connections), e.g. "you were added to a group". */
function sendToUsers(usernames, msg) {
  for (const client of clients) {
    if (usernames.includes(client.username)) client.send(msg);
  }
}

/** Usernames of everyone online, without duplicates (same user in 2 tabs = 1 name). */
function onlineUsers() {
  const names = [...clients].map((c) => c.username).filter(Boolean);
  return [...new Set(names)];
}

module.exports = { addClient, removeClient, deliver, sendToUsers, onlineUsers, isFor };
