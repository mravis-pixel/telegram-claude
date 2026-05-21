# Telegram Claude Bot — Design Spec

**Date:** 2026-05-21  
**Status:** Approved

## Overview

A standalone Telegram bot that relays messages to Claude API and responds back. Runs 24/7 as a persistent Node.js service on Render. Supports text, photos, and document attachments. Maintains per-chat conversation history in Turso (remote libSQL).

## Architecture

```
Telegram ←──polling──→ Grammy bot (Node/TS on Render)
                              │
                    ┌─────────┼──────────┐
                    ▼         ▼          ▼
                 Turso    Claude API   Telegram
               (history)  (claude-    file servers
                          sonnet-4-6)  (photos/docs)
```

Single Node.js process deployed as a Render Background Worker (no HTTP port). Grammy uses long-polling (`getUpdates`) to receive messages.

## Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js (TypeScript) |
| Telegram library | Grammy |
| AI | Anthropic SDK — `claude-sonnet-4-6` |
| Database | Turso (libSQL) via `@libsql/client` |
| Hosting | Render Background Worker |

## Data Model

```sql
CREATE TABLE messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id    TEXT    NOT NULL,
  role       TEXT    NOT NULL,  -- 'user' | 'assistant'
  content    TEXT    NOT NULL,  -- JSON-encoded string or content block array
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_messages_chat ON messages(chat_id, created_at);
```

- `content` stores plain text for text messages; JSON-encoded `MessageParam["content"]` array for multimodal messages (photos, docs with captions).
- Last 20 messages for `chat_id` are fetched on each request and passed as `messages[]` to Claude.
- No user table. `chat_id` is the Telegram user/chat identifier.

## Message Handling

### Text message
1. Append `{role: "user", content: text}` to Turso
2. Fetch last 20 messages for `chat_id`
3. Call Claude API with full history
4. Append `{role: "assistant", content: response}` to Turso
5. Reply via Grammy

### Photo message
1. Download highest-resolution photo variant from Telegram file servers
2. Convert to base64
3. Build content block array: `[{type: "image", source: {type: "base64", media_type, data}}, {type: "text", text: caption || ""}]`
4. Store JSON in `content` column, persist to Turso
5. Call Claude API with history → reply

### Document message
1. Download file (reject if >20MB with user message)
2. Detect type by MIME or extension:
   - PDF, plain text, source code → extract text, pass as `{type: "text"}` block
   - Image formats (PNG, JPG, WEBP, GIF) → treat as photo flow
   - Unsupported binary → reply "Cannot parse this file type: `<ext>`"
3. Include filename and caption in content
4. Store, call Claude, reply

## Security

- `ALLOWED_CHAT_ID` env var — bot silently ignores all messages from any other `chat_id`
- Bot token stored as Render environment secret, never in code or repo

## Error Handling

| Scenario | Behavior |
|---|---|
| Claude API error | Send `⚠️ Claude error: <message>` to user |
| File >20MB | Send `⚠️ File too large (max 20MB)` to user |
| Unsupported file type | Send `⚠️ Cannot parse this file type: <ext>` |
| Turso connection error | Log error, call Claude without history (graceful degradation) |
| Unhandled rejection | Log to stderr, keep process alive |

## Environment Variables

| Variable | Source |
|---|---|
| `TELEGRAM_BOT_TOKEN` | @BotFather on Telegram |
| `ANTHROPIC_API_KEY` | console.anthropic.com |
| `TURSO_DATABASE_URL` | Turso dashboard |
| `TURSO_AUTH_TOKEN` | Turso dashboard |
| `ALLOWED_CHAT_ID` | Your Telegram numeric user ID |

## Repository Structure

```
telegram-claude-bot/
├── src/
│   ├── index.ts       # Grammy bot setup, message handlers, startup
│   ├── claude.ts      # Claude API client, history fetch, message construction
│   ├── db.ts          # Turso client, read/write helpers
│   └── files.ts       # Telegram file download, type detection, base64 encoding
├── package.json
├── tsconfig.json
└── render.yaml        # Render deployment config (Background Worker)
```

## Deployment

1. Create Telegram bot via @BotFather → copy token
2. Create Turso database → copy URL + auth token
3. Get your Telegram numeric user ID (message @userinfobot)
4. Create Render Background Worker from GitHub repo
5. Set all 5 environment variables in Render dashboard
6. Deploy — bot starts polling immediately
