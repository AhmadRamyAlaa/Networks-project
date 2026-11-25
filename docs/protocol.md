# Message Protocol (shared contract)

All members must follow this format. Change it only after the whole team agrees.

## Protocol A — WebSocket + JSON
Each WebSocket frame contains **one JSON object** with a `type` field.

| type    | Direction        | Fields                                    | Meaning                      |
|---------|------------------|-------------------------------------------|------------------------------|
| `hello` | phone → server   | `from`                                    | "I am this user"             |
| `chat`  | both directions  | `id`, `from`, `to`, `body`, `sentAt`      | A chat message               |
| `presence` | server → phone | `online` (list of names)               | Who is online right now      |
| `error` | server → phone   | `reason`                                  | The server rejected something |

Example `chat`:
```json
{ "type": "chat", "id": "lx3k9a7f2c", "from": "ali", "to": "all",
  "body": "hi", "sentAt": 1732280000000 }
```
- `id` — created by the sender, unique; used to detect duplicates.
- `to` — `"all"` for now; later a username or `"group:<name>"`.
- `sentAt` — sender's clock in ms; the server adds `serverTime`.

### Planned (not built yet)
- `ack` (server → phone): `{ "type": "ack", "id": "...", "seq": 42 }`
- `sync` (phone → server): `{ "type": "sync", "lastSeq": 41 }`

## Protocol B — HTTP + Server-Sent Events (Member 2, not built yet)
- `POST /api/messages` — body is the same `chat` JSON as above.
- `GET /api/stream?user=ali` — SSE stream; each event's data is a `chat` JSON.
