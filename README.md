# CSEN 503 — Real-Time Client-Server Messaging System

A chat app where a **laptop is the server** and **phones are the clients**,
all on the same Wi-Fi. Phones open a web page served by the laptop.

## How to run
Requires **Node.js 18, 20 or 22** (the SQLite package has no ready-made build for newer versions).
```bash
npm install      # first time only
npm start        # starts the server on port 3000
```
The terminal prints addresses like `http://192.168.1.5:3000`.
Open that on phones connected to the **same Wi-Fi**, then register an account.

- Live metrics: `http://localhost:3000/dashboard.html`
- The database is the file `data/chat.db`. Delete the `data/` folder (server stopped) to start empty.

If phones can't open the page: allow Node.js through the Windows firewall
(for *Private* and *Public* networks), and make sure the hotspot does not
block devices from reaching each other (client isolation).

## Design document
The 3-page design document (protocols, extra features, performance results) is
[`docs/Design-Document.pdf`](docs/Design-Document.pdf).

## Features
- Two protocols that can chat with each other: **WebSocket** and **HTTP + Server-Sent Events**
  (switch with the WS / HTTP button)
- Register / log in (salted scrypt password hashes, login tokens)
- Public room, private chats and **group chats**, each with its own chat log
- Reliability: sequence numbers, ACKs, resend from an outbox, no duplicates,
  sync of missed messages after going offline
- Full history stored in SQLite: it survives restarts and loads on any device
- Online list, heartbeats that drop dead connections within ~10 s
- Chat search, date separators, unread counts, dark mode
- Live metrics dashboard, protocol benchmark, load test and dead-connection test

## Performance tools (server must be running)
```bash
node tools/protocol-benchmark.js <laptop-ip>:3000 50     # WebSocket vs HTTP round-trip time
node tools/load-test.js <laptop-ip>:3000 2,5,10,20,50    # delivery time vs group size
node tools/dead-connection-test.js <laptop-ip>:3000 10   # time to drop a vanished phone
```
Use `localhost:3000` on the server laptop itself, or the laptop's Wi-Fi address
from a second laptop. The tools register test users in the database.
Our results are in the design document.

## Folder structure
```
server/
  index.js               entry point: web server + starts both protocols (Member 1)
  websocket.js           Protocol A: WebSocket + JSON                    (Member 1)
  router.js              decides who receives each message               (Member 1)
  validate.js            checks every message before it is handled       (Member 1)
  http-api.js            Protocol B: HTTP + SSE                          (Member 2)
  store.js               reliability: seq numbers, duplicates, sync      (Member 2)
  db.js                  SQLite database                                 (Member 4)
  auth-api.js            register, login, groups (REST)                  (Member 4)
  metrics.js             connection/message counters, /metrics           (Member 4)
client/
  index.html             chat page                                       (Member 3)
  app.js                 chat logic in the browser                       (Member 3)
  transport.js           WebSocket and HTTP connections, auto-reconnect  (Member 3)
  style.css              phone-friendly styling, dark mode               (Member 3)
  dashboard.html         live metrics page                               (Member 4)
tools/
  protocol-benchmark.js  WebSocket vs HTTP speed                         (Member 2)
  load-test.js           scalability: delivery time vs group size        (Member 4)
  dead-connection-test.js  time to detect a vanished phone             (Member 1)
docs/
  Design-Document.pdf    design document (protocols, features, performance)
```

## Team
| Member | Role |
|--------|------|
| Member 1 — Ahmad Ramy | Server core + Protocol A (WebSocket) |
| Member 2 — Reem abdo | Protocol B (HTTP + SSE) + reliability (no loss / no duplicates) |
| Member 3 — Rana Ayman | Client web app (UI) |
| Member 4 — Nabila Mohamed | Database, login, group chat, metrics |
