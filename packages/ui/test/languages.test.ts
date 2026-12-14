import { describe, expect, it } from 'vitest'
import { answerLanguage, languageName, languages } from '../src/languages.js'

describe('languages', () => {
	it('names each one as its speakers write it, with the English name', () => {
		const list = languages()
		expect(list.find((language) => language.code === 'de')?.label).toBe('Deutsch (German)')
		expect(list.find((language) => language.code === 'en')?.label).toBe('English')
		// Every code has a name to show, never the bare code.
		expect(list.filter((language) => language.label === language.code)).toEqual([])
	})

	it('knows the code the speech model writes differently', () => {
		expect(languageName('jw')).toBe('Javanese')
	})

	it('tells the model the language only when one is chosen', () => {
		expect(answerLanguage('sw')).toContain('Swahili')
		expect(answerLanguage(undefined)).toBe('')
	})
})
