import { findMarkdownTable, inlinePlain, tableToTsv } from './markdownTables.js'

/**
 * An answer as plain words, for pasting where Markdown is not read: a chat app, a text message, an email.
 * Marks for headings and emphasis go, a link keeps its address beside its words, and a table's rows become
 * lines with tabs between the cells.
 */
export function plainText(markdown: string): string {
	const out: string[] = []
	let inCode = false
	const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
	for (let at = 0; at < lines.length; at++) {
		const line = lines[at] as string
		// Code is copied as written: its stars and hashes are part of it.
		if (/^\s*```/.test(line)) {
			inCode = !inCode
			continue
		}
		if (inCode) {
			out.push(line)
			continue
		}
		if (line.includes('|') && /^\s*\|?\s*:?-+/.test(lines[at + 1] ?? '')) {
			let end = at + 2
			while (end < lines.length && lines[end]?.includes('|')) end++
			const table = findMarkdownTable(lines.slice(at, end).join('\n'))
			if (table) {
				out.push(tableToTsv(table))
				at = end - 1
				continue
			}
		}
		out.push(inlinePlain(line.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/^\s*>\s?/, '')))
	}
	return out.join('\n').trim()
}
