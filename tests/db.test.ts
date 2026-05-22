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
