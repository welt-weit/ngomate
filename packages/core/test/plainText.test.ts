import { describe, expect, it } from 'vitest'
import { plainText } from '../src/plainText.js'

describe('plainText', () => {
	it('takes the marks out and keeps the words, lists and addresses', () => {
		expect(
			plainText(
				'## Plan\n\n- **Water** first, *then* training\n- See [the call](https://example.org/a)',
			),
		).toBe('Plan\n\n- Water first, then training\n- See the call (https://example.org/a)')
	})

	it('leaves arithmetic and file names alone', () => {
		expect(plainText('2 * 3 * 4 and report_final_v2')).toBe('2 * 3 * 4 and report_final_v2')
	})

	it('writes a table as lines with tabs', () => {
		expect(plainText('| A | B |\n| - | - |\n| 1 | 2 |\n\nDone.')).toBe('A\tB\n1\t2\n\nDone.')
	})

	it('keeps the underscores of code and addresses', () => {
		expect(plainText('Run `__init__` at https://example.org/a__b__c **now**')).toBe(
			'Run __init__ at https://example.org/a__b__c now',
		)
	})

	it('copies code as written', () => {
		expect(plainText('Run:\n\n```\n# keep **this**\n```')).toBe('Run:\n\n# keep **this**')
	})
})
