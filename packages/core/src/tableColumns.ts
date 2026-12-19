import { pagePrompt, readPageAnswer } from './linkAnswers.js'
import { type LinkReader, followLinks, startLinkRun } from './linkRun.js'
import { type Say, sayEnglish } from './tableWords.js'
import type { Table } from './tables.js'

/**
 * One more column on a table: a question put to each row. A row with a web address is answered from that
 * page, any other row from its own cells. As with the link run, the model is asked for an answer and a
 * quote, and code decides whether the quote is really there.
 */
export const MAX_COLUMN_ROWS = 100

/** A cell that is only a web address, written bare or as a Markdown link. */
const ADDRESS = /^(?:(https?:\/\/\S+)|\[[^\]]*\]\((https?:\/\/[^\s)]+)\))$/i

const addressIn = (row: string[]) => {
	for (const cell of row) {
		const found = ADDRESS.exec(cell.trim())
		if (found) return found[1] ?? found[2]
	}
}

export type ColumnOptions = {
	/** Reads the pages the rows link to. Without it, rows are answered from their cells. */
	reader?: LinkReader
	ask: (prompt: string, signal?: AbortSignal) => Promise<string>
	signal?: AbortSignal
	/** While the linked pages are fetched, before any row is asked. */
	onReading?: (done: number, total: number) => void
	onProgress?: (done: number, total: number) => void
	/** How to say what the app writes in a cell. English when left out. */
	say?: Say
}

const heading = (question: string) => question.replace(/\s+/g, ' ').trim().slice(0, 60)

export async function addColumn(
	table: Table,
	question: string,
	{ reader, ask, signal, onReading, onProgress, say = sayEnglish }: ColumnOptions,
): Promise<Table> {
	const rows = table.rows.slice(0, MAX_COLUMN_ROWS)
	const links = rows.map((row) => (reader ? addressIn(row) : undefined))
	// The address as the run will write it, so each row finds its own page again.
	const written = links.map((link) => (link ? startLinkRun(link).links[0]?.url : undefined))
	const wanted = links.filter((link): link is string => !!link)
	const run =
		reader && wanted.length
			? // Every row asked for may link somewhere, so the limit is the rows', not a paste's.
				await followLinks(startLinkRun(wanted.join('\n'), MAX_COLUMN_ROWS), reader, {
					signal,
					onProgress: (now) =>
						onReading?.(
							now.links.filter((page) => page.status !== 'waiting').length,
							now.links.length,
						),
				})
			: null
	const pages = new Map(run?.links.map((page) => [page.url, page]))

	const cells: string[] = []
	for (const [at, row] of rows.entries()) {
		if (signal?.aborted) break
		const url = written[at]
		let title: string
		let text: string
		if (url) {
			const page = pages.get(url)
			if (page?.status !== 'read') {
				cells.push(say('Page not read'))
				onProgress?.(at + 1, rows.length)
				continue
			}
			title = page.title || page.url
			text = page.text ?? ''
		} else {
			title = row[0] ?? ''
			text = table.columns.map((column, index) => `${column}: ${row[index] ?? ''}`).join('\n')
		}
		try {
			const reply = await ask(pagePrompt(question, { url: title, title, text }), signal)
			const read = readPageAnswer(reply, text)
			cells.push(
				read.verdict === 'supported'
					? (read.answer as string)
					: read.verdict === 'unsupported'
						? say('{answer} (check: not in the source)', { answer: read.answer as string })
						: read.verdict === 'not_found'
							? say('Not found')
							: say('No answer'),
			)
		} catch {
			cells.push(say('No answer'))
		}
		onProgress?.(at + 1, rows.length)
	}
	return {
		columns: [...table.columns, heading(question)],
		rows: table.rows.map((row, at) => [...row, cells[at] ?? '']),
	}
}
