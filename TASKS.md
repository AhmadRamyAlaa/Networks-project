# Team Task Plan

## The big picture
We are building a **mini WhatsApp**: the **laptop is the server** (the "post office"),
and each **phone opens a chat web page** served by the laptop. Every message goes
**phone → laptop → phone**.

```
                    📱 PHONE  ── Member 3 builds the page
                        │
        ┌───────────────┴───────────────┐
   WebSocket (Member 1)          HTTP + SSE (Member 2)
        └───────────────┬───────────────┘
                        ▼
              store.js  (Member 2)    ← seq numbers, no duplicates, sync
                        ▼
              router.js (Member 1)    ← who receives it (+ groups: Member 4)
                        ▼
              db.js     (Member 4)    ← saved forever, login, groups
              metrics   (Member 4)    ← statistics page
```

**Key rule:** the router does not care HOW a phone is connected. Every connected
user is an object `{ username, protocol, send(msg) }`, so WebSocket users and HTTP
users can chat with each other. All messages follow [docs/protocol.md](docs/protocol.md).

---

## 👤 Member 1 — Ahmad — Server core + Protocol A (WebSocket)
Files: `server/index.js`, `server/websocket.js`, `server/router.js`

| # | Task | Why (grading point) |
|---|------|---------------------|
| 1 | ✅ Add name to README | First commit |
| 2 | Private messages: `to: "omar"` goes only to Omar + the sender | Distinct chats |
| 3 | Online users list: send `presence` on join/leave | Member 3 needs it for the contact list |
| 4 | Message validation: reject bad/missing fields with `error` | Correct message encapsulation |
| 5 | Heartbeat ping/pong: drop phones that vanished silently | Gracefully handles closed sockets |
| 6 | Network setup: test on university Wi-Fi, hotspot as backup, README instructions | All clients connect |
| 7 | Performance test: Wi-Fi **near vs far** from the router | 1 of 3 required metrics |
| 8 | PDF section: **Network/Link + Transport layers** | Report |

## 👤 Member 2 — Reem — Protocol B (HTTP + SSE) + reliability
Files: `server/http-api.js`, `server/store.js` (new)

| # | Task | Why (grading point) |
|---|------|---------------------|
| 1 | Add name to README | First commit |
| 2 | `POST /api/messages`: send a message over HTTP | Second protocol (×3) |
| 3 | `GET /api/stream`: receive messages live with Server-Sent Events | Second protocol (×3) |
| 4 | Connect to the router: `router.addClient`, `router.removeClient`, `router.deliver` | WS and HTTP users can chat |
| 5 | **ACK**: server replies "got it" for each message | No message loss |
| 6 | **Sequence numbers** (`seq`) on every message | Ordering + sync |
| 7 | **No duplicates**: ignore a message `id` already seen | No message duplication |
| 8 | **Sync on reconnect**: phone sends `lastSeq`, server sends what it missed | Instant sync after offline |
| 9 | Performance test: **WebSocket vs HTTP** speed | Protocol comparison metric |
| 10 | PDF section: **the two protocols** | Report (×3) |

## 👤 Member 3 — _name_ — Client web app (front end)
Files: `client/index.html`, `client/app.js`, `client/style.css`

| # | Task | Why (grading point) |
|---|------|---------------------|
| 1 | Add name to README | First commit |
| 2 | Screens: login → people & groups list → chat screen | Clean, functional UI |
| 3 | **A separate chat log per person/group** | Distinct chat logs |
| 4 | Switch between WebSocket and HTTP | Shows both protocols in the demo |
| 5 | **Outbox**: keep unsent messages, resend after reconnect | No message loss |
| 6 | Status icons: ⏳ sending → ✓ sent → ❌ failed | Uses Member 2's ACK |
| 7 | Online list with green dots | Uses Member 1's `presence` |
| 8 | Phone-friendly, responsive design | Responsive UI |
| 9 | Measure message latency on the phone | Latency metric |
| 10 | Combine everyone's sections into the **final PDF** | Report |

## 👤 Member 4 — Nabila — Database, login, groups, metrics
Files: `server/db.js`, `server/metrics.js`

| # | Task | Why (grading point) |
|---|------|---------------------|
| 1 | Add name to README | First commit |
| 2 | SQLite database: users, messages, groups tables | Extra feature 1 (×3) |
| 3 | Register + login with hashed passwords | Extra feature 1 (×3) |
| 4 | Save every message, load full history on any device | Extra feature 1 (×3) |
| 5 | Group chat: create group, add members, `to: "group:<name>"` | Extra feature 2 (×3) |
| 6 | Live metrics page: connections, messages/sec, bytes/sec, latency | Real-time metrics |
| 7 | Load-test script: simulate 1, 5, 20, 50 clients | Scalability |
| 8 | Performance tests: scalability + group chat/database comparison | Extra-feature comparison metric |
| 9 | PDF section: **the extra features** | Report (×3) |

---

## Where our work connects
| Shared point | Rule |
|---|---|
| `router.js` | Member 1 owns it. Member 2 adds the `store.js` call; Member 4 adds the `group:` branch. **Tell the team before editing.** |
| `websocket.js` | Member 1 owns it. Later: send Member 2's ACK, check Member 4's login on `hello`. |
| `docs/protocol.md` | Everyone adds **their own section** only. Same JSON format for both protocols. |
| Metrics | `websocket.js` / `http-api.js` call `metrics.*`; Member 4 builds the page. |

## Build order
1. **Member 1:** private messages + online list (the router must work first)
2. **Member 2:** HTTP protocol, in parallel with Member 1
3. **Member 3:** real chat screens using `presence` and `to`
4. **Member 4:** database + login → groups → metrics page
5. **Member 2:** reliability (ACK, seq, sync), connected to both protocols
6. **Everyone:** performance tests + PDF + demo rehearsal

## Git rules
1. `git pull` **before** you start working, every time.
2. Commit and push **small changes often** (at least 2–3 times a week each).
3. Tell the team before editing a file someone else owns.
4. Got a "conflict" message? Stop and ask before doing anything else.

## Before the demo
- Everyone must be able to explain **every** part, not only their own. The TA can ask anyone anything.
- Rehearse the 5-minute demo 2–3 times. Keep a phone hotspot as a Wi-Fi backup.
