import { type LinkAnswer, answerLinks, answerTable, questionIn } from './linkAnswers.js'
import { followLinks, startLinkRun } from './linkRun.js'
import { findMarkdownTable } from './markdownTables.js'
import { type ColumnOptions, MAX_COLUMN_ROWS, addColumn } from './tableColumns.js'
import { COLUMN_ASKED, type Say, sayEnglish } from './tableWords.js'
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

const EMPTY_CELLS = ['Page not read', 'No answer']
const LINK_HEAD = ['Link', 'Answer', 'Source quote', 'Result']
const FAILED_RESULT = ['Failed', 'Not read yet', 'No answer from the model']

/**
 * What could be run again in a table, given the message that asked for it. Null when nothing failed. A
 * table written in another language is known by passing how that language says it: the person may have
 * changed language since.
 */
export function retryableRows(table: Table, asked: string, says: Say[] = []): Retryable | null {
	const all = [sayEnglish, ...says]
	const prefix = all
		.map((say) => say(COLUMN_ASKED, { question: '' }))
		.find((start) => asked.startsWith(start))
	const column = prefix !== undefined
	const head = table.columns.join('|')
	if (!column && !all.some((say) => LINK_HEAD.map((each) => say(each)).join('|') === head))
		return null
	const empty = new Set(['', ...all.flatMap((say) => EMPTY_CELLS.map((each) => say(each)))])
	const failedWords = all.flatMap((say) => FAILED_RESULT.map((each) => say(each)))
	const last = table.columns.length - 1
	const rows = table.rows.flatMap((row, at) => {
		const cell = row[last] ?? ''
		const failed = column ? empty.has(cell) : failedWords.some((word) => cell.startsWith(word))
		return failed && (!column || at < MAX_COLUMN_ROWS) ? [at] : []
	})
	if (!rows.length) return null
	return {
		kind: column ? 'column' : 'links',
		question: column ? asked.slice(prefix.length) : questionIn(asked),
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
	const { reader, ask, signal, onReading, onProgress, say = sayEnglish } = options
	if (!reader) return table
	const links = rows.map((at) => table.rows[at]?.[0] ?? '')
	const run = await followLinks(startLinkRun(links.join('\n'), MAX_COLUMN_ROWS), reader, {
		signal,
		onProgress: (now) =>
			onReading?.(now.links.filter((page) => page.status !== 'waiting').length, now.links.length),
	})
	const answers: LinkAnswer[] = await answerLinks(run, question, ask, { signal, onProgress })
	for (const row of findMarkdownTable(answerTable(answers, 0, say))?.rows ?? []) {
		const at = rows.find((index) => table.rows[index]?.[0] === row[0])
		if (at !== undefined) out[at] = row
	}
	return { columns: table.columns, rows: out }
}
