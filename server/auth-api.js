/**
 * server/auth-api.js — ACCOUNTS and GROUPS over HTTP (REST).
 * Owner: Member 4
 *
 *   POST /api/register   { username, password }  -> { username, token }
 *   POST /api/login      { username, password }  -> { username, token }
 *   POST /api/logout                             (needs login)
 *   GET  /api/me                                 -> { username }
 *   GET  /api/users                              -> ["ali", "omar", ...]
 *   GET  /api/groups                             -> [{ name, members }]  (my groups)
 *   POST /api/groups     { name, members: [...] } -> { type: "group", name, members }
 *
 * "needs login" = the request must carry the header  Authorization: Bearer <token>
 * The token comes from register/login. The password is sent ONLY to register/login.
 */

const db = require("./db");
const router = require("./router");
const { validateCredentials, validateGroup } = require("./validate");

/** The token from the "Authorization: Bearer <token>" header (or null). */
function tokenFrom(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
}

/** Who is making this request? (null if not logged in) */
function userFromRequest(req) {
  return db.userForToken(tokenFrom(req));
}

/** Express "middleware": stop the request with 401 if not logged in. */
function requireLogin(req, res, next) {
  const username = userFromRequest(req);
  if (!username) return res.status(401).json({ type: "error", reason: "not logged in" });
  req.username = username;
  next();
}

function registerAuthApi(app) {
  // ---- create an account (and log in straight away) ----
  app.post("/api/register", (req, res) => {
    const { username, password } = req.body || {};
    const problem = validateCredentials(username, password);
    if (problem) return res.status(400).json({ type: "error", reason: problem });

    if (!db.createUser(username, password)) {
      return res.status(409).json({ type: "error", reason: "username already taken" });
    }
    console.log(`[AUTH] new user: ${username}`);
    res.json({ username, token: db.createSession(username) });
  });

  // ---- log in: check the password, give back a token ----
  app.post("/api/login", (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== "string" || typeof password !== "string" || !db.checkPassword(username, password)) {
      return res.status(401).json({ type: "error", reason: "wrong username or password" });
    }
    res.json({ username, token: db.createSession(username) });
  });

  app.post("/api/logout", requireLogin, (req, res) => {
    db.deleteSession(tokenFrom(req));
    res.json({ ok: true });
  });

  app.get("/api/me", requireLogin, (req, res) => res.json({ username: req.username }));

  app.get("/api/users", requireLogin, (req, res) => res.json(db.allUsers()));

  // ---- groups ----
  app.get("/api/groups", requireLogin, (req, res) => res.json(db.groupsOf(req.username)));

  app.post("/api/groups", requireLogin, (req, res) => {
    const { name, members } = req.body || {};
    const problem = validateGroup(name, members);
    if (problem) return res.status(400).json({ type: "error", reason: problem });

    const allMembers = db.createGroup(name, req.username, members);
    const notice = { type: "group", name, members: allMembers };
    router.sendToUsers(allMembers, notice); // members who are online see the new group at once
    console.log(`[GROUP] ${req.username} created "${name}" with ${allMembers.join(", ")}`);
    res.json(notice);
  });
}

module.exports = { registerAuthApi, userFromRequest };
