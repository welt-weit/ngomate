// @vitest-environment jsdom
import { inflateRawSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { toWord } from '../src/export-word.js'
import { answerDocument, chatDocument, fileName, saveExport, toMarkdown } from '../src/export.js'
import type { Conversation } from '../src/host.js'
import { createFakeHost } from '../src/preview-host.js'

const notice = {
	unsourcedDates: ['2031-05-05'],
	unsourcedLinks: [],
	checkFigures: true,
	figureProblems: [{ figure: '24 tanks', problem: 'different' as const, material: ['20 tanks'] }],
	stopped: null,
}

const conversation: Conversation = {
	id: 'a',
	title: 'Water: question 2?',
	updatedAt: '2027-01-01T00:00:00Z',
	documents: [{ name: 'notes.pdf', text: 'x', truncated: false }],
	messages: [
		{ role: 'user', content: 'Draft it\nplease' },
		{ role: 'assistant', content: null, toolCalls: [{ id: '1', name: 'search', arguments: '{}' }] },
		{ role: 'tool', toolCallId: '1', content: 'SECRET TOOL RESULT' },
		{ role: 'assistant', content: '## Need\n\n**24 tanks**' },
	],
	notices: { 3: notice },
}

/** The text of one file inside the zip that a .docx is. */
function entry(bytes: Uint8Array, name: string): string {
	const data = Buffer.from(bytes)
	// The central directory holds the sizes, wherever the writer put them.
	for (let at = data.indexOf('PK\x01\x02'); at >= 0; at = data.indexOf('PK\x01\x02', at + 4)) {
		const length = data.readUInt16LE(at + 28)
		if (data.subarray(at + 46, at + 46 + length).toString() !== name) continue
		const method = data.readUInt16LE(at + 10)
		const size = data.readUInt32LE(at + 20)
		const local = data.readUInt32LE(at + 42)
		const start = local + 30 + data.readUInt16LE(local + 26) + data.readUInt16LE(local + 28)
		const body = data.subarray(start, start + size)
		return (method === 8 ? inflateRawSync(body) : body).toString()
	}
	throw new Error(`${name} is not in the file`)
}

const xml = async (text: string) => entry(await toWord(answerDocument(text)), 'word/document.xml')

describe('a chat in a file', () => {
	it('keeps who said what and the notes under an answer, and leaves tool results out', () => {
		const markdown = toMarkdown(chatDocument(conversation, 'NGOmate'))
		expect(markdown).toContain('# Water: question 2?')
		expect(markdown).toContain('Documents: notes.pdf')
		expect(markdown).toContain('**You:**\n\nDraft it\nplease')
		expect(markdown).toContain('> - 24 tanks: your material says 20 tanks')
		expect(markdown).toContain('2031-05-05')
		expect(markdown).not.toContain('SECRET TOOL RESULT')
	})

	it('says the same in the Word file', async () => {
		const text = entry(await toWord(chatDocument(conversation, 'NGOmate')), 'word/document.xml')
		expect(text).toContain('Water: question 2?')
		expect(text).toContain('24 tanks: your material says 20 tanks')
		expect(text).toContain('Check these figures')
		expect(text).not.toContain('SECRET TOOL RESULT')
	})
})

describe('an answer as a Word file', () => {
	it('turns headings, bold, lists and tables into Word ones, not Markdown signs', async () => {
		const text = await xml(
			'# Title\n\nA **bold** word.\n\n- one\n- two\n\n1. first\n\n| Year | Tanks |\n|---|---|\n| 2025 | 14 |\n\n- [x] done',
		)
		expect(text).toContain('w:pStyle w:val="Heading1"')
		expect(text).toContain('<w:b/>')
		expect(text).toContain('<w:numPr>')
		expect(text).toContain('<w:tbl>')
		expect(text).toContain('Tanks')
		expect(text).toContain('☒ ')
		expect(text).not.toContain('**')
		expect(text).not.toContain('|---')
	})

	it('keeps footnotes and addresses written apart from their words', async () => {
		const text = await xml(
			'Tanks last years[^1], see [the guide][g].\n\n[^1]: Field survey 2026.\n\n[g]: https://example.org/guide',
		)
		for (const words of [
			'[1]',
			'Field survey 2026.',
			'the guide',
			'[g]: https://example.org/guide',
		]) {
			expect(text).toContain(words)
		}
	})

	it('links only web and mail addresses, and shows markup as words', async () => {
		const bytes = await toWord(
			answerDocument(
				'[site](https://example.org) [bad](file:///etc/passwd) [worse](javascript:alert(1)) <b>x</b>',
			),
		)
		const relations = entry(bytes, 'word/_rels/document.xml.rels')
		expect(relations).toContain('https://example.org')
		expect(relations).not.toContain('passwd')
		expect(relations).not.toContain('javascript')
		const text = entry(bytes, 'word/document.xml')
		expect(text).toContain('bad')
		expect(text).toContain('&lt;b&gt;')
	})

	it('starts each numbered list at one', async () => {
		const numbering = await xml('1. a\n\ntext\n\n1. b')
		const ids = [...numbering.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((match) => match[1])
		expect(new Set(ids).size).toBe(2)
	})
})

describe('saving', () => {
	it('names the file after the chat, without what a file system refuses', () => {
		expect(fileName('Water: question 2?')).toBe('Water question 2')
		expect(fileName('  ../..  ')).toBe('chat')
		expect(fileName('x'.repeat(80))).toHaveLength(60)
	})

	it('writes Word through saveFile, and Markdown through saveDocument', async () => {
		const host = createFakeHost()
		host.saveFile = vi.fn(async () => true)
		host.saveDocument = vi.fn(async () => true)
		await saveExport(host, answerDocument('Hi'), 'a', 'word')
		expect(vi.mocked(host.saveFile).mock.calls[0]?.[0]).toBe('a.docx')
		await saveExport(host, answerDocument('Hi'), 'a', 'markdown')
		expect(host.saveDocument).toHaveBeenCalledWith('a.md', 'Hi\n')
	})

	it('falls back to Markdown on a host that cannot save other files', async () => {
		const host = createFakeHost()
		host.saveFile = undefined
		host.saveDocument = vi.fn(async () => true)
		await saveExport(host, answerDocument('Hi'), 'a', 'word')
		expect(host.saveDocument).toHaveBeenCalledWith('a.md', 'Hi\n')
	})
})
