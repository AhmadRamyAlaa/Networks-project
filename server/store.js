/**
 * server/store.js — RELIABILITY: message numbers, no duplicates, history for sync.
 * Owner: Member 2
 *
 * The server's "record book". Every chat message passes through accept() once:
 *   - it gets a sequence number (seq): 1, 2, 3 ...  (like a tracking number)
 *   - a message id seen before is a DUPLICATE (e.g. the phone retried), so it
 *     is not stored or delivered again
 *   - all messages are kept in order, so a phone that was offline can ask
 *     "give me everything after #41" (see since()).
 *
 * Note: this history lives in memory, so it is lost when the server restarts.
 *       Member 4's database (db.js) will make it permanent.
 */

const router = require("./router");

const history = [];         // every accepted chat message, in seq order
const seqById = new Map();  // message id -> its seq  (to detect duplicates)
let nextSeq = 1;            // the number the next new message will get

/**
 * Register a new chat message.
 * @returns {{ seq: number, duplicate: boolean }}
 *   duplicate = true  -> we already have this id: do NOT deliver it again
 */
function accept(msg) {
  if (seqById.has(msg.id)) {
    return { seq: seqById.get(msg.id), duplicate: true };
  }
  msg.seq = nextSeq++;
  seqById.set(msg.id, msg.seq);
  history.push(msg);
  return { seq: msg.seq, duplicate: false };
}

/**
 * Messages this user is allowed to see that are newer than lastSeq.
 * Used when a phone (re)connects: it receives only what it missed.
 */
function since(lastSeq, username) {
  return history.filter((msg) => msg.seq > lastSeq && router.isFor(msg, username));
}

module.exports = { accept, since };