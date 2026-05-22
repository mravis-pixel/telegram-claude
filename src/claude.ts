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
