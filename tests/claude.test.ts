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
