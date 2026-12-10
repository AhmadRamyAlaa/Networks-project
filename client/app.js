/**
 * client/app.js — the chat app that runs in the phone's browser.
 * Owner: Member 3 (login + groups added by Member 4)
 *
 * Screens: login/register -> chat list -> one chat. Works with BOTH protocols
 * (transport.js); the user can switch while chatting.
 *
 * Reliability on the phone side:
 *   - OUTBOX: every message we send waits in `outbox` until the server's ACK
 *     arrives. It is sent again after a reconnect, or if no ACK comes in 3 s.
 *     (The server ignores the copies thanks to the message id.)
 *   - Icons:  ⏳ waiting for ACK   ✓ the server has it   ❌ rejected
 *   - Every message id is shown only once (no duplicates on screen).
 *   - lastSeq = the highest message number we have. It is sent when we
 *     (re)connect, so the server sends only what we missed. After logging in
 *     it starts at 0, so the user gets their FULL history from the database.
 */

const $ = (id) => document.getElementById(id);

const EVERYONE = "all";  // chat key of the public room ("to": "all")
const GROUP = "group:";  // chat keys of groups look like "group:team"
const RETRY_MS = 3000;   // resend a message if no ACK after 3 seconds

const state = {
  me: "",                 // my username
  token: "",              // login token (sent instead of the password)
  transport: null,        // WsTransport or HttpTransport
  lastSeq: 0,             // highest message number received (for sync)
  users: [],              // every registered username
  online: [],             // usernames online now (from "presence")
  groups: new Map(),      // group name -> list of members
  chats: new Map(),       // chat key -> { messages: [], unread: 0 }
  openChat: null,         // chat key on screen, or null when the list is shown
  outbox: new Map(),      // message id -> { msg, lastTry }  (waiting for ACK)
  byId: new Map(),        // message id -> message  (no duplicates, status updates)
};

// ======================================================================
// 1. Login / register and connecting
// ======================================================================

/** Call the accounts API. Returns the JSON reply (throws with the server's reason on error). */
async function api(path, body) {
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${state.token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const reply = await res.json();
  if (!res.ok) throw new Error(reply.reason || "request failed");
  return reply;
}

/** Log in (or register) with what the user typed. */
async function login(register) {
  const username = $("name-input").value.trim();
  const password = $("password-input").value;
  $("login-error").textContent = "";
  try {
    const reply = await api(register ? "/api/register" : "/api/login", { username, password });
    remember("token", reply.token);
    await enterApp(reply.username, reply.token);
  } catch (err) {
    $("login-error").textContent = err.message;
  }
}

$("join-btn").onclick = () => login(false);
$("register-btn").onclick = () => login(true);
$("password-input").onkeydown = (event) => {
  if (event.key === "Enter") login(false);
};

/** After a successful login: load users + groups, connect, show the list. */
async function enterApp(username, token) {
  state.me = username;
  state.token = token;
  const protocol = document.querySelector('input[name="protocol"]:checked').value;
  remember("protocol", protocol);

  state.users = await api("/api/users");
  for (const group of await api("/api/groups")) state.groups.set(group.name, group.members);

  $("me").textContent = username;
  showScreen("list-screen");
  renderList();
  startTransport(protocol);
}

$("logout-btn").onclick = async () => {
  try { await api("/api/logout", {}); } catch { /* already logged out */ }
  forget("token");
  location.reload(); // simplest way to clear everything and show the login screen
};

// Opening the page again: if we still have a valid token, skip the login screen.
(async function autoLogin() {
  const savedProtocol = recall("protocol");
  if (savedProtocol) document.querySelector(`input[value="${savedProtocol}"]`).checked = true;
  const token = recall("token");
  if (!token) return;
  state.token = token;
  try {
    const me = await api("/api/me");
    await enterApp(me.username, token);
  } catch {
    forget("token"); // token no longer valid: stay on the login screen
  }
})();

/** Open a connection with the chosen protocol ("ws" or "http"). */
function startTransport(protocol) {
  const transport = protocol === "http" ? new HttpTransport() : new WsTransport();
  transport.onOpen = () => {
    setStatus("online");
    // Just (re)connected: send everything that is still waiting for an ACK.
    for (const entry of state.outbox.values()) entry.lastTry = 0;
    flushOutbox();
    // We may have been added to a group while offline: reload our groups.
    refreshGroups();
  };
  transport.onClose = () => setStatus("offline — reconnecting…");
  transport.onMessage = handleServerMessage;

  state.transport = transport;
  $("protocol-btn").textContent = transport.label;
  transport.connect(state.token, () => state.lastSeq);
}

// The WS / HTTP button: switch protocol without losing anything.
$("protocol-btn").onclick = () => {
  const old = state.transport;
  old.onClose = () => {}; // ignore the old connection from now on
  old.onMessage = () => {};
  old.close();
  const next = old.label === "WS" ? "http" : "ws";
  remember("protocol", next);
  startTransport(next);
};

// ======================================================================
// 2. Messages coming FROM the server
// ======================================================================

function handleServerMessage(msg) {
  if (msg.type === "chat") {
    state.lastSeq = Math.max(state.lastSeq, msg.seq || 0);
    const mine = msg.from === state.me;
    if (mine) state.outbox.delete(msg.id); // the server has it
    addMessage(msg, mine ? "sent" : "received");
  } else if (msg.type === "ack") {
    state.outbox.delete(msg.id);           // stop resending this one
    setMessageStatus(msg.id, "sent");
  } else if (msg.type === "presence") {
    state.online = msg.online;
    for (const name of msg.online) if (!state.users.includes(name)) state.users.push(name); // new users
    renderList();
    renderChatHeader();
  } else if (msg.type === "group") {
    state.groups.set(msg.name, msg.members); // we were added to a new group
    renderList();
  } else if (msg.type === "error") {
    if (msg.reason === "not logged in") {   // token no longer valid
      forget("token");
      location.reload();
      return;
    }
    if (msg.id) {
      state.outbox.delete(msg.id);
      setMessageStatus(msg.id, "failed");
    }
    setStatus("⚠️ " + msg.reason);
  }
}

// ======================================================================
// 3. Sending messages (with the outbox)
// ======================================================================

$("send-form").onsubmit = (event) => {
  event.preventDefault(); // stop the page from reloading
  const body = $("msg-input").value; // EXACTLY as typed: spaces, new lines, quotes, \n ...
  if (!body.trim() || !state.openChat) return;

  const msg = {
    type: "chat",
    id: makeId(),          // unique id: lets the server drop duplicates
    from: state.me,
    to: state.openChat,    // "all", a username, or "group:<name>"
    body,
    sentAt: Date.now(),
  };
  addMessage(msg, "pending");                       // show it now with ⏳
  state.outbox.set(msg.id, { msg, lastTry: 0 });    // keep it until the ACK
  flushOutbox();
  $("msg-input").value = "";
  autoGrow();
};

// Enter = send on a computer (Shift+Enter = new line).
// On phones Enter makes a new line and the Send button sends.
const isTouchScreen = matchMedia("(pointer: coarse)").matches;
$("msg-input").onkeydown = (event) => {
  if (event.key === "Enter" && !event.shiftKey && !isTouchScreen) {
    event.preventDefault();
    $("send-form").requestSubmit();
  }
};

/** Make the message box grow with its text (up to ~5 lines). */
function autoGrow() {
  const box = $("msg-input");
  box.style.height = "auto";
  box.style.height = box.scrollHeight + "px";
}
$("msg-input").oninput = autoGrow;

// The network came back (e.g. airplane mode off): reconnect NOW instead of
// waiting, so the missed messages arrive right away.
window.addEventListener("online", () => {
  if (state.transport) state.transport.restart();
});
// The phone was unlocked / the tab shown again: check the connection is alive.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.transport) state.transport.checkAlive();
});

/** Send every outbox message that was never sent or got no ACK for 3 s. */
function flushOutbox() {
  if (!state.transport || !state.transport.isOpen) return;
  const now = Date.now();
  for (const entry of state.outbox.values()) {
    if (now - entry.lastTry >= RETRY_MS) {
      entry.lastTry = now;
      state.transport.send(entry.msg);
    }
  }
}
setInterval(flushOutbox, 1000); // check the outbox every second

// ======================================================================
// 4. Groups
// ======================================================================

/** Reload my groups from the server (e.g. I was added to one while offline). */
async function refreshGroups() {
  try {
    for (const group of await api("/api/groups")) state.groups.set(group.name, group.members);
    renderList();
  } catch { /* offline: we'll try again on the next reconnect */ }
}

$("new-group-btn").onclick = () => {
  $("new-group-form").hidden = false;
  $("group-name-input").focus();
};
$("cancel-group-btn").onclick = () => {
  $("new-group-form").hidden = true;
};

$("new-group-form").onsubmit = async (event) => {
  event.preventDefault();
  const name = $("group-name-input").value.trim();
  const members = $("group-members-input").value.split(",").map((m) => m.trim()).filter(Boolean);
  $("group-error").textContent = "";
  try {
    const group = await api("/api/groups", { name, members });
    state.groups.set(group.name, group.members);
    $("new-group-form").reset();
    $("new-group-form").hidden = true;
    openChat(GROUP + group.name);
  } catch (err) {
    $("group-error").textContent = err.message;
  }
};

// ======================================================================
// 5. Storing messages in separate chats
// ======================================================================

/** Which conversation does a message belong to? */
function chatKeyOf(msg) {
  if (msg.to === EVERYONE || msg.to.startsWith(GROUP)) return msg.to; // a room
  return msg.from === state.me ? msg.to : msg.from;                   // the OTHER person
}

const isRoom = (key) => key === EVERYONE || key.startsWith(GROUP);
const displayName = (key) =>
  key === EVERYONE ? "Everyone" : key.startsWith(GROUP) ? key.slice(GROUP.length) : key;

function getChat(key) {
  if (!state.chats.has(key)) state.chats.set(key, { messages: [], unread: 0 });
  return state.chats.get(key);
}

/** Add a message to its chat, or just update its status if we already have it. */
function addMessage(msg, status) {
  if (state.byId.has(msg.id)) {           // already on screen: no duplicate
    if (status === "sent") setMessageStatus(msg.id, "sent");
    return;
  }
  msg.status = status;
  state.byId.set(msg.id, msg);
  const key = chatKeyOf(msg);
  const chat = getChat(key);
  chat.messages.push(msg);
  // A message from a group we don't know yet: fetch our groups so it shows in the list.
  if (key.startsWith(GROUP) && !state.groups.has(displayName(key))) refreshGroups();
  if (key !== state.openChat && msg.from !== state.me) chat.unread++;
  renderList();
  if (key === state.openChat) {
    const mine = msg.from === state.me;
    const reading = !isAtBottom();   // the user scrolled up to read older messages
    renderLog(mine);                 // my own message: always scroll down
    if (reading && !mine) $("jump-btn").hidden = false;
  }
}

function setMessageStatus(id, status) {
  const msg = state.byId.get(id);
  if (!msg || msg.status === status || msg.status === "received") return;
  msg.status = status;
  if (chatKeyOf(msg) === state.openChat) renderLog();
}

// ======================================================================
// 6. Drawing the screens
// ======================================================================

function showScreen(id) {
  for (const screen of document.querySelectorAll(".screen")) screen.hidden = screen.id !== id;
}

/** Time of the newest message in a chat (0 if the chat is empty). */
function lastActivity(key) {
  const messages = getChat(key).messages;
  const last = messages[messages.length - 1];
  return last ? last.sentAt || last.serverTime || 0 : 0;
}

/**
 * The chat list: "Everyone" always first, then the chats with messages
 * (newest first), then the rest: my groups, then every other user (A–Z).
 * The search box keeps only the chats whose name contains what was typed.
 */
function renderList() {
  const groups = [...state.groups.keys()].sort().map((name) => GROUP + name);
  const people = new Set([...state.users, ...state.online]);
  for (const key of state.chats.keys()) if (!isRoom(key)) people.add(key);
  people.delete(state.me);
  const others = [...groups, ...[...people].sort()];
  const active = others.filter((key) => lastActivity(key) > 0)
    .sort((a, b) => lastActivity(b) - lastActivity(a));
  const quiet = others.filter((key) => lastActivity(key) === 0);

  const search = $("search-input").value.trim().toLowerCase();
  const keys = [EVERYONE, ...active, ...quiet]
    .filter((key) => displayName(key).toLowerCase().includes(search));
  $("no-results").hidden = keys.length > 0;

  const list = $("chat-list");
  list.innerHTML = "";
  for (const key of keys) {
    const chat = getChat(key);
    const last = chat.messages[chat.messages.length - 1];
    const isGroup = key.startsWith(GROUP);
    const isOnline = state.online.includes(key);

    const li = document.createElement("li");
    li.onclick = () => openChat(key);
    li.innerHTML = `
      <span class="avatar"></span>
      <span class="info"><strong></strong><small></small></span>
      ${chat.unread ? `<span class="badge">${chat.unread}</span>` : ""}`;
    // textContent (not innerHTML) for user text, so nobody can inject HTML
    const avatar = li.querySelector(".avatar");
    avatar.textContent = key === EVERYONE ? "#" : displayName(key)[0].toUpperCase();
    avatar.classList.toggle("group", isGroup);
    avatar.classList.toggle("online", !isRoom(key) && isOnline);
    li.querySelector("strong").textContent = displayName(key);
    li.querySelector("small").textContent = last
      ? `${last.from === state.me ? "You" : last.from}: ${last.body}`
      : key === EVERYONE ? "Public room"
      : isGroup ? `Group · ${(state.groups.get(displayName(key)) || []).join(", ")}`
      : isOnline ? "online" : "offline";
    list.appendChild(li);
  }
  updateTitle();
}

/** Show the number of unread messages in the browser tab, e.g. "(3) CSEN 503 Chat". */
function updateTitle() {
  let unread = 0;
  for (const chat of state.chats.values()) unread += chat.unread;
  document.title = (unread ? `(${unread}) ` : "") + "CSEN 503 Chat";
}

$("search-input").oninput = renderList;

function openChat(key) {
  state.openChat = key;
  getChat(key).unread = 0;
  updateTitle();
  showScreen("chat-screen");
  renderChatHeader();
  renderLog(true);
  $("msg-input").focus();
}

$("back-btn").onclick = () => {
  state.openChat = null;
  showScreen("list-screen");
  renderList();
};

function renderChatHeader() {
  const key = state.openChat;
  if (!key) return;
  $("chat-title").textContent = displayName(key);
  $("chat-subtitle").textContent =
    key === EVERYONE ? `${state.online.length} online`
    : key.startsWith(GROUP) ? (state.groups.get(displayName(key)) || []).join(", ")
    : state.online.includes(key) ? "online" : "offline";
}

const STATUS_ICON = { pending: "⏳", sent: "✓", failed: "❌" };

/** Is the message list scrolled (almost) to the newest message? */
function isAtBottom() {
  const log = $("log");
  return log.scrollHeight - log.scrollTop - log.clientHeight < 60;
}

/** "Today", "Yesterday" or the date, for the line between days. */
function formatDay(ms) {
  const day = new Date(ms).toDateString();
  if (day === new Date().toDateString()) return "Today";
  if (day === new Date(Date.now() - 86400000).toDateString()) return "Yesterday";
  return new Date(ms).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/**
 * Draw all messages of the open chat, with a date line where a new day starts.
 * Scrolls to the newest message only if `toBottom` is true or the user was
 * already at the bottom; otherwise it keeps the user's place (addMessage then
 * shows the "↓ New messages" button).
 */
function renderLog(toBottom = false) {
  const log = $("log");
  const stayDown = toBottom || isAtBottom();
  const oldScroll = log.scrollTop;
  log.innerHTML = "";
  let lastDay = "";
  for (const msg of getChat(state.openChat).messages) {
    const time = msg.sentAt || msg.serverTime;
    const day = time ? new Date(time).toDateString() : lastDay;
    if (day !== lastDay) {
      const line = document.createElement("div");
      line.className = "day";
      line.textContent = formatDay(time);
      log.appendChild(line);
      lastDay = day;
    }

    const mine = msg.from === state.me;
    const bubble = document.createElement("div");
    bubble.className = "msg " + (mine ? "mine" : "theirs");

    if (!mine && isRoom(state.openChat)) {  // in rooms/groups, show who wrote it
      const sender = document.createElement("span");
      sender.className = "sender";
      sender.textContent = msg.from;
      bubble.appendChild(sender);
    }
    const text = document.createElement("span");
    text.className = "body";
    text.dir = "auto";          // Arabic is shown right-to-left automatically
    text.textContent = msg.body;
    bubble.appendChild(text);

    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = formatTime(msg.sentAt || msg.serverTime) + (mine ? " " + STATUS_ICON[msg.status] : "");
    bubble.appendChild(meta);
    log.appendChild(bubble);
  }
  if (stayDown) {
    log.scrollTop = log.scrollHeight; // scroll to the newest message
    $("jump-btn").hidden = true;
  } else {
    log.scrollTop = oldScroll;        // keep the user's place
  }
}

$("jump-btn").onclick = () => {
  $("log").scrollTop = $("log").scrollHeight;
  $("jump-btn").hidden = true;
};
// Scrolling down to the newest message by hand also hides the button.
$("log").onscroll = () => {
  if (isAtBottom()) $("jump-btn").hidden = true;
};

// ======================================================================
// 7. Small helpers
// ======================================================================

function setStatus(text) {
  $("status").textContent = `${text} · ${state.transport ? state.transport.label : ""}`;
}

function formatTime(ms) {
  return ms ? new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
}

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Remember small things (login token, protocol) in this browser.
// try/catch: some private-mode browsers block storage; the app still works.
function remember(key, value) { try { localStorage.setItem(key, value); } catch {} }
function recall(key) { try { return localStorage.getItem(key); } catch { return null; } }
function forget(key) { try { localStorage.removeItem(key); } catch {} }
