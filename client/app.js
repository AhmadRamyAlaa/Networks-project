/**
 * client/app.js — chat logic that runs in the phone's browser.
 * Owner: Member 3
 *
 * Flow:  user types a name -> connect WebSocket -> send "hello"
 *        -> send/receive "chat" messages (format: docs/protocol.md)
 */

let socket = null;
let myName = "";
let lastSeq = 0;            // highest message number we have (sent in "hello" for sync)
const shownIds = new Set(); // ids already on screen, so a message is never shown twice

const $ = (id) => document.getElementById(id);

// ---- Screen 1: join ----
$("join-btn").onclick = () => {
  myName = $("name-input").value.trim();
  if (!myName) return;
  $("login-screen").hidden = true;
  $("chat-screen").hidden = false;
  $("me").textContent = myName;
  connect();
};

// ---- Connect to the server (Protocol A: WebSocket) ----
function connect() {
  // location.host = the laptop's "ip:port" we loaded this page from.
  socket = new WebSocket(`ws://${location.host}`);

  socket.onopen = () => {
    setStatus("online");
    socket.send(JSON.stringify({ type: "hello", from: myName, lastSeq }));
  };

  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === "chat" && !shownIds.has(msg.id)) {
      shownIds.add(msg.id);
      lastSeq = Math.max(lastSeq, msg.seq || 0);
      showMessage(msg);
    }
    if (msg.type === "presence") setStatus("online: " + msg.online.join(", "));
    if (msg.type === "error") {
      console.warn("server error:", msg.reason);
      setStatus("⚠️ " + msg.reason); // show it on screen too, so problems are visible
    }
  };

  socket.onclose = () => {
    setStatus("offline — reconnecting…");
    // Try again in 2 seconds (e.g. after Wi-Fi comes back).
    setTimeout(connect, 2000);
    // TODO (Member 3): queue unsent messages and resend them after reconnect.
  };
}

// ---- Send a message ----
$("send-form").onsubmit = (event) => {
  event.preventDefault(); // stop the page from reloading
  const body = $("msg-input").value.trim();
  if (!body || socket.readyState !== WebSocket.OPEN) return;

  socket.send(JSON.stringify({
    type: "chat",
    id: makeId(),     // unique id, later used to detect duplicates
    from: myName,
    to: "all",
    body,
    sentAt: Date.now(),
  }));
  $("msg-input").value = "";
};

// ---- UI helpers ----
function showMessage(msg) {
  const p = document.createElement("p");
  p.className = msg.from === myName ? "mine" : "theirs";
  // textContent (not innerHTML) so nobody can inject HTML/scripts into our page
  p.textContent = `${msg.from}: ${msg.body}`;
  $("log").appendChild(p);
  $("log").scrollTop = $("log").scrollHeight; // auto-scroll to newest
}

function setStatus(text) {
  $("status").textContent = text;
}

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}