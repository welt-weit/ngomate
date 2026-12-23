import { describe, expect, it } from 'vitest'
import {
	CONTEXT,
	check,
	keyOf,
	languageCodes,
	parsePo,
	readLanguage,
	sentencesInCode,
	tables,
	writePo,
} from './words.mjs'

describe('the language files', () => {
	it('read back as they were written, with quotes, new lines and flags', () => {
		const entries = [
			{
				msgid: 'Say "hi"\nthere',
				msgstr: 'Sag „hi“\n\\dort',
				flags: ['fuzzy'],
				references: ['Chat.tsx'],
				notes: ['Greeting'],
			},
			{ msgid: 'Plain', msgstr: '', flags: [], references: [], notes: [] },
		]
		const back = parsePo(writePo(entries, 'de')).filter((entry) => entry.msgid)
		expect(back).toEqual(entries)
	})

	it('read a file as Poedit saves it, with a wrapped line', () => {
		const text = [
			'msgid ""',
			'msgstr ""',
			'"Language: sw\\n"',
			'',
			'#, fuzzy',
			'msgid ""',
			'"A long "',
			'"sentence"',
			'msgstr ""',
			'"Sentensi "',
			'"ndefu"',
		].join('\n')
		const entries = parsePo(text)
		expect(entries[0]?.msgstr).toBe('Language: sw\n')
		expect(entries[1]).toMatchObject({
			msgid: 'A long sentence',
			msgstr: 'Sentensi ndefu',
			flags: ['fuzzy'],
		})
	})

	it('tell one word from another by its context', () => {
		const [open, button] = parsePo(
			[
				'msgctxt "policy"',
				'msgid "Open"',
				'msgstr "Offen"',
				'',
				'msgid "Open"',
				'msgstr "Öffnen"',
			].join('\n'),
		)
		expect(keyOf(open)).not.toBe(keyOf(button))
		expect(keyOf(button)).toBe('Open')
		expect(tables().de?.[`policy${CONTEXT}Open`]).toBeTruthy()
		expect(sentencesInCode().has(`policy${CONTEXT}Open`)).toBe(true)
	})

	it('are complete, keep every placeholder, and match the table the app reads', () => {
		const { problems } = check()
		expect(problems).toEqual([])
	})

	it('give every language the same sentences', () => {
		const codes = languageCodes()
		expect(codes).toEqual(expect.arrayContaining(['de', 'es', 'fr', 'pt']))
		const [first, ...rest] = codes.map((code) => readLanguage(code).map((entry) => entry.msgid))
		for (const other of rest) expect(other).toEqual(first)
		expect(Object.keys(tables().de ?? {}).length).toBeGreaterThan(600)
	})
})
