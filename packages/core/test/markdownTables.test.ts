import { describe, expect, it } from 'vitest'
import { findMarkdownTable, tableToCsv, tableToTsv } from '../src/markdownTables.js'
import { parseTable } from '../src/tables.js'

describe('findMarkdownTable', () => {
	it('reads the first table out of an answer with text around it', () => {
		const table = findMarkdownTable(
			'Here you go:\n\n| Link | Result |\n| --- | :---: |\n| https://a.org | Read |\n| https://b.org | Failed: gone |\n\nDone.',
		)
		expect(table).toEqual({
			columns: ['Link', 'Result'],
			rows: [
				['https://a.org', 'Read'],
				['https://b.org', 'Failed: gone'],
			],
		})
	})

	it('pads short rows, cuts long ones and keeps an escaped pipe', () => {
		const table = findMarkdownTable('| A | B |\n|---|---|\n| 1 |\n| 2 | 3 | 4 |\n| x \\| y | z |')
		expect(table?.rows).toEqual([
			['1', ''],
			['2', '3'],
			['x | y', 'z'],
		])
	})

	it('is null for text with no table, or a lone line of pipes', () => {
		expect(findMarkdownTable('No table here.')).toBeNull()
		expect(findMarkdownTable('a | b\nstill text')).toBeNull()
	})

	it('stops at the first line that is not a row', () => {
		expect(findMarkdownTable('| A | B |\n| - | - |\n| 1 | 2 |\n\n| 3 | 4 |')?.rows).toHaveLength(1)
	})
})

describe('tableToCsv', () => {
	it('quotes what needs it and reads back the same', () => {
		const table = {
			columns: ['Name', 'Note'],
			rows: [
				['A, B', 'said "hi"'],
				['C', 'line\nbreak'],
			],
		}
		expect(parseTable(tableToCsv(table))).toEqual(table)
	})
})

describe('cells a spreadsheet would run', () => {
	it('are kept as text, and numbers stay numbers', () => {
		const table = { columns: ['A', 'B', 'C'], rows: [['=1+1', '@SUM(A1)', '+HYPERLINK("x")']] }
		expect(tableToTsv(table)).toBe("A\tB\tC\n'=1+1\t'@SUM(A1)\t'+HYPERLINK(\"x\")")
		expect(tableToCsv(table)).toContain("'=1+1")
	})

	it('leaves amounts, phone numbers and names as they are', () => {
		const row = ['-€500', '-12%', '+43 (0)660 1234', '@handle', '- none (yet)']
		const table = { columns: ['1', '2', '3', '4', '5'], rows: [row] }
		expect(tableToTsv(table)).toBe(`1\t2\t3\t4\t5\n${row.join('\t')}`)
	})

	it('paste without the marks', () => {
		const table = { columns: ['Funder'], rows: [['**Acme** [call](https://example.org/a)']] }
		expect(tableToTsv(table)).toBe('Funder\nAcme call (https://example.org/a)')
	})
})
