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
