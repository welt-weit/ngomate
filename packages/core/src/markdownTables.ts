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

/** Where the first table of a text is: its cells, and the lines it takes. */
function locate(lines: string[]): { table: Table; from: number; to: number } | null {
	for (let at = 0; at + 1 < lines.length; at++) {
		const head = lines[at] as string
		if (!head.includes('|') || !SEPARATOR.test(lines[at + 1] as string)) continue
		const columns = cellsOf(head)
		if (columns.length < 2) continue
		const rows: string[][] = []
		let next = at + 2
		for (; next < lines.length; next++) {
			const line = lines[next] as string
			if (!line.trim() || !line.includes('|')) break
			const cells = cellsOf(line)
			rows.push(columns.map((_, index) => cells[index] ?? ''))
		}
		return { table: { columns, rows }, from: at, to: next }
	}
	return null
}

const linesOf = (text: string) => text.replace(/\r\n?/g, '\n').split('\n')

/**
 * The first table written in Markdown (a header line, a line of dashes, then rows) in an answer, or null.
 * Rows shorter than the header are padded and longer ones cut, so every row has a cell for every column.
 */
export function findMarkdownTable(text: string): Table | null {
	return locate(linesOf(text))?.table ?? null
}

/** The text with its first table written anew and the words around it kept. Unchanged without a table. */
export function replaceMarkdownTable(text: string, table: Table): string {
	const lines = linesOf(text)
	const found = locate(lines)
	if (!found) return text
	lines.splice(found.from, found.to - found.from, tableToMarkdown(table))
	return lines.join('\n')
}

/** A table written back as Markdown, so it can be saved in the conversation and read again. */
export function tableToMarkdown(table: Table): string {
	const line = (cells: string[]) =>
		`| ${cells.map((cell) => cell.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')).join(' | ')} |`
	return [line(table.columns), line(table.columns.map(() => '---')), ...table.rows.map(line)].join(
		'\n',
	)
}

/** The words of a line without the marks for emphasis and code; a link keeps its address beside them. */
export function inlinePlain(line: string) {
	// Code and addresses are set aside first: their stars and underscores are part of them.
	const kept: string[] = []
	const keep = (text: string) => `\uE000${kept.push(text) - 1}\uE000`
	return line
		.replace(/!?\[([^\]]*)\]\(([^)\s]+)\)/g, (_, words: string, url: string) =>
			words && words !== url ? `${words} (${url})` : url,
		)
		.replace(/`([^`]+)`/g, (_, code: string) => keep(code))
		.replace(/https?:\/\/[^\s)]*[^\s)*_.,]/g, keep)
		.replace(/(\*\*|__)([^\s*_](?:.*?[^\s])??)\1/g, '$2')
		.replace(/(^|[^\w*])\*([^\s*](?:[^*]*[^\s*])?)\*(?![\w*])/g, '$1$2')
		.replace(/\uE000(\d+)\uE000/g, (_, at: string) => kept[Number(at)] ?? '')
}

/**
 * A cell a spreadsheet would run as a formula is kept as text. Cells hold words from web pages, and a
 * formula can send what is in the sheet somewhere else. Only what calls something or reaches elsewhere is
 * marked, so that amounts, phone numbers and names with @ stay as they are.
 */
const asText = (cell: string) =>
	/^=|^[+\-@].*(?:[A-Za-z]\(|\||![$A-Z]+\d)/.test(cell) ? `'${cell}` : cell

/** A table as tab separated text, which pastes into the cells of a spreadsheet or a document. */
export function tableToTsv(table: Table): string {
	const cell = (text: string) => asText(inlinePlain(text).replace(/[\t\r\n]+/g, ' '))
	return [table.columns, ...table.rows].map((row) => row.map(cell).join('\t')).join('\n')
}

/** A table as CSV, quoted where a cell holds a comma, a quote or a line break. */
export function tableToCsv(table: Table): string {
	const cell = (raw: string) => {
		const text = asText(raw)
		return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
	}
	return [table.columns, ...table.rows].map((row) => row.map(cell).join(',')).join('\r\n')
}
