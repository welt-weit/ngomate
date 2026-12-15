import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { addLanguage, directionOf, languagesToChoose } from '../src/words/index.js'

const styles = readFileSync(join(__dirname, '../src/styles.css'), 'utf8')

describe('right-to-left languages', () => {
	it('styles by start and end, so a screen can be turned round', () => {
		// The one float has its own rule for the other direction.
		const fixed = styles
			.split('\n')
			.filter((line) =>
				/(margin|padding|border)-(left|right)|^\s*(left|right):|text-align: *(left|right)/.test(
					line,
				),
			)
		expect(fixed).toEqual([])
	})

	it('takes a language written from right to left', () => {
		expect(directionOf('de')).toBe('ltr')
		addLanguage({ code: 'qab', label: 'Made up', dir: 'rtl' }, {})
		expect(directionOf('qab')).toBe('rtl')
		expect(languagesToChoose().map((each) => each.code)).toContain('qab')
	})
})
