/**
 * server/db.js — database (SQLite): users, messages, groups.
 * Owner: Member 4
 *
 * NOT IMPLEMENTED YET — the plan:
 *   - install:  npm install better-sqlite3 bcrypt
 *   - tables:   users(username, password_hash)
 *               messages(id UNIQUE, seq, from_user, to_user, body, sent_at)
 *               groups(name), group_members(group_name, username)
 *   - "id UNIQUE" makes the database itself reject duplicate messages.
 */

module.exports = {};
