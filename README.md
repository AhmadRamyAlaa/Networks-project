# CSEN 503 — Real-Time Client-Server Messaging System

A chat app where a **laptop is the server** and **phones are the clients**,
all on the same Wi-Fi. Phones open a web page served by the laptop.

## How to run
```bash
npm install      # first time only
npm start        # starts the server on port 3000
```
The terminal prints addresses like `http://192.168.1.5:3000`.
Open that on phones connected to the **same Wi-Fi**.

## Folder structure
```
server/
  index.js      entry point: web server + starts both protocols
  websocket.js  Protocol A: WebSocket + JSON          (Member 1)
  http-api.js   Protocol B: HTTP + SSE                (Member 2)
  router.js     decides who receives each message     (shared)
  metrics.js    connection/message counters, /metrics (Member 4)
  db.js         SQLite database                       (Member 4)
client/
  index.html    chat page                             (Member 3)
  app.js        chat logic in the browser             (Member 3)
  style.css     phone-friendly styling                (Member 3)
docs/
  protocol.md   message format all members follow
```

## Team
| Member | Role |
|--------|------|
| Member 1 — Ahmad Ramy | Server core + Protocol A (WebSocket) |
| Member 2 — Reem abdo | Protocol B (HTTP + SSE) + reliability (no loss / no duplicates) |
| Member 3 — Rana Ayman | Client web app (UI) |
| Member 4 — Nabila Mohamed | Database, login, group chat, metrics |
