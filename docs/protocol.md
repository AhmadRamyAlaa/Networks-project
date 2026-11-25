# Message Protocol (shared contract)

All members must follow this format. Change it only after the whole team agrees.

## Protocol A — WebSocket + JSON
Each WebSocket frame contains **one JSON object** with a `type` field.

| type    | Direction        | Fields                                    | Meaning                      |
|---------|------------------|-------------------------------------------|------------------------------|
| `hello` | phone → server   | `from`, optional `lastSeq`                | "I am this user" (+ sync)    |
| `chat`  | both directions  | `id`, `from`, `to`, `body`, `sentAt` (+ `seq` from server) | A chat message |
| `ack`   | server → phone   | `id`, `seq`                               | "Got your message" receipt   |
| `presence` | server → phone | `online` (list of names)               | Who is online right now      |
| `error` | server → phone   | `reason`                                  | The server rejected something |

Example `chat`:
```json
{ "type": "chat", "id": "lx3k9a7f2c", "from": "ali", "to": "all",
  "body": "hi", "sentAt": 1732280000000 }
```
- `id` — created by the sender, unique; used to detect duplicates.
- `to` — `"all"` or a username; later `"group:<name>"`.
- `sentAt` — sender's clock in ms; the server adds `serverTime` and `seq`.

## Protocol B — HTTP + Server-Sent Events
- `POST /api/messages` — body is the same `chat` JSON as above.
  The reply is the ACK: `{ "type": "ack", "id": "...", "seq": 42 }`.
- `GET /api/stream?user=ali` — SSE stream. Each event is
  `id: <seq>` + `data: <same JSON as Protocol A>`.
  Optional `?lastSeq=41` to sync; on automatic reconnect the browser sends the
  `Last-Event-ID` header itself.

## Reliability (both protocols, `server/store.js`)
| Rule | How |
|------|-----|
| **Ordering** | The server gives every new chat message a sequence number `seq` (1, 2, 3 …). |
| **No loss** | The server answers every chat with an `ack`. No ACK → the phone sends again. |
| **No duplication** | Same `id` again → not stored or delivered again; the original `ack` is re-sent. The page also ignores an `id` it already shows. |
| **Sync after offline** | The phone sends its last `seq` (`hello.lastSeq` / `Last-Event-ID`); the server sends every message after it that the user may see. |