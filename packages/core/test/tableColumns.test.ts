import { describe, expect, it } from 'vitest'
import { findMarkdownTable, tableToMarkdown } from '../src/markdownTables.js'
import { addColumn } from '../src/tableColumns.js'

const reader = {
	fetch: async (url: string) => {
		if (url.includes('gone')) throw new Error('x answered 404.')
		return 'The deadline is 1 March for all applicants.'
	},
	read: (text: string) => ({ title: 'Call', text }),
}

describe('addColumn', () => {
	it('answers linked rows from their page and marks what could not be read', async () => {
		const table = {
			columns: ['Link'],
			rows: [['https://example.org/a'], ['https://example.org/gone']],
		}
		const out = await addColumn(table, 'When is the deadline?', {
			reader,
			ask: async () => 'ANSWER: 1 March\nQUOTE: The deadline is 1 March',
		})
		expect(out.columns).toEqual(['Link', 'When is the deadline?'])
		expect(out.rows.map((row) => row[1])).toEqual(['1 March', 'Page not read'])
	})

	it('follows a Markdown link in a cell, and more linked rows than one paste may hold', async () => {
		const rows = Array.from({ length: 45 }, (_, at) => [`[Call](https://example.org/${at})`])
		const out = await addColumn({ columns: ['Link'], rows }, 'When?', {
			reader,
			ask: async () => 'ANSWER: 1 March\nQUOTE: The deadline is 1 March',
		})
		expect(out.rows.map((row) => row[1])).toEqual(rows.map(() => '1 March'))
	})

	it('answers other rows from their cells and flags a quote that is not there', async () => {
		const prompts: string[] = []
		const out = await addColumn({ columns: ['Name', 'Town'], rows: [['Ada', 'Lagos']] }, 'Where?', {
			ask: async (prompt) => {
				prompts.push(prompt)
				return 'ANSWER: Accra\nQUOTE: lives in Accra'
			},
		})
		expect(prompts[0]).toContain('Town: Lagos')
		expect(out.rows[0]?.[2]).toBe('Accra (check: not in the source)')
	})

	it('leaves the rows it did not reach empty when stopped', async () => {
		const stop = new AbortController()
		const out = await addColumn(
			{
				columns: ['A', 'B'],
				rows: [
					['1', '2'],
					['3', '4'],
				],
			},
			'q',
			{
				signal: stop.signal,
				ask: async () => {
					stop.abort()
					return 'ANSWER: NOT FOUND'
				},
			},
		)
		expect(out.rows.map((row) => row[2])).toEqual(['Not found', ''])
	})

	it('survives being written as Markdown and read again', () => {
		const table = { columns: ['A', 'B'], rows: [['x | y', 'two\nlines']] }
		expect(findMarkdownTable(tableToMarkdown(table))?.rows).toEqual([['x | y', 'two lines']])
	})
})
