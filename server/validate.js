/**
 * server/validate.js — checks that a message is complete and correct
 * BEFORE the server handles it.
 * Owner: Member 1 (accounts + groups rules added by Member 4)
 *
 * Shared by both protocols (WebSocket and HTTP), so the rules are in ONE place.
 * Every function returns null if OK, or a text explaining the problem.
 */

const db = require("./db");

const MAX_BODY = 1000;     // longest allowed chat message (characters)
const MAX_MEMBERS = 50;    // largest group
const NAME_RULE = /^[A-Za-z0-9_.-]{2,30}$/;          // usernames: 2-30 letters/digits/_ . -
const GROUP_RULE = /^[A-Za-z0-9 _.-]{2,30}$/;        // group names may also contain spaces

/** true if value is a non-empty piece of text */
function isText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/** true if value is a whole number 0, 1, 2 ... (a message sequence number) */
function isSeq(value) {
  return Number.isInteger(value) && value >= 0;
}

/**
 * Check a message from the phone.
 * @param msg       the decoded JSON message
 * @param username  who this connection is logged in as (null if not logged in yet)
 */
function validateMessage(msg, username) {
  // The message must be a JSON object like { ... }, not a number or text.
  if (typeof msg !== "object" || msg === null) return "message must be a JSON object";

  if (msg.type === "hello") {
    // We identify the user by their login token, not by a name they type.
    if (!isText(msg.token)) return "hello needs a login token";
    // Optional: the last message number this phone already has (for sync).
    if (msg.lastSeq !== undefined && !isSeq(msg.lastSeq)) {
      return "lastSeq must be a whole number >= 0";
    }
    return null; // OK
  }

  if (msg.type === "chat") {
    if (!username) return "not logged in";
    for (const field of ["id", "from", "to", "body"]) {
      if (!isText(msg[field])) return `missing or empty field: ${field}`;
    }
    // Nobody can pretend to be someone else.
    if (msg.from !== username) return "'from' does not match your name";
    if (msg.body.length > MAX_BODY) return `message too long (max ${MAX_BODY})`;
    // The receiver must exist: everyone, a group you are in, or a registered user.
    if (msg.to.startsWith("group:")) {
      if (!db.isMember(msg.to.slice("group:".length), username)) return "you are not in this group";
    } else if (msg.to !== "all" && !db.userExists(msg.to)) {
      return `unknown user: ${msg.to}`;
    }
    return null; // OK
  }

  return `unknown type: ${msg.type}`;
}

/** Rules for registering / logging in. */
function validateCredentials(username, password) {
  if (!isText(username) || !NAME_RULE.test(username)) {
    return "username: 2-30 letters, digits, _ . - (no spaces)";
  }
  if (username === "all") return "this username is reserved";
  if (typeof password !== "string" || password.length < 4) return "password: at least 4 characters";
  if (password.length > 100) return "password too long";
  return null;
}

/** Rules for creating a group. */
function validateGroup(name, members) {
  if (!isText(name) || !GROUP_RULE.test(name)) return "group name: 2-30 letters, digits, spaces, _ . -";
  if (db.groupExists(name)) return "a group with this name already exists";
  if (!Array.isArray(members) || members.length === 0) return "add at least one member";
  if (members.length > MAX_MEMBERS) return `too many members (max ${MAX_MEMBERS})`;
  for (const member of members) {
    if (typeof member !== "string" || !db.userExists(member)) return `unknown user: ${member}`;
  }
  return null;
}

module.exports = { validateMessage, validateCredentials, validateGroup, isSeq };
