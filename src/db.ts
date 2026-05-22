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
            SELECT id, role, content
            FROM messages
            WHERE chat_id = ?
            ORDER BY id DESC
            LIMIT ?
          )
          ORDER BY id ASC`,
    args: [chatId, limit],
  })
  return result.rows.map(row => ({
    role: row.role as MessageRole,
    content: row.content as string,
  }))
}
