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
