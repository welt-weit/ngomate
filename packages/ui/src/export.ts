import type { Conversation, NgomateHost } from './host.js'
import { noticeLines } from './notices.js'
import { type Translate, english } from './words/index.js'

export type ExportFormat = 'word' | 'markdown'

/** One message as it goes into a file: who said it, what, and what the checks say about it. */
export type ExportPart = {
	/** Left out when a single answer is saved on its own. */
	who?: string
	text: string
	/** A person's message is plain text; an answer is Markdown. */
	markdown: boolean
	notes: string[]
}

export type ExportDocument = { title?: string; documents: string[]; parts: ExportPart[] }

/** The notes under an answer as plain lines, the figures listed one by one. */
export function noteLines(
	notice: Conversation['notices'][number] | undefined,
	ui: Translate = english,
): string[] {
	if (!notice) return []
	return noticeLines(notice, ui).flatMap((line) => [
		line.text,
		...(line.items ?? []).map((item) => `- ${item.name}${item.text}`),
	])
}

export function answerDocument(
	text: string,
	notice?: Conversation['notices'][number],
	ui: Translate = english,
): ExportDocument {
	return { documents: [], parts: [{ text, markdown: true, notes: noteLines(notice, ui) }] }
}

/** The whole chat: what the person and the assistant said. Tool results are working material. */
export function chatDocument(
	conversation: Conversation,
	assistant: string,
	ui: Translate = english,
): ExportDocument {
	const parts = conversation.messages.flatMap((message, index): ExportPart[] => {
		if (message.role === 'user') {
			return [{ who: 'You', text: message.content, markdown: false, notes: [] }]
		}
		if (message.role !== 'assistant' || message.toolCalls?.length || !message.content) return []
		const notes = noteLines(conversation.notices[index], ui)
		return [{ who: assistant, text: message.content, markdown: true, notes }]
	})
	return {
		title: conversation.title,
		documents: (conversation.documents ?? []).map((document) => document.name),
		parts,
	}
}

export function toMarkdown({ title, documents, parts }: ExportDocument): string {
	const blocks: string[] = []
	if (title) blocks.push(`# ${title}`)
	if (documents.length) blocks.push(`Documents: ${documents.join(', ')}`)
	for (const part of parts) {
		if (part.who) blocks.push(`**${part.who}:**`)
		blocks.push(part.text)
		if (part.notes.length) blocks.push(part.notes.map((note) => `> ${note}`).join('\n>\n'))
	}
	return `${blocks.join('\n\n')}\n`
}

/** A title as a file name: what a file system refuses is left out. */
export function fileName(title: string): string {
	const name = title
		.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
		.replace(/\s+/g, ' ')
		.replace(/^[ .]+|[ .]+$/g, '')
		.slice(0, 60)
		.trim()
	return name || 'chat'
}

/** False when the person cancels the save dialog. */
export async function saveExport(
	host: NgomateHost,
	content: ExportDocument,
	name: string,
	format: ExportFormat,
): Promise<boolean> {
	if (format === 'word' && host.saveFile) {
		// Loaded only when asked for: the Word writer is a large part of the app otherwise unused.
		const { toWord } = await import('./export-word.js')
		return host.saveFile(`${fileName(name)}.docx`, await toWord(content))
	}
	return host.saveDocument(`${fileName(name)}.md`, toMarkdown(content))
}
