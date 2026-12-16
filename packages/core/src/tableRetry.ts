import { type LinkAnswer, answerLinks, answerTable, questionIn } from './linkAnswers.js'
import { followLinks, startLinkRun } from './linkRun.js'
import { findMarkdownTable } from './markdownTables.js'
import { type ColumnOptions, MAX_COLUMN_ROWS, addColumn } from './tableColumns.js'
import type { Table } from './tables.js'

/**
 * Running again only the rows that came back with nothing: a site that was slow, a model that did not
 * answer, a run that was stopped. Rows that have an answer are never asked a second time.
 */
export type Retryable = {
	/** The last column of a table a column was added to, or the rows of a link run. */
	kind: 'column' | 'links'
	question: string
	rows: number[]
}

/** How the chat words a request for a column, which is where a retry finds the question again. */
export const COLUMN_REQUEST = 'Add a column: '

const EMPTY_CELLS = new Set(['', 'Page not read', 'No answer'])
const LINK_HEAD = ['Link', 'Answer', 'Source quote', 'Result'].join('|')
const FAILED_RESULT = /^(Failed|Not read yet|No answer from the model)/

/** What could be run again in a table, given the message that asked for it. Null when nothing failed. */
export function retryableRows(table: Table, asked: string): Retryable | null {
	const column = asked.startsWith(COLUMN_REQUEST)
	if (!column && table.columns.join('|') !== LINK_HEAD) return null
	const last = table.columns.length - 1
	const rows = table.rows.flatMap((row, at) => {
		const cell = row[last] ?? ''
		const failed = column ? EMPTY_CELLS.has(cell) : FAILED_RESULT.test(cell)
		return failed && (!column || at < MAX_COLUMN_ROWS) ? [at] : []
	})
	if (!rows.length) return null
	return {
		kind: column ? 'column' : 'links',
		question: column ? asked.slice(COLUMN_REQUEST.length) : questionIn(asked),
		rows,
	}
}

/** The table with the failed rows run again, every other row as it was. */
export async function retryRows(
	table: Table,
	{ kind, question, rows }: Retryable,
	options: ColumnOptions,
): Promise<Table> {
	const out = table.rows.slice()
	if (kind === 'column') {
		const fewer: Table = {
			columns: table.columns.slice(0, -1),
			rows: rows.map((at) => (table.rows[at] as string[]).slice(0, -1)),
		}
		const again = await addColumn(fewer, question, options)
		rows.forEach((at, index) => {
			out[at] = again.rows[index] as string[]
		})
		return { columns: table.columns, rows: out }
	}
	const { reader, ask, signal, onReading, onProgress } = options
	if (!reader) return table
	const links = rows.map((at) => table.rows[at]?.[0] ?? '')
	const run = await followLinks(startLinkRun(links.join('\n'), MAX_COLUMN_ROWS), reader, {
		signal,
		onProgress: (now) =>
			onReading?.(now.links.filter((page) => page.status !== 'waiting').length, now.links.length),
	})
	const answers: LinkAnswer[] = await answerLinks(run, question, ask, { signal, onProgress })
	for (const row of findMarkdownTable(answerTable(answers))?.rows ?? []) {
		const at = rows.find((index) => table.rows[index]?.[0] === row[0])
		if (at !== undefined) out[at] = row
	}
	return { columns: table.columns, rows: out }
}
