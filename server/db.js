/**
 * server/db.js — the DATABASE (SQLite): users, login sessions, messages, groups.
 * Owner: Member 4
 *
 * SQLite keeps everything in ONE file (data/chat.db) on the laptop, so users,
 * groups and the full message history survive a server restart.
 *
 * Tables:
 *   users          username, password hash (never the real password), salt
 *   sessions       login tokens: token -> username
 *   messages       every chat message, numbered by seq (1, 2, 3 ...)
 *   chat_groups    group names
 *   group_members  who is in which group
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const Database = require("better-sqlite3");

const DATA_DIR = path.join(__dirname, "..", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });   // create data/ if it doesn't exist
const db = new Database(path.join(DATA_DIR, "chat.db"));
db.pragma("journal_mode = WAL");                // faster, safe writes

// Create the tables the first time (IF NOT EXISTS = keep them if they're there).
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    username      TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    salt          TEXT NOT NULL,
    created_at    INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token      TEXT PRIMARY KEY,
    username   TEXT NOT NULL REFERENCES users(username),
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    seq         INTEGER PRIMARY KEY AUTOINCREMENT,  -- the message number
    id          TEXT NOT NULL UNIQUE,               -- UNIQUE: the same id can never be stored twice
    from_user   TEXT NOT NULL,
    to_target   TEXT NOT NULL,                      -- "all", a username, or "group:<name>"
    body        TEXT NOT NULL,
    sent_at     INTEGER,
    server_time INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chat_groups (
    name       TEXT PRIMARY KEY,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS group_members (
    group_name TEXT NOT NULL REFERENCES chat_groups(name),
    username   TEXT NOT NULL REFERENCES users(username),
    PRIMARY KEY (group_name, username)
  );
`);

// Prepared statements: SQL written once, reused (faster, and safe from SQL injection
// because values are passed separately with "?", never glued into the SQL text).
const sql = {
  getUser:       db.prepare("SELECT * FROM users WHERE username = ?"),
  insertUser:    db.prepare("INSERT INTO users (username, password_hash, salt, created_at) VALUES (?, ?, ?, ?)"),
  allUsers:      db.prepare("SELECT username FROM users ORDER BY username"),
  insertSession: db.prepare("INSERT INTO sessions (token, username, created_at) VALUES (?, ?, ?)"),
  getSession:    db.prepare("SELECT username FROM sessions WHERE token = ?"),
  deleteSession: db.prepare("DELETE FROM sessions WHERE token = ?"),
  findMessage:   db.prepare("SELECT seq FROM messages WHERE id = ?"),
  insertMessage: db.prepare(`INSERT INTO messages (id, from_user, to_target, body, sent_at, server_time)
                             VALUES (?, ?, ?, ?, ?, ?)`),
  messagesAfter: db.prepare("SELECT * FROM messages WHERE seq > ? ORDER BY seq"),
  countMessages: db.prepare("SELECT COUNT(*) AS n FROM messages"),
  getGroup:      db.prepare("SELECT name FROM chat_groups WHERE name = ?"),
  insertGroup:   db.prepare("INSERT INTO chat_groups (name, created_by, created_at) VALUES (?, ?, ?)"),
  insertMember:  db.prepare("INSERT OR IGNORE INTO group_members (group_name, username) VALUES (?, ?)"),
  isMember:      db.prepare("SELECT 1 FROM group_members WHERE group_name = ? AND username = ?"),
  members:       db.prepare("SELECT username FROM group_members WHERE group_name = ? ORDER BY username"),
  groupsOf:      db.prepare("SELECT group_name FROM group_members WHERE username = ? ORDER BY group_name"),
};

// ---------------------------------------------------------------------------
// Users and passwords
// ---------------------------------------------------------------------------

/** Passwords are never stored. We store scrypt(password + random salt) instead. */
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function userExists(username) {
  return Boolean(sql.getUser.get(username));
}

/** Create an account. Returns false if the username is already taken. */
function createUser(username, password) {
  if (userExists(username)) return false;
  const salt = crypto.randomBytes(16).toString("hex");
  sql.insertUser.run(username, hashPassword(password, salt), salt, Date.now());
  return true;
}

/** true if the password is right for this user. */
function checkPassword(username, password) {
  const user = sql.getUser.get(username);
  if (!user) return false;
  const attempt = Buffer.from(hashPassword(password, user.salt), "hex");
  const stored = Buffer.from(user.password_hash, "hex");
  return crypto.timingSafeEqual(attempt, stored); // compare without leaking timing info
}

function allUsers() {
  return sql.allUsers.all().map((row) => row.username);
}

// ---------------------------------------------------------------------------
// Login sessions (tokens)
// ---------------------------------------------------------------------------

/** After a correct login: a long random token the phone sends instead of the password. */
function createSession(username) {
  const token = crypto.randomBytes(24).toString("hex");
  sql.insertSession.run(token, username, Date.now());
  return token;
}

/** Which user does this token belong to? null if unknown. */
function userForToken(token) {
  if (typeof token !== "string" || !token) return null;
  const row = sql.getSession.get(token);
  return row ? row.username : null;
}

function deleteSession(token) {
  sql.deleteSession.run(token);
}

// ---------------------------------------------------------------------------
// Messages (used by store.js)
// ---------------------------------------------------------------------------

/** seq of a message id we already have, or undefined if it's new. */
function findMessageSeq(id) {
  const row = sql.findMessage.get(id);
  return row ? row.seq : undefined;
}

/** Save a new message; the database gives it the next seq number. */
function insertMessage(msg) {
  const result = sql.insertMessage.run(msg.id, msg.from, msg.to, msg.body, msg.sentAt ?? null, msg.serverTime);
  return Number(result.lastInsertRowid);
}

/** All messages with seq > lastSeq, in the same JSON shape the phones use. */
function messagesAfter(lastSeq) {
  return sql.messagesAfter.all(lastSeq).map((row) => ({
    type: "chat",
    id: row.id,
    from: row.from_user,
    to: row.to_target,
    body: row.body,
    sentAt: row.sent_at,
    serverTime: row.server_time,
    seq: row.seq,
  }));
}

function messageCount() {
  return sql.countMessages.get().n;
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

function groupExists(name) {
  return Boolean(sql.getGroup.get(name));
}

/** Create a group with its creator + members (all in one transaction). Returns the member list. */
const createGroup = db.transaction((name, creator, members) => {
  sql.insertGroup.run(name, creator, Date.now());
  for (const username of new Set([creator, ...members])) sql.insertMember.run(name, username);
  return groupMembers(name);
});

function isMember(groupName, username) {
  return Boolean(sql.isMember.get(groupName, username));
}

function groupMembers(groupName) {
  return sql.members.all(groupName).map((row) => row.username);
}

/** The groups a user is in: [{ name, members: [...] }] */
function groupsOf(username) {
  return sql.groupsOf.all(username).map((row) => ({ name: row.group_name, members: groupMembers(row.group_name) }));
}

module.exports = {
  userExists, createUser, checkPassword, allUsers,
  createSession, userForToken, deleteSession,
  findMessageSeq, insertMessage, messagesAfter, messageCount,
  groupExists, createGroup, isMember, groupMembers, groupsOf,
};
