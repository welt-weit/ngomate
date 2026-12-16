import { type Table, findMarkdownTable, numberOf, tableToCsv } from '@ngomate/core'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import type { NgomateHost } from './host.js'
import { usePrimitives } from './primitives.js'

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

/**
 * A table to read and work with, in the place of the chat when the chat is too narrow for it: sort by a
 * column, filter by words, copy or save as CSV. It shows what the answer says and changes nothing in it.
 */
export function TableView({
	table,
	title,
	host,
	onProblem,
	onAddColumn,
}: {
	table: Table
	title: string
	host: NgomateHost
	onProblem: (err: unknown) => void
	/** Asks a question of every row; the answers come back as a new table. */
	onAddColumn?: (question: string) => void
}) {
	const { Button, Input } = usePrimitives()
	const [order, setOrder] = useState<Order>(null)
	const [filter, setFilter] = useState('')
	const [copied, setCopied] = useState(false)
	const [question, setQuestion] = useState('')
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
					aria-label="Filter rows"
					placeholder="Filter rows"
					value={filter}
					onChange={(event) => setFilter(event.target.value)}
				/>
				<output className="ngm-muted">
					{shown.length === table.rows.length
						? `${table.rows.length} rows`
						: `${shown.length} of ${table.rows.length} rows`}
				</output>
				<Button
					onClick={() =>
						navigator.clipboard
							.writeText(tableToCsv(ofShown))
							.then(() => setCopied(true), onProblem)
					}
				>
					{copied ? 'Copied' : 'Copy as CSV'}
				</Button>
				<Button
					onClick={() => void host.saveDocument('table.csv', tableToCsv(ofShown)).catch(onProblem)}
				>
					Save as CSV
				</Button>
			</div>
			{onAddColumn && (
				<form
					className="ngm-table-bar"
					onSubmit={(event) => {
						event.preventDefault()
						if (question.trim()) onAddColumn(question.trim())
						setQuestion('')
					}}
				>
					<Input
						aria-label="Question for every row"
						placeholder="Ask every row a question, as a new column"
						value={question}
						onChange={(event) => setQuestion(event.target.value)}
					/>
					<Button type="submit" disabled={!question.trim()}>
						Add column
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
						{shown.map((row, rowIndex) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: rows have no id of their own
							<tr key={rowIndex}>
								{row.map((cell, index) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: columns are fixed for a table
									<td key={index}>{cellContent(cell)}</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
				{!shown.length && <p className="ngm-muted">No row has those words.</p>}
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
	onAddColumn,
}: {
	host: NgomateHost
	conversationId: string
	onAddColumn?: (question: string) => void
	index: number
	/** Changes when the conversation is saved. */
	version?: string
}) {
	const [state, setState] = useState<{ title: string; table: Table | null } | 'loading'>('loading')
	const [problem, setProblem] = useState<string | null>(null)
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again when the conversation is saved
	useEffect(() => {
		let current = true
		host
			.readConversation(conversationId)
			.then((conversation) => {
				if (!current) return
				const content = conversation?.messages[index]?.content
				setState({
					title: conversation?.title || 'Table',
					table: typeof content === 'string' ? findMarkdownTable(content) : null,
				})
			})
			.catch(
				(err) =>
					current && setProblem(err instanceof Error ? err.message : 'It could not be read.'),
			)
		return () => {
			current = false
		}
	}, [host, conversationId, index, version])

	if (problem) return <p className="ngm-error">{problem}</p>
	if (state === 'loading') return <p className="ngm-muted">Loading…</p>
	if (!state.table) return <p className="ngm-muted">That answer has no table any more.</p>
	return (
		<TableView
			table={state.table}
			title={state.title}
			host={host}
			onAddColumn={onAddColumn}
			onProblem={(err) => setProblem(err instanceof Error ? err.message : 'That did not work.')}
		/>
	)
}
