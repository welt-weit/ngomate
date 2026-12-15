/**
 * Small tables in code, for the assistant to work with instead of adding up in its head: a model sums badly
 * and never says so. Text in, plain text out, bounded so a large file cannot fill the model's room.
 */
export const MAX_TABLE_ROWS = 20_000
const SHOWN_VALUES = 8

export type Table = { columns: string[]; rows: string[][] }

function delimiterOf(text: string): string {
	const first = text.split('\n', 1)[0] ?? ''
	const counts = [',', ';', '\t'].map((mark) => [mark, first.split(mark).length - 1] as const)
	const best = counts.reduce((a, b) => (b[1] > a[1] ? b : a))
	return best[1] > 0 ? best[0] : ','
}

/** CSV, semicolon or tab separated text as a table. A quote holds a separator or a line break. */
export function parseTable(text: string): Table {
	const source = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
	const mark = delimiterOf(source)
	const rows: string[][] = []
	let row: string[] = []
	let cell = ''
	let quoted = false
	for (let at = 0; at < source.length; at++) {
		const char = source[at] as string
		if (quoted) {
			if (char === '"' && source[at + 1] === '"') {
				cell += '"'
				at++
			} else if (char === '"') quoted = false
			else cell += char
		} else if (char === '"' && cell === '') quoted = true
		else if (char === mark) {
			row.push(cell)
			cell = ''
		} else if (char === '\n') {
			row.push(cell)
			cell = ''
			if (row.some((value) => value.trim())) rows.push(row)
			row = []
			if (rows.length > MAX_TABLE_ROWS) break
		} else cell += char
	}
	if (cell || row.length) {
		row.push(cell)
		if (row.some((value) => value.trim())) rows.push(row)
	}
	const [head, ...body] = rows
	if (!head) return { columns: [], rows: [] }
	return {
		columns: head.map((name, index) => name.trim() || `column ${index + 1}`),
		rows: body.slice(0, MAX_TABLE_ROWS),
	}
}

/** "1.200,50", "1,200.50", "40 USD", "€ 12" and "-3" as a number, or null when it is not one. */
export function numberOf(text: string): number | null {
	const clean = text.replace(/[\s ']/g, '').replace(/^[^\d.,-]+|[^\d.,]+$/g, '')
	if (!/^-?\d[\d.,]*$/.test(clean)) return null
	const negative = clean.startsWith('-')
	const digits = negative ? clean.slice(1) : clean
	const last = Math.max(digits.lastIndexOf('.'), digits.lastIndexOf(','))
	let whole = digits
	let fraction = ''
	if (last >= 0) {
		const separator = digits[last] as string
		const after = digits.slice(last + 1)
		const both = digits.includes('.') && digits.includes(',')
		const times = digits.split(separator).length - 1
		if (both || (times === 1 && after.length !== 3)) {
			whole = digits.slice(0, last)
			fraction = after
		}
	}
	whole = whole.replace(/[.,]/g, '')
	if (!/^\d+$/.test(whole) || (fraction && !/^\d+$/.test(fraction))) return null
	const value = Number(`${whole}.${fraction || '0'}`)
	return Number.isFinite(value) ? (negative ? -value : value) : null
}

const round = (value: number) => String(Math.round(value * 100) / 100)

function columnAt(table: Table, name: string): number {
	const wanted = name.trim().toLowerCase()
	return table.columns.findIndex((column) => column.toLowerCase() === wanted)
}

const unknownColumn = (table: Table, name: string) =>
	`There is no column called "${name}". The columns are: ${table.columns.join(', ')}.`

/** What is in each column: the sums of the numbers, and the commonest of the words. */
export function summarizeTable(table: Table): string {
	if (!table.columns.length) return 'The table is empty.'
	const lines = [`${table.rows.length} rows, ${table.columns.length} columns.`]
	table.columns.forEach((name, at) => {
		const values = table.rows.map((row) => (row[at] ?? '').trim()).filter(Boolean)
		const empty = table.rows.length - values.length
		const numbers = values.map(numberOf)
		if (values.length && numbers.every((value) => value !== null)) {
			const list = numbers as number[]
			const sum = list.reduce((total, value) => total + value, 0)
			lines.push(
				`- ${name} (numbers): sum ${round(sum)}, mean ${round(sum / list.length)}, min ${round(Math.min(...list))}, max ${round(Math.max(...list))}, ${list.length} filled${empty ? `, ${empty} empty` : ''}`,
			)
			return
		}
		const counts = new Map<string, number>()
		for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
		const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, SHOWN_VALUES)
		lines.push(
			`- ${name} (text): ${counts.size} different, most common: ${top.map(([value, count]) => `${value} (${count})`).join('; ')}${empty ? `, ${empty} empty` : ''}`,
		)
	})
	return lines.join('\n')
}

/** Rows grouped by one column: how many in each, and the sum of a number column when one is named. */
export function groupTable(table: Table, by: string, sum?: string): string {
	const key = columnAt(table, by)
	if (key < 0) return unknownColumn(table, by)
	const add = sum ? columnAt(table, sum) : -1
	if (sum && add < 0) return unknownColumn(table, sum)
	const groups = new Map<string, { rows: number; total: number; skipped: number }>()
	for (const row of table.rows) {
		const name = (row[key] ?? '').trim() || '(empty)'
		const group = groups.get(name) ?? { rows: 0, total: 0, skipped: 0 }
		group.rows += 1
		if (add >= 0) {
			const value = numberOf(row[add] ?? '')
			if (value === null) group.skipped += 1
			else group.total += value
		}
		groups.set(name, group)
	}
	const lines = [...groups]
		.sort((a, b) => (add >= 0 ? b[1].total - a[1].total : b[1].rows - a[1].rows))
		.slice(0, 50)
		.map(
			([name, group]) =>
				`- ${name}: ${group.rows} rows${add >= 0 ? `, ${sum} total ${round(group.total)}${group.skipped ? ` (${group.skipped} not a number)` : ''}` : ''}`,
		)
	const total = add >= 0 ? [...groups.values()].reduce((all, group) => all + group.total, 0) : null
	return [
		`By ${table.columns[key]}: ${groups.size} groups.`,
		...lines,
		...(total === null ? [] : [`Total ${sum}: ${round(total)}`]),
	].join('\n')
}

/** The rows whose column holds the word, as a small table, at most `limit` of them. */
export function filterTable(table: Table, column: string, contains: string, limit = 20): string {
	const at = columnAt(table, column)
	if (at < 0) return unknownColumn(table, column)
	const word = contains.trim().toLowerCase()
	const found = table.rows.filter((row) => (row[at] ?? '').toLowerCase().includes(word))
	const shown = found.slice(0, Math.max(1, Math.min(limit, 50)))
	return [
		`${found.length} rows have "${contains}" in ${table.columns[at]}${found.length > shown.length ? `, the first ${shown.length} are shown` : ''}.`,
		table.columns.join(' | '),
		...shown.map((row) => table.columns.map((_, index) => (row[index] ?? '').trim()).join(' | ')),
	].join('\n')
}
