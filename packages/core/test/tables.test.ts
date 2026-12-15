import { describe, expect, it } from 'vitest'
import { filterTable, groupTable, numberOf, parseTable, summarizeTable } from '../src/tables.js'

const CSV =
	'Project,Region,Cost\nWells,North,"1.200,50"\nSchool,North,300\nWells,South,"400,5"\nClinic,South,\n'

describe('tables', () => {
	it('reads comma, semicolon and tab files, with quotes and a leading mark', () => {
		expect(parseTable(CSV).rows).toHaveLength(4)
		expect(parseTable('﻿a;b\n1;2\n').columns).toEqual(['a', 'b'])
		expect(parseTable('a\tb\n1\t2').rows).toEqual([['1', '2']])
		expect(parseTable('a,b\n"x, y","say ""hi"""\n').rows).toEqual([['x, y', 'say "hi"']])
		expect(parseTable('a,b\n"line\nbreak",2').rows).toEqual([['line\nbreak', '2']])
		expect(parseTable('')).toEqual({ columns: [], rows: [] })
	})

	it('reads a number as people write it', () => {
		expect(numberOf('1.200,50')).toBe(1200.5)
		expect(numberOf('1,200.50')).toBe(1200.5)
		expect(numberOf('€ 12')).toBe(12)
		expect(numberOf('40 USD')).toBe(40)
		expect(numberOf('-3')).toBe(-3)
		expect(numberOf('1,000')).toBe(1000)
		expect(numberOf('2,5')).toBe(2.5)
		expect(numberOf('about ten')).toBeNull()
		expect(numberOf('')).toBeNull()
	})

	it('says what is in each column, adding in code', () => {
		const text = summarizeTable(parseTable(CSV))
		expect(text).toContain('4 rows, 3 columns')
		expect(text).toContain('Cost (numbers): sum 1901, mean 633.67')
		expect(text).toContain('1 empty')
		expect(text).toContain('Region (text): 2 different')
	})

	it('groups rows and adds a column, saying what was not a number', () => {
		const text = groupTable(parseTable(CSV), 'region', 'cost')
		expect(text).toContain('- North: 2 rows, cost total 1500.5')
		expect(text).toContain('- South: 2 rows, cost total 400.5 (1 not a number)')
		expect(text).toContain('Total cost: 1901')
		expect(groupTable(parseTable(CSV), 'Project')).toContain('- Wells: 2 rows')
	})

	it('names the columns when one is asked for that is not there', () => {
		expect(groupTable(parseTable(CSV), 'country')).toContain(
			'The columns are: Project, Region, Cost',
		)
		expect(filterTable(parseTable(CSV), 'nope', 'x')).toContain('There is no column')
	})

	it('lists the rows that contain a word', () => {
		const text = filterTable(parseTable(CSV), 'Project', 'well')
		expect(text).toContain('2 rows have "well" in Project')
		expect(text).toContain('Wells | South | 400,5')
	})
})
