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
