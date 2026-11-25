/**
 * server/validate.js — checks that a message is complete and correct
 * BEFORE the server handles it.
 * Owner: Member 1
 *
 * Shared by both protocols (WebSocket and HTTP), so the rules are in ONE place.
 * Returns null if the message is OK, or a text explaining the problem.
 */

const MAX_BODY = 1000; // longest allowed chat message (characters)
const MAX_NAME = 30;   // longest allowed username

/** true if value is a non-empty piece of text */
function isText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/** true if value is a whole number 0, 1, 2 ... (a message sequence number) */
function isSeq(value) {
  return Number.isInteger(value) && value >= 0;
}

/**
 * @param msg      the decoded JSON message
 * @param username  who this connection logged in as (null if no hello yet)
 */
function validateMessage(msg, username) {
  // The message must be a JSON object like { ... }, not a number or text.
  if (typeof msg !== "object" || msg === null) return "message must be a JSON object";

  if (msg.type === "hello") {
    if (!isText(msg.from)) return "hello needs a 'from' name";
    if (msg.from.length > MAX_NAME) return `name too long (max ${MAX_NAME})`;
    // Optional: the last message number this phone already has (for sync).
    if (msg.lastSeq !== undefined && !isSeq(msg.lastSeq)) {
      return "lastSeq must be a whole number >= 0";
    }
    return null; // OK
  }

  if (msg.type === "chat") {
    if (!username) return "send hello before chatting";
    for (const field of ["id", "from", "to", "body"]) {
      if (!isText(msg[field])) return `missing or empty field: ${field}`;
    }
    // Nobody can pretend to be someone else.
    if (msg.from !== username) return "'from' does not match your name";
    if (msg.body.length > MAX_BODY) return `message too long (max ${MAX_BODY})`;
    return null; // OK
  }

  return `unknown type: ${msg.type}`;
}

module.exports = { validateMessage, isSeq };