# Telegram Claude Bot — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a standalone Telegram bot that relays messages to Claude API, handles text/photos/documents, and persists per-chat conversation history in Turso.

**Architecture:** Grammy polls Telegram via `getUpdates`. Each message is stored in Turso, the last 20 messages fetched as history, and passed to `claude-sonnet-4-6`. The response is saved and sent back. Photos and documents are downloaded from Telegram, converted to Claude content blocks, and stored as JSON in the `content` column.

**Tech Stack:** Node.js 20+ · TypeScript 5 · Grammy 1.x · @anthropic-ai/sdk · @libsql/client · pdf-parse · Vitest · Render Background Worker · Turso (libSQL)

---

## File Map

| File | Responsibility |
|---|---|
| `src/env.ts` | Parse and validate all required env vars at startup; fail fast if missing |
| `src/db.ts` | Turso client helpers: `initDb`, `saveMessage`, `getHistory` |
| `src/files.ts` | File download from Telegram, type detection, content block construction, PDF text extraction |
| `src/claude.ts` | Claude API wrapper: fetches history, calls API, saves response |
| `src/index.ts` | Grammy bot setup, message handlers for text/photo/document, startup |
| `tests/db.test.ts` | DB module tests using in-memory libSQL (no env vars needed) |
| `tests/files.test.ts` | Pure function tests for type detection and content block builders |
| `tests/claude.test.ts` | Claude module tests with mocked Anthropic SDK and env |
| `render.yaml` | Render Background Worker deployment config |

---

### Task 1: Project scaffold

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `.gitignore`
- Create: `.env.example`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "telegram-claude-bot",
  "version": "1.0.0",
  "type": "module",
  "engines": {
    "node": ">=20.0.0"
  },
  "scripts": {
    "build": "tsc",
    "start": "node dist/src/index.js",
    "dev": "tsx --env-file=.env src/index.ts",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "^0.37.0",
    "@libsql/client": "^0.14.0",
    "grammy": "^1.36.0",
    "pdf-parse": "^1.1.1"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "@types/pdf-parse": "^1.1.4",
    "tsx": "^4.19.0",
    "typescript": "^5.8.0",
    "vitest": "^3.0.0"
  }
}
```

- [ ] **Step 2: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "dist",
    "rootDir": ".",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src", "tests"]
}
```

- [ ] **Step 3: Create vitest.config.ts**

```typescript
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
  },
})
```

- [ ] **Step 4: Create .gitignore**

```
node_modules/
dist/
.env
```

- [ ] **Step 5: Create .env.example**

```
TELEGRAM_BOT_TOKEN=123456789:AAHfiqksKZ8...
ANTHROPIC_API_KEY=sk-ant-...
TURSO_DATABASE_URL=libsql://your-db-name-org.turso.io
TURSO_AUTH_TOKEN=eyJ...
ALLOWED_CHAT_ID=123456789
```

- [ ] **Step 6: Install dependencies**

Run: `npm install`
Expected: `node_modules/` created, no errors.

- [ ] **Step 7: Commit**

```bash
git add package.json tsconfig.json vitest.config.ts .gitignore .env.example
git commit -m "chore: project scaffold"
```

---

### Task 2: Environment module

**Files:**
- Create: `src/env.ts`

- [ ] **Step 1: Create src/env.ts**

```typescript
const REQUIRED_VARS = [
  'TELEGRAM_BOT_TOKEN',
  'ANTHROPIC_API_KEY',
  'TURSO_DATABASE_URL',
  'TURSO_AUTH_TOKEN',
  'ALLOWED_CHAT_ID',
] as const

type EnvKey = typeof REQUIRED_VARS[number]

for (const key of REQUIRED_VARS) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`)
  }
}

export const env = Object.fromEntries(
  REQUIRED_VARS.map(k => [k, process.env[k]!])
) as Record<EnvKey, string>
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add src/env.ts
git commit -m "feat: environment variable validation"
```

---

### Task 3: Database module

**Files:**
- Create: `src/db.ts`
- Create: `tests/db.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/db.test.ts`:

```typescript
import { describe, it, expect, beforeAll } from 'vitest'
import { createClient } from '@libsql/client'
import { initDb, saveMessage, getHistory } from '../src/db.js'

const db = createClient({ url: ':memory:' })

beforeAll(async () => {
  await initDb(db)
})

describe('saveMessage + getHistory', () => {
  it('saves and retrieves messages in chronological order', async () => {
    const chatId = 'test-chat-1'
    await saveMessage(db, chatId, 'user', 'Hello')
    await saveMessage(db, chatId, 'assistant', 'Hi there')

    const history = await getHistory(db, chatId)
    expect(history).toHaveLength(2)
    expect(history[0]).toEqual({ role: 'user', content: 'Hello' })
    expect(history[1]).toEqual({ role: 'assistant', content: 'Hi there' })
  })

  it('returns at most `limit` messages, the most recent ones', async () => {
    const chatId = 'test-chat-2'
    for (let i = 0; i < 25; i++) {
      await saveMessage(db, chatId, 'user', `Message ${i}`)
    }
    const history = await getHistory(db, chatId, 20)
    expect(history).toHaveLength(20)
    expect(history[19].content).toBe('Message 24')
  })

  it('returns empty array for unknown chat', async () => {
    const history = await getHistory(db, 'unknown-chat')
    expect(history).toHaveLength(0)
  })

  it('isolates history per chat_id', async () => {
    await saveMessage(db, 'chat-a', 'user', 'From A')
    await saveMessage(db, 'chat-b', 'user', 'From B')
    const historyA = await getHistory(db, 'chat-a')
    expect(historyA.every(m => m.content === 'From A')).toBe(true)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/db.js'`

- [ ] **Step 3: Create src/db.ts**

```typescript
import type { Client } from '@libsql/client'

export type MessageRole = 'user' | 'assistant'

export interface HistoryRow {
  role: MessageRole
  content: string
}

export async function initDb(client: Client): Promise<void> {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS messages (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id    TEXT    NOT NULL,
      role       TEXT    NOT NULL,
      content    TEXT    NOT NULL,
      created_at INTEGER NOT NULL
    )
  `)
  await client.execute(`
    CREATE INDEX IF NOT EXISTS idx_messages_chat
    ON messages(chat_id, created_at)
  `)
}

export async function saveMessage(
  client: Client,
  chatId: string,
  role: MessageRole,
  content: string,
): Promise<void> {
  await client.execute({
    sql: 'INSERT INTO messages (chat_id, role, content, created_at) VALUES (?, ?, ?, ?)',
    args: [chatId, role, content, Date.now()],
  })
}

export async function getHistory(
  client: Client,
  chatId: string,
  limit = 20,
): Promise<HistoryRow[]> {
  const result = await client.execute({
    sql: `SELECT role, content
          FROM (
            SELECT role, content, created_at
            FROM messages
            WHERE chat_id = ?
            ORDER BY created_at DESC
            LIMIT ?
          )
          ORDER BY created_at ASC`,
    args: [chatId, limit],
  })
  return result.rows.map(row => ({
    role: row.role as MessageRole,
    content: row.content as string,
  }))
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS — 4 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/db.ts tests/db.test.ts
git commit -m "feat: database module with Turso/libSQL"
```

---

### Task 4: File handling module

**Files:**
- Create: `src/files.ts`
- Create: `tests/files.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/files.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { detectFileType, imageToContentBlocks, buildTextContentBlocks } from '../src/files.js'

describe('detectFileType', () => {
  it('detects image extensions', () => {
    expect(detectFileType('photo.jpg')).toBe('image')
    expect(detectFileType('screenshot.PNG')).toBe('image')
    expect(detectFileType('anim.gif')).toBe('image')
    expect(detectFileType('img.webp')).toBe('image')
    expect(detectFileType('pic.jpeg')).toBe('image')
  })

  it('detects PDF by extension', () => {
    expect(detectFileType('report.pdf')).toBe('pdf')
  })

  it('detects PDF by MIME type', () => {
    expect(detectFileType('doc.bin', 'application/pdf')).toBe('pdf')
  })

  it('detects text files by extension', () => {
    expect(detectFileType('readme.md')).toBe('text')
    expect(detectFileType('script.py')).toBe('text')
    expect(detectFileType('data.csv')).toBe('text')
    expect(detectFileType('config.yaml')).toBe('text')
  })

  it('detects text files by MIME type', () => {
    expect(detectFileType('file.unknown', 'text/plain')).toBe('text')
  })

  it('returns unsupported for unknown types', () => {
    expect(detectFileType('archive.zip')).toBe('unsupported')
    expect(detectFileType('binary.exe')).toBe('unsupported')
  })
})

describe('imageToContentBlocks', () => {
  it('builds base64 image block and text block', () => {
    const buffer = Buffer.from('fake-image-data')
    const blocks = imageToContentBlocks(buffer, 'photo.jpg', 'My photo')
    expect(blocks).toHaveLength(2)
    expect(blocks[0].type).toBe('image')
    expect((blocks[0] as any).source.type).toBe('base64')
    expect((blocks[0] as any).source.media_type).toBe('image/jpeg')
    expect((blocks[0] as any).source.data).toBe(buffer.toString('base64'))
    expect(blocks[1].type).toBe('text')
    expect((blocks[1] as any).text).toBe('My photo')
  })

  it('sets correct media_type for PNG', () => {
    const blocks = imageToContentBlocks(Buffer.from('x'), 'img.png', '')
    expect((blocks[0] as any).source.media_type).toBe('image/png')
  })

  it('defaults to image/jpeg for unknown image extension', () => {
    const blocks = imageToContentBlocks(Buffer.from('x'), 'img.unknown', '')
    expect((blocks[0] as any).source.media_type).toBe('image/jpeg')
  })
})

describe('buildTextContentBlocks', () => {
  it('wraps content with filename and caption', () => {
    const blocks = buildTextContentBlocks('Hello world', 'notes.txt', 'My notes')
    expect(blocks).toHaveLength(1)
    expect(blocks[0].type).toBe('text')
    expect((blocks[0] as any).text).toContain('[Document: notes.txt]')
    expect((blocks[0] as any).text).toContain('My notes')
    expect((blocks[0] as any).text).toContain('Hello world')
  })

  it('omits caption when empty', () => {
    const blocks = buildTextContentBlocks('content', 'file.txt', '')
    expect((blocks[0] as any).text).toBe('[Document: file.txt]\ncontent')
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/files.js'`

- [ ] **Step 3: Create src/files.ts**

```typescript
import { extname } from 'path'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)

export type FileType = 'image' | 'text' | 'pdf' | 'unsupported'

type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'

export type ImageBlock = {
  type: 'image'
  source: { type: 'base64'; media_type: ImageMediaType; data: string }
}

export type TextBlock = {
  type: 'text'
  text: string
}

export type ContentBlock = ImageBlock | TextBlock

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp'])
const TEXT_EXTS = new Set([
  '.txt', '.md', '.csv', '.json', '.xml', '.html', '.css',
  '.js', '.ts', '.py', '.rb', '.go', '.java', '.c', '.cpp',
  '.h', '.sh', '.yaml', '.yml', '.toml', '.ini', '.env', '.log',
])

export function detectFileType(filename: string, mimeType?: string): FileType {
  const ext = extname(filename).toLowerCase()
  if (IMAGE_EXTS.has(ext)) return 'image'
  if (ext === '.pdf' || mimeType === 'application/pdf') return 'pdf'
  if (TEXT_EXTS.has(ext) || mimeType?.startsWith('text/')) return 'text'
  return 'unsupported'
}

const MEDIA_TYPE_MAP: Record<string, ImageMediaType> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
}

export function imageToContentBlocks(
  buffer: Buffer,
  filename: string,
  caption: string,
): ContentBlock[] {
  const ext = extname(filename).toLowerCase()
  const mediaType = MEDIA_TYPE_MAP[ext] ?? 'image/jpeg'
  return [
    {
      type: 'image',
      source: { type: 'base64', media_type: mediaType, data: buffer.toString('base64') },
    },
    { type: 'text', text: caption },
  ]
}

export function buildTextContentBlocks(
  text: string,
  filename: string,
  caption: string,
): ContentBlock[] {
  const parts = [`[Document: ${filename}]`]
  if (caption) parts.push(caption)
  parts.push(text)
  return [{ type: 'text', text: parts.join('\n') }]
}

export async function extractPdfText(buffer: Buffer): Promise<string> {
  const pdfParse = require('pdf-parse') as (buf: Buffer) => Promise<{ text: string }>
  const data = await pdfParse(buffer)
  return data.text
}

export class FileTooLargeError extends Error {
  constructor(sizeMb: number) {
    super(`⚠️ File too large (${sizeMb.toFixed(1)}MB, max 20MB)`)
    this.name = 'FileTooLargeError'
  }
}

export class UnsupportedFileTypeError extends Error {
  constructor(ext: string) {
    super(`⚠️ Cannot parse this file type: ${ext}`)
    this.name = 'UnsupportedFileTypeError'
  }
}

const MIME_MAP: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf',
}

export async function downloadTelegramFile(
  token: string,
  fileId: string,
  fileSize?: number,
): Promise<{ buffer: Buffer; filename: string; mimeType: string }> {
  const MAX = 20 * 1024 * 1024
  if (fileSize && fileSize > MAX) {
    throw new FileTooLargeError(fileSize / 1024 / 1024)
  }

  const infoRes = await fetch(
    `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`,
  )
  const info = await infoRes.json() as { ok: boolean; result: { file_path: string } }
  if (!info.ok || !info.result.file_path) throw new Error('Telegram getFile failed')

  const filePath = info.result.file_path
  const dlRes = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`)
  if (!dlRes.ok) throw new Error(`Download failed: HTTP ${dlRes.status}`)

  const buffer = Buffer.from(await dlRes.arrayBuffer())
  const filename = filePath.split('/').at(-1) ?? 'file'
  const ext = extname(filename).toLowerCase()
  const mimeType = MIME_MAP[ext] ?? 'application/octet-stream'

  return { buffer, filename, mimeType }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS — all file tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/files.ts tests/files.test.ts
git commit -m "feat: file type detection, content blocks, Telegram file download"
```

---

### Task 5: Claude module

**Files:**
- Create: `src/claude.ts`
- Create: `tests/claude.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/claude.test.ts`:

```typescript
import { vi, describe, it, expect, beforeAll, beforeEach } from 'vitest'
import { createClient } from '@libsql/client'
import { initDb, getHistory } from '../src/db.js'

vi.mock('../src/env.js', () => ({
  env: {
    ANTHROPIC_API_KEY: 'sk-test',
    TELEGRAM_BOT_TOKEN: 'token',
    TURSO_DATABASE_URL: ':memory:',
    TURSO_AUTH_TOKEN: '',
    ALLOWED_CHAT_ID: '123',
  },
}))

const { mockCreate } = vi.hoisted(() => ({ mockCreate: vi.fn() }))

vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: mockCreate }
  },
}))

import { askClaude } from '../src/claude.js'

const db = createClient({ url: ':memory:' })

beforeAll(async () => {
  await initDb(db)
})

beforeEach(() => {
  mockCreate.mockResolvedValue({
    content: [{ type: 'text', text: 'Hello from Claude' }],
  })
})

describe('askClaude', () => {
  it('returns Claude response text', async () => {
    const reply = await askClaude(db, 'chat-1', 'Hello')
    expect(reply).toBe('Hello from Claude')
  })

  it('saves user and assistant messages to DB', async () => {
    await askClaude(db, 'chat-2', 'Test message')
    const history = await getHistory(db, 'chat-2')
    expect(history).toHaveLength(2)
    expect(history[0]).toEqual({ role: 'user', content: 'Test message' })
    expect(history[1]).toEqual({ role: 'assistant', content: 'Hello from Claude' })
  })

  it('passes full conversation history to Claude on subsequent messages', async () => {
    await askClaude(db, 'chat-3', 'First')
    await askClaude(db, 'chat-3', 'Second')
    const lastCall = mockCreate.mock.calls.at(-1)![0]
    expect(lastCall.messages.length).toBeGreaterThanOrEqual(3)
  })

  it('accepts content block arrays for multimodal input', async () => {
    const content = [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'abc' } },
      { type: 'text', text: 'What is this?' },
    ]
    const reply = await askClaude(db, 'chat-4', content as any)
    expect(reply).toBe('Hello from Claude')
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL — `Cannot find module '../src/claude.js'`

- [ ] **Step 3: Create src/claude.ts**

```typescript
import Anthropic from '@anthropic-ai/sdk'
import type { Client } from '@libsql/client'
import { env } from './env.js'
import { saveMessage, getHistory } from './db.js'
import type { ContentBlock } from './files.js'

const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })

type UserContent = string | ContentBlock[]

export async function askClaude(
  client: Client,
  chatId: string,
  userContent: UserContent,
): Promise<string> {
  const contentStr =
    typeof userContent === 'string' ? userContent : JSON.stringify(userContent)

  await saveMessage(client, chatId, 'user', contentStr)

  let history: Awaited<ReturnType<typeof getHistory>>
  try {
    history = await getHistory(client, chatId, 20)
  } catch (err) {
    console.error('DB error fetching history, proceeding without:', err)
    history = [{ role: 'user', content: contentStr }]
  }

  const messages: Anthropic.MessageParam[] = history.map(({ role, content }) => {
    let parsed: Anthropic.MessageParam['content']
    try {
      const p = JSON.parse(content)
      parsed = Array.isArray(p) ? p : content
    } catch {
      parsed = content
    }
    return { role, content: parsed }
  })

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    messages,
  })

  const text = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map(b => b.text)
    .join('')

  await saveMessage(client, chatId, 'assistant', text)
  return text
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: PASS — all 4 claude tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/claude.ts tests/claude.test.ts
git commit -m "feat: Claude API wrapper with conversation history"
```

---

### Task 6: Bot entrypoint

**Files:**
- Create: `src/index.ts`

- [ ] **Step 1: Create src/index.ts**

```typescript
import { Bot, type Context } from 'grammy'
import { createClient } from '@libsql/client'
import { env } from './env.js'
import { initDb } from './db.js'
import { askClaude } from './claude.js'
import {
  downloadTelegramFile,
  detectFileType,
  imageToContentBlocks,
  buildTextContentBlocks,
  extractPdfText,
  FileTooLargeError,
  UnsupportedFileTypeError,
} from './files.js'

const bot = new Bot(env.TELEGRAM_BOT_TOKEN)
const db = createClient({
  url: env.TURSO_DATABASE_URL,
  authToken: env.TURSO_AUTH_TOKEN,
})

function isAllowed(chatId: number | string): boolean {
  return String(chatId) === env.ALLOWED_CHAT_ID
}

async function withTypingAndReply(
  ctx: Context,
  fn: () => Promise<string>,
): Promise<void> {
  const chatId = ctx.chat!.id
  const interval = setInterval(
    () => bot.api.sendChatAction(chatId, 'typing').catch(() => {}),
    4000,
  )
  try {
    await bot.api.sendChatAction(chatId, 'typing')
    const reply = await fn()
    await ctx.reply(reply)
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error'
    await ctx.reply(msg.startsWith('⚠️') ? msg : `⚠️ Error: ${msg}`)
  } finally {
    clearInterval(interval)
  }
}

bot.on('message:text', async ctx => {
  if (!isAllowed(ctx.chat.id)) return
  const chatId = String(ctx.chat.id)
  await withTypingAndReply(ctx, () =>
    askClaude(db, chatId, ctx.message.text),
  )
})

bot.on('message:photo', async ctx => {
  if (!isAllowed(ctx.chat.id)) return
  const chatId = String(ctx.chat.id)
  const caption = ctx.message.caption ?? ''

  await withTypingAndReply(ctx, async () => {
    const photo = ctx.message.photo.at(-1)!
    const { buffer, filename } = await downloadTelegramFile(
      env.TELEGRAM_BOT_TOKEN,
      photo.file_id,
      photo.file_size,
    )
    const blocks = imageToContentBlocks(buffer, filename || 'photo.jpg', caption)
    return askClaude(db, chatId, blocks)
  })
})

bot.on('message:document', async ctx => {
  if (!isAllowed(ctx.chat.id)) return
  const chatId = String(ctx.chat.id)
  const doc = ctx.message.document
  const caption = ctx.message.caption ?? ''

  await withTypingAndReply(ctx, async () => {
    const { buffer, filename, mimeType } = await downloadTelegramFile(
      env.TELEGRAM_BOT_TOKEN,
      doc.file_id,
      doc.file_size,
    )
    const fileType = detectFileType(filename, mimeType)

    if (fileType === 'unsupported') {
      throw new UnsupportedFileTypeError(filename.split('.').at(-1) ?? mimeType)
    }

    if (fileType === 'image') {
      const blocks = imageToContentBlocks(buffer, filename, caption)
      return askClaude(db, chatId, blocks)
    }

    if (fileType === 'pdf') {
      const text = await extractPdfText(buffer)
      const blocks = buildTextContentBlocks(text, filename, caption)
      return askClaude(db, chatId, blocks)
    }

    // text / source code
    const text = buffer.toString('utf-8')
    const blocks = buildTextContentBlocks(text, filename, caption)
    return askClaude(db, chatId, blocks)
  })
})

process.on('unhandledRejection', err => console.error('Unhandled rejection:', err))
process.on('uncaughtException', err => console.error('Uncaught exception:', err))

await initDb(db)
console.log('Bot starting...')
await bot.start()
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: no errors. Fix any type errors before proceeding.

- [ ] **Step 3: Smoke test locally**

Copy `.env.example` to `.env` and fill in real values:
- `TELEGRAM_BOT_TOKEN` — from @BotFather
- `ANTHROPIC_API_KEY` — from console.anthropic.com
- `TURSO_DATABASE_URL` — from Turso dashboard (create a free database first)
- `TURSO_AUTH_TOKEN` — from Turso dashboard
- `ALLOWED_CHAT_ID` — your Telegram user ID (get it from @userinfobot)

Run: `npm run dev`
Expected: "Bot starting..." logged, no crash.

Send a text message to your bot on Telegram — verify it responds.
Send a photo — verify Claude describes it.
Send a PDF — verify Claude summarizes it.

- [ ] **Step 4: Commit**

```bash
git add src/index.ts
git commit -m "feat: Grammy bot with text/photo/document handlers"
```

---

### Task 7: Render deployment

**Files:**
- Create: `render.yaml`

- [ ] **Step 1: Create render.yaml**

```yaml
services:
  - type: worker
    name: telegram-claude-bot
    runtime: node
    buildCommand: npm install && npm run build
    startCommand: npm start
    envVars:
      - key: TELEGRAM_BOT_TOKEN
        sync: false
      - key: ANTHROPIC_API_KEY
        sync: false
      - key: TURSO_DATABASE_URL
        sync: false
      - key: TURSO_AUTH_TOKEN
        sync: false
      - key: ALLOWED_CHAT_ID
        sync: false
```

- [ ] **Step 2: Run full test suite one final time**

Run: `npm test`
Expected: all tests pass.

- [ ] **Step 3: Commit and push to GitHub**

```bash
git add render.yaml
git commit -m "chore: Render deployment config"
git branch -m master main
git remote add origin https://github.com/<your-username>/telegram-claude-bot.git
git push -u origin main
```

- [ ] **Step 4: Deploy on Render**

1. Go to [render.com](https://render.com) → New → Background Worker
2. Connect your GitHub repo (`telegram-claude-bot`)
3. Render auto-detects `render.yaml`
4. In the Environment tab, add all 5 env vars (values from your `.env` file)
5. Click "Deploy"

- [ ] **Step 5: Verify deployment**

Watch deploy logs in Render dashboard.
Expected: build succeeds, "Bot starting..." appears in runtime logs.
Send a test message on Telegram — verify the response arrives.
