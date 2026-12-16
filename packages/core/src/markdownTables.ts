import type { Table } from './tables.js'

const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

function cellsOf(line: string): string[] {
	const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
	const cells: string[] = []
	let cell = ''
	for (let at = 0; at < trimmed.length; at++) {
		const char = trimmed[at] as string
		if (char === '\\' && trimmed[at + 1] === '|') {
			cell += '|'
			at++
		} else if (char === '|') {
			cells.push(cell.trim())
			cell = ''
		} else cell += char
	}
	cells.push(cell.trim())
	return cells
}

/**
 * The first table written in Markdown (a header line, a line of dashes, then rows) in an answer, or null.
 * Rows shorter than the header are padded and longer ones cut, so every row has a cell for every column.
 */
export function findMarkdownTable(text: string): Table | null {
	const lines = text.replace(/\r\n?/g, '\n').split('\n')
	for (let at = 0; at + 1 < lines.length; at++) {
		const head = lines[at] as string
		if (!head.includes('|') || !SEPARATOR.test(lines[at + 1] as string)) continue
		const columns = cellsOf(head)
		if (columns.length < 2) continue
		const rows: string[][] = []
		for (let next = at + 2; next < lines.length; next++) {
			const line = lines[next] as string
			if (!line.trim() || !line.includes('|')) break
			const cells = cellsOf(line)
			rows.push(columns.map((_, index) => cells[index] ?? ''))
		}
		return { columns, rows }
	}
	return null
}

/** A table written back as Markdown, so it can be saved in the conversation and read again. */
export function tableToMarkdown(table: Table): string {
	const line = (cells: string[]) =>
		`| ${cells.map((cell) => cell.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')).join(' | ')} |`
	return [line(table.columns), line(table.columns.map(() => '---')), ...table.rows.map(line)].join(
		'\n',
	)
}

/** A table as CSV, quoted where a cell holds a comma, a quote or a line break. */
export function tableToCsv(table: Table): string {
	const cell = (text: string) => (/[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)
	return [table.columns, ...table.rows].map((row) => row.map(cell).join(',')).join('\r\n')
}
