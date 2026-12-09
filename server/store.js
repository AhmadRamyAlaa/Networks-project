/**
 * server/store.js — RELIABILITY: message numbers, no duplicates, history for sync.
 * Owner: Member 2 (persistence added by Member 4)
 *
 * The server's "record book". Every chat message passes through accept() once:
 *   - it gets a sequence number (seq): 1, 2, 3 ...  (like a tracking number)
 *   - a message id seen before is a DUPLICATE (e.g. the phone retried), so it
 *     is not stored or delivered again
 *   - all messages are kept in order, so a phone that was offline can ask
 *     "give me everything after #41" (see since()).
 *
 * The history is stored in the DATABASE (db.js), so it survives server restarts
 * and a user can log in on any device and get the full history.
 */

const db = require("./db");
const router = require("./router");

/**
 * Register a new chat message.
 * @returns {{ seq: number, duplicate: boolean }}
 *   duplicate = true  -> we already have this id: do NOT deliver it again
 */
function accept(msg) {
  const existingSeq = db.findMessageSeq(msg.id);
  if (existingSeq !== undefined) {
    return { seq: existingSeq, duplicate: true };
  }
  msg.serverTime = Date.now();     // when the server received it
  msg.seq = db.insertMessage(msg); // the database gives the next number
  return { seq: msg.seq, duplicate: false };
}

/**
 * Messages this user is allowed to see that are newer than lastSeq.
 * Used when a phone (re)connects: it receives only what it missed.
 * (lastSeq = 0 -> the user's whole history, e.g. after logging in on a new phone)
 */
function since(lastSeq, username) {
  return db.messagesAfter(lastSeq).filter((msg) => router.isFor(msg, username));
}

module.exports = { accept, since };
