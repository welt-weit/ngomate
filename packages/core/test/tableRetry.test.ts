import { describe, expect, it } from 'vitest'
import { replaceMarkdownTable } from '../src/markdownTables.js'
import { type Retryable, retryRows, retryableRows } from '../src/tableRetry.js'

const reader = {
	fetch: async () => 'The deadline is 1 March for all applicants.',
	read: (text: string) => ({ title: 'Call', text }),
}
const ask = async () => 'ANSWER: 1 March\nQUOTE: The deadline is 1 March'

describe('retrying failed rows', () => {
	it('asks only the rows of a column that have nothing', async () => {
		const table = {
			columns: ['Name', 'When?'],
			rows: [
				['A', '5 May'],
				['B', 'No answer'],
			],
		}
		const retry = retryableRows(table, 'Add a column: When?')
		expect(retry?.rows).toEqual([1])
		const out = await retryRows(table, retry as Retryable, {
			ask: async () => 'ANSWER: NOT FOUND',
		})
		expect(out.rows).toEqual([
			['A', '5 May'],
			['B', 'Not found'],
		])
	})

	it('reads again only the links that failed, keeping the others', async () => {
		const table = {
			columns: ['Link', 'Answer', 'Source quote', 'Result'],
			rows: [
				['https://example.org/a', 'x', '', 'The page does not say'],
				['https://example.org/b', '', '', 'Failed: The site took too long to answer.'],
			],
		}
		const retry = retryableRows(table, 'When is the deadline? https://example.org/a')
		const out = await retryRows(table, retry as Retryable, { reader, ask })
		expect(out.rows[0]).toEqual(table.rows[0])
		expect(out.rows[1]?.[1]).toBe('1 March')
	})

	it('offers nothing for a table that is neither', () => {
		expect(retryableRows({ columns: ['A', 'B'], rows: [['1', '']] }, 'List them')).toBeNull()
	})

	it('writes a changed table back among the words around it', () => {
		const text = 'Here:\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\nDone.'
		const out = replaceMarkdownTable(text, { columns: ['A', 'B'], rows: [['1', '3']] })
		expect(out).toBe('Here:\n\n| A | B |\n| --- | --- |\n| 1 | 3 |\n\nDone.')
	})
})
