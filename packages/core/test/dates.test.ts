import { describe, expect, it } from 'vitest'
import { extractDates, findDatesNotIn, findUnsourcedDates } from '../src/dates.js'

describe('dates', () => {
	it('does not read a day that the month does not have', () => {
		expect(extractDates('31 June 2027').size).toBe(0)
		expect(extractDates('30 February 2027').size).toBe(0)
		expect(extractDates('29 February 2028').has('2028-02-29')).toBe(true)
		expect(extractDates('29 February 2027').size).toBe(0)
	})

	it('reads a date as each language writes it', () => {
		for (const written of [
			'2027-03-15',
			'15 March 2027',
			'March 15th, 2027',
			'15. März 2027',
			'15 mars 2027',
			'15 de marzo de 2027',
			'15 de março de 2027',
			'15.3.2027',
			'15/03/2027',
			'03/15/2027',
		]) {
			expect([...extractDates(`Deadline: ${written}.`)], written).toEqual(['2027-03-15'])
		}
		for (const written of [
			'1er mars 2027',
			'1.º de marzo de 2027',
			'1ro de marzo del 2027',
			'1st of March 2027',
			'01-03-2027',
			'01.03.27',
		]) {
			expect([...extractDates(written)], written).toEqual(['2027-03-01'])
		}
		for (const range of ['1-3 May 2027', 'vom 1.-3. Mai 2027', 'May 1-3, 2027']) {
			expect([...extractDates(range)].sort(), range).toEqual(['2027-05-01', '2027-05-03'])
		}
		expect([...extractDates('15 ago 2027, 2 de set. de 2027')].sort()).toEqual([
			'2027-08-15',
			'2027-09-02',
		])
	})

	it('does not invent dates from lists and everyday words', () => {
		for (const written of [
			'1. May 2027: kickoff',
			'See section 5. March 2027 is the deadline',
			'Phase 2 set 2027 as the target year',
			'We set 15 2000 litre tanks',
			'we held 25 out 2000 seedlings',
			'clause 12.04.01 and version 10.11.12',
		]) {
			expect([...extractDates(written)], written).toEqual([])
		}
		expect(findDatesNotIn('Due 03/04/2027.', 'Due March 4, 2027.')).toEqual([])
		expect([...extractDates('Phase 2 - 15 March 2027, Milestone 1 – 15 March 2027')]).toEqual([
			'2027-03-15',
		])
	})

	it('takes versions, amounts and words for what they are', () => {
		expect(extractDates('v1.2.3, 15.000.2027, 99.99.2027, about 3 marks in 2027').size).toBe(0)
	})

	it('accepts either reading of a source that could be both, and flags an invented date', () => {
		expect(findDatesNotIn('Due 4 March 2027.', 'Due 03/04/2027.')).toEqual([])
		expect(findDatesNotIn('Frist ist der 15. März 2027.', 'Keine Frist genannt.')).toEqual([
			'2027-03-15',
		])
		expect(findUnsourcedDates({ due: '2027-03-15' }, ['Frist: 15.03.2027'])).toEqual([])
		expect(findUnsourcedDates({ due: '2027-03-16' }, ['Frist: 15.03.2027'])).toEqual(['2027-03-16'])
	})
})
