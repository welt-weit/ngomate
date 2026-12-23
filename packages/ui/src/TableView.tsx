import { type Table, findMarkdownTable, numberOf, retryableRows, tableToCsv } from '@ngomate/core'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import type { NgomateHost } from './host.js'
import { usePrimitives } from './primitives.js'
import { printPart } from './print.js'
import { useUi } from './words/context.js'
import { WELCOME_LANGUAGES, wordsFor } from './words/index.js'

const ALL_LANGUAGES = WELCOME_LANGUAGES.map(({ code }) => wordsFor(code))

const LINK = /^https?:\/\/\S+$/i

/** A cell that is only a web address becomes a link, which opens outside this window. */
function cellContent(text: string): ReactNode {
	if (LINK.test(text))
		return (
			<a href={text} target="_blank" rel="noreferrer noopener">
				{text}
			</a>
		)
	return text
}

type Order = { column: number; descending: boolean } | null

/** Numbers sort as numbers, everything else as words, empty cells last either way. */
export function sortRows(rows: string[][], order: Order): string[][] {
	if (!order) return rows
	const { column, descending } = order
	const values = rows.map((row) => row[column] ?? '')
	const numbers = values.every((value) => !value.trim() || numberOf(value) !== null)
	const compare = (a: string, b: string) => {
		if (!a.trim() || !b.trim()) return Number(!a.trim()) - Number(!b.trim())
		const result = numbers
			? (numberOf(a) as number) - (numberOf(b) as number)
			: a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })
		return descending ? -result : result
	}
	return rows
		.map((row, index) => ({ row, index }))
		.sort((a, b) => compare(a.row[column] ?? '', b.row[column] ?? '') || a.index - b.index)
		.map(({ row }) => row)
}

/** The rows with the words in any column, every word of the filter being somewhere in the row. */
export function filterRows(rows: string[][], filter: string): string[][] {
	const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
	if (!words.length) return rows
	return rows.filter((row) => {
		const line = row.join(' ').toLowerCase()
		return words.every((word) => line.includes(word))
	})
}

/** What a table tab asks its chat to do with the table. */
export type TableWork = { question: string } | { retry: true } | { table: Table }
export type TableRequest = { index: number } & TableWork

/**
 * A table to read and work with, in the place of the chat when the chat is too narrow for it: sort by a
 * column, filter by words, copy or save as CSV, ask every row one more question, run the failed rows again
 * and correct cells. Changes are saved in the answer the table came from.
 */
export function TableView({
	table,
	title,
	host,
	onProblem,
	onRequest,
	failed = 0,
}: {
	table: Table
	title: string
	host: NgomateHost
	onProblem: (err: unknown) => void
	onRequest?: (work: TableWork) => void
	/** Rows that came back with nothing and can be run again. */
	failed?: number
}) {
	const ui = useUi()
	const { Button, Input } = usePrimitives()
	const [order, setOrder] = useState<Order>(null)
	const [filter, setFilter] = useState('')
	const [copied, setCopied] = useState(false)
	const [question, setQuestion] = useState('')
	const [draft, setDraft] = useState<string[][] | null>(null)
	const shown = useMemo(
		() => sortRows(filterRows(table.rows, filter), order),
		[table.rows, filter, order],
	)
	const sortBy = (column: number) =>
		setOrder((now) =>
			now?.column !== column
				? { column, descending: false }
				: now.descending
					? null
					: { column, descending: true },
		)
	const ofShown: Table = { columns: table.columns, rows: shown }

	return (
		<section className="ngm-table-view" aria-label={title}>
			<div className="ngm-table-bar">
				<h2>{title}</h2>
				<Input
					aria-label={ui('Filter rows')}
					placeholder={ui('Filter rows')}
					value={filter}
					onChange={(event) => setFilter(event.target.value)}
				/>
				<output className="ngm-muted">
					{shown.length === table.rows.length
						? ui('{n} rows', { n: table.rows.length })
						: ui('{shown} of {total} rows', { shown: shown.length, total: table.rows.length })}
				</output>
				{onRequest && failed > 0 && !draft && (
					<Button onClick={() => onRequest({ retry: true })}>
						{ui('Retry {n} failed', { n: failed })}
					</Button>
				)}
				{onRequest && !draft && (
					<Button onClick={() => setDraft(table.rows.map((row) => [...row]))}>
						{ui('Edit cells')}
					</Button>
				)}
				{onRequest && draft && (
					<>
						<Button
							variant="primary"
							onClick={() => {
								onRequest({ table: { columns: table.columns, rows: draft } })
								setDraft(null)
							}}
						>
							{ui('Save changes')}
						</Button>
						<Button onClick={() => setDraft(null)}>{ui('Cancel')}</Button>
					</>
				)}
				<Button
					onClick={() =>
						navigator.clipboard
							.writeText(tableToCsv(ofShown))
							.then(() => setCopied(true), onProblem)
					}
				>
					{copied ? ui('Copied') : ui('Copy as CSV')}
				</Button>
				{!draft && (
					<Button
						onClick={(event) => {
							const view = event.currentTarget.closest('.ngm-table-view')
							const shownTable = view?.querySelector('table')
							if (shownTable) printPart(shownTable, title)
						}}
					>
						{ui('Print or PDF')}
					</Button>
				)}
				<Button
					onClick={() => void host.saveDocument('table.csv', tableToCsv(ofShown)).catch(onProblem)}
				>
					{ui('Save as CSV')}
				</Button>
			</div>
			{onRequest && !draft && (
				<form
					className="ngm-table-bar"
					onSubmit={(event) => {
						event.preventDefault()
						if (question.trim()) onRequest({ question: question.trim() })
						setQuestion('')
					}}
				>
					<Input
						aria-label={ui('Question for every row')}
						placeholder={ui('Ask every row a question, as a new column')}
						value={question}
						onChange={(event) => setQuestion(event.target.value)}
					/>
					<Button type="submit" disabled={!question.trim()}>
						{ui('Add column')}
					</Button>
				</form>
			)}
			<div className="ngm-table-scroll">
				<table className="ngm-table">
					<thead>
						<tr>
							{table.columns.map((column, index) => {
								const sorted = order?.column === index ? order : null
								return (
									<th
										// biome-ignore lint/suspicious/noArrayIndexKey: columns are fixed for a table
										key={index}
										aria-sort={sorted ? (sorted.descending ? 'descending' : 'ascending') : 'none'}
									>
										<button type="button" className="ngm-table-sort" onClick={() => sortBy(index)}>
											{column}
											<span aria-hidden="true">
												{sorted ? (sorted.descending ? ' ▼' : ' ▲') : ''}
											</span>
										</button>
									</th>
								)
							})}
						</tr>
					</thead>
					<tbody>
						{/* While editing, the rows stay as written: no sorting or filtering under the cursor. */}
						{(draft ?? shown).map((row, rowIndex) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: rows have no id of their own
							<tr key={rowIndex}>
								{row.map((cell, index) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: columns are fixed for a table
									<td key={index}>
										{draft ? (
											<Input
												aria-label={`${table.columns[index]}, row ${rowIndex + 1}`}
												value={cell}
												onChange={(event) =>
													setDraft(
														draft.map((each, at) =>
															at === rowIndex
																? each.map((old, column) =>
																		column === index ? event.target.value : old,
																	)
																: each,
														),
													)
												}
											/>
										) : (
											cellContent(cell)
										)}
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
				{!draft && !shown.length && <p className="ngm-muted">{ui('No row has those words.')}</p>}
			</div>
		</section>
	)
}

/**
 * A table from one answer, read from the conversation when the tab opens and again whenever the
 * conversation changes, so a tab left open does not show what the answer used to say.
 */
export function TableTab({
	host,
	conversationId,
	index,
	version,
	onRequest,
}: {
	host: NgomateHost
	conversationId: string
	onRequest?: (work: TableWork) => void
	index: number
	/** Changes when the conversation is saved. */
	version?: string
}) {
	const ui = useUi()
	const [state, setState] = useState<
		{ title: string; table: Table | null; failed: number } | 'loading'
	>('loading')
	const [problem, setProblem] = useState<string | null>(null)
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again when the conversation is saved
	useEffect(() => {
		let current = true
		host
			.readConversation(conversationId)
			.then((conversation) => {
				if (!current) return
				const content = conversation?.messages[index]?.content
				const table = typeof content === 'string' ? findMarkdownTable(content) : null
				const asked = conversation?.messages[index - 1]?.content
				setState({
					title: conversation?.title || 'Table',
					table,
					failed:
						(table &&
							typeof asked === 'string' &&
							retryableRows(table, asked, ALL_LANGUAGES)?.rows.length) ||
						0,
				})
			})
			.catch(
				(err) =>
					current && setProblem(err instanceof Error ? err.message : ui('It could not be read.')),
			)
		return () => {
			current = false
		}
	}, [host, conversationId, index, version, ui])

	if (problem) return <p className="ngm-error">{problem}</p>
	if (state === 'loading') return <p className="ngm-muted">{ui('Loading…')}</p>
	if (!state.table) return <p className="ngm-muted">{ui('That answer has no table any more.')}</p>
	return (
		<TableView
			table={state.table}
			title={state.title}
			host={host}
			onRequest={onRequest}
			failed={state.failed}
			onProblem={(err) => setProblem(err instanceof Error ? err.message : ui('That did not work.'))}
		/>
	)
}
