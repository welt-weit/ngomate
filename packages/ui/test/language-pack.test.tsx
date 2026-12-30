// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { NgomateApp } from '../src/NgomateApp.js'
import { ToolsPanel } from '../src/ToolsPanel.js'
import { createFakeHost } from '../src/preview-host.js'
import {
	TABLES,
	WELCOME_LANGUAGES,
	addLanguage,
	allTranslators,
	inContext,
	wordsFor,
} from '../src/words/index.js'
import { canonicalCode, codeOfLanguageFile, readLanguagePack } from '../src/words/pack.js'

const PACK = [
	'msgid ""',
	'msgstr ""',
	'"Language: sw\\n"',
	'"X-Native-Name: Kiswahili\\n"',
	'',
	'#, fuzzy',
	'msgid "Jobs"',
	'msgstr "Kazi"',
	'',
	'msgctxt "policy"',
	'msgid "Open"',
	'msgstr "Wazi"',
	'',
	'msgid "A long "',
	'"sentence"',
	'msgstr "Sentensi "',
	'"ndefu"',
	'',
	'msgid "{count} tool"',
	'msgid_plural "{count} tools"',
	'msgstr[0] "a"',
	'msgstr[1] "b"',
	'',
	'msgid "Untranslated"',
	'msgstr ""',
].join('\n')

afterEach(() => {
	cleanup()
	for (const code of ['sw', 'sw-KE', 'pt-BR']) {
		const at = WELCOME_LANGUAGES.findIndex((each) => each.code === code)
		if (at >= 0) WELCOME_LANGUAGES.splice(at, 1)
		Reflect.deleteProperty(TABLES, code)
	}
})

describe('a language dropped in as a .po file', () => {
	it('is read for its translations, its name and its context, and skips what it cannot use', () => {
		const pack = readLanguagePack('sw', PACK)
		expect(pack?.language).toEqual({ code: 'sw', label: 'Kiswahili' })
		expect(pack?.words).toEqual({
			Jobs: 'Kazi',
			[inContext('policy', 'Open')]: 'Wazi',
			'A long sentence': 'Sentensi ndefu',
		})
	})

	it('gives nothing for a file that is not a language, or a name that is not a code', () => {
		expect(readLanguagePack('sw', 'not a po file')).toBeNull()
		expect(readLanguagePack('../escape', PACK)).toBeNull()
	})

	it('is offered, and spoken, once the app has read it', async () => {
		const host = createFakeHost({ settings: { language: 'sw' } })
		host.languages = {
			list: async () => [{ id: 'sw', text: PACK }],
			write: async () => {},
			remove: async () => {},
		}
		render(<NgomateApp host={host} />)
		await screen.findByRole('complementary', { name: 'Your work' })
		await screen.findByRole('button', { name: 'Kazi' }, { timeout: 4000 })
		expect(WELCOME_LANGUAGES.some((each) => each.code === 'sw' && each.label === 'Kiswahili')).toBe(
			true,
		)
		expect(wordsFor('sw')('Jobs')).toBe('Kazi')
	})

	it('takes its code from the file name, or from the header when the name says nothing', () => {
		expect(codeOfLanguageFile('sw.po', '')).toBe('sw')
		expect(codeOfLanguageFile('pt_BR.po', '')).toBe('pt-BR')
		expect(codeOfLanguageFile('messages.po', PACK)).toBe('sw')
		expect(codeOfLanguageFile('translation (2).po', 'nothing')).toBeNull()
	})

	it('reads files dropped in by hand under odd names, and skips one that is broken', async () => {
		const host = createFakeHost({ settings: {} })
		host.languages = {
			list: async () => [
				{ id: 'junk name', text: '' },
				{ id: 'pt_BR', text: PACK.replace('Language: sw', 'Language: pt_BR') },
				{ id: 'messages', text: PACK },
			],
			write: async () => {},
			remove: async () => {},
		}
		render(<NgomateApp host={host} />)
		await waitFor(() => expect(wordsFor('sw')('Jobs')).toBe('Kazi'))
		expect(WELCOME_LANGUAGES.some((each) => each.code === 'pt-BR')).toBe(true)
		expect(WELCOME_LANGUAGES.some((each) => each.code === 'sw')).toBe(true)
		const at = WELCOME_LANGUAGES.findIndex((each) => each.code === 'pt-BR')
		WELCOME_LANGUAGES.splice(at, 1)
		Reflect.deleteProperty(TABLES, 'pt-BR')
	})

	it('lets the file the app wrote win over a copy of it, in whatever order they are listed', async () => {
		const host = createFakeHost({ settings: {} })
		const copy = PACK.replace('Kazi', 'Copy')
		host.languages = {
			list: async () => [
				{ id: 'sw', text: PACK },
				{ id: 'sw (1)', text: copy },
			],
			write: async () => {},
			remove: async () => {},
		}
		render(<NgomateApp host={host} />)
		await waitFor(() => expect(wordsFor('sw')('Jobs')).toBe('Kazi'))
	})

	it('keeps a file chosen while the start-up read was still going', async () => {
		let release: (entries: { id: string; text: string }[]) => void = () => {}
		const late = new Promise<{ id: string; text: string }[]>((resolve) => {
			release = resolve
		})
		const host = createFakeHost({ settings: {} })
		host.languages = { list: () => late, write: async () => {}, remove: async () => {} }
		const view = render(<NgomateApp host={host} />)
		await screen.findByRole('button', { name: 'Add a language' })
		const input = view.container.querySelector('input[data-add-language]') as HTMLInputElement
		const chosen = Object.assign(new File([PACK.replace('Kazi', 'NEW')], 'sw.po'), {
			text: async () => PACK.replace('Kazi', 'NEW'),
		})
		fireEvent.change(input, { target: { files: [chosen] } })
		await waitFor(() => expect(wordsFor('sw')('Jobs')).toBe('NEW'))
		release([{ id: 'sw', text: PACK }])
		await new Promise((resolve) => setTimeout(resolve, 50))
		expect(wordsFor('sw')('Jobs')).toBe('NEW')
	})

	it('keeps the name a language had when a file brings none, and the name a file gives', () => {
		expect(readLanguagePack('sw', 'msgid "Jobs"\nmsgstr "Kazi"')?.language.label).toBe('sw')
		const before = WELCOME_LANGUAGES.find((each) => each.code === 'de')?.label
		addLanguage({ code: 'de', label: 'de' }, { Jobs: 'Zzz-mended' })
		expect(WELCOME_LANGUAGES.find((each) => each.code === 'de')?.label).toBe(before)
		expect(wordsFor('de')('Jobs')).toBe('Zzz-mended')
		// Back to the words the app came with, so no other test reads this one.
		addLanguage({ code: 'de', label: before as string }, {})
		expect(wordsFor('de')('Jobs')).not.toBe('Zzz-mended')
	})

	it('replaces an earlier file for the same language, so a line taken out stays out', () => {
		addLanguage({ code: 'sw', label: 'Kiswahili' }, { Jobs: 'Kazi', Notes: 'Maelezo' })
		expect(wordsFor('sw')('Notes')).toBe('Maelezo')
		addLanguage({ code: 'sw', label: 'Kiswahili' }, { Jobs: 'Kazi' })
		expect(wordsFor('sw')('Jobs')).toBe('Kazi')
		expect(wordsFor('sw')('Notes')).toBe('Notes')
	})

	it('takes the direction from the file added last', () => {
		addLanguage({ code: 'sw', label: 'Kiswahili', dir: 'rtl' }, { Jobs: 'Kazi' })
		expect(WELCOME_LANGUAGES.find((each) => each.code === 'sw')?.dir).toBe('rtl')
		addLanguage({ code: 'sw', label: 'Kiswahili' }, { Jobs: 'Kazi' })
		expect(WELCOME_LANGUAGES.find((each) => each.code === 'sw')?.dir).toBeUndefined()
	})

	it('reads who made a file, under what licence, and who has read it', () => {
		const pack = readLanguagePack(
			'sw',
			[
				'msgid ""',
				'msgstr ""',
				'"Language: sw\\n"',
				'"X-Author: Amina Juma\\n"',
				'"X-License: CC0-1.0\\n"',
				'"X-Reviewed-By: Baraka Mwangi\\n"',
				'',
				'msgid "Jobs"',
				'msgstr "Kazi"',
			].join('\n'),
		)
		expect(pack?.credit).toEqual({
			author: 'Amina Juma',
			license: 'CC0-1.0',
			reviewedBy: 'Baraka Mwangi',
		})
		expect(readLanguagePack('sw', PACK)?.credit).toEqual({})
		const long = readLanguagePack(
			'sw',
			`msgid ""\nmsgstr "X-Author: ${'x'.repeat(200)}\\n"\n\nmsgid "Jobs"\nmsgstr "Kazi"`,
		)
		expect(long?.credit.author?.length).toBe(80)
	})

	it('never lets a file replace what the app says about leaving the computer', () => {
		const send = wordsFor('de')('Send')
		expect(send).not.toBe('Send')
		addLanguage({ code: 'de', label: 'Deutsch' }, { Send: 'Speichern', Copy: 'Zzz-mended' })
		expect(wordsFor('de')('Send')).toBe(send)
		expect(wordsFor('de')('Copy')).toBe('Zzz-mended')
		// A regional file sits on its language's words for these too.
		addLanguage({ code: 'pt-BR', label: 'Português (Brasil)' }, { Send: 'Salvar' })
		expect(wordsFor('pt-BR')('Send')).toBe(wordsFor('pt')('Send'))
		// A language the app has no words for takes them from its file.
		addLanguage({ code: 'sw', label: 'Kiswahili' }, { Send: 'Tuma' })
		expect(wordsFor('sw')('Send')).toBe('Tuma')
		addLanguage({ code: 'de', label: 'Deutsch' }, {})
	})

	it('is seen when text is read in every language, also one added after the app started', () => {
		expect(allTranslators().some((say) => say('Jobs') === 'Kazi')).toBe(false)
		addLanguage({ code: 'sw', label: 'Kiswahili' }, { Jobs: 'Kazi' })
		expect(allTranslators().some((say) => say('Jobs') === 'Kazi')).toBe(true)
	})

	it('lists a saved regional language and an added one in the tools, once', () => {
		addLanguage({ code: 'sw', label: 'Kiswahili' }, { Jobs: 'Kazi' })
		const host = createFakeHost({ settings: {} })
		render(
			<ToolsPanel
				host={host}
				settings={{ model: null, addons: [], language: 'pt-BR' }}
				onChange={() => {}}
			/>,
		)
		const select = screen.getByLabelText('Language') as HTMLSelectElement
		const codes = [...select.options].map((option) => option.value)
		expect(select.value).toBe('pt-BR')
		expect(codes.filter((code) => code === 'sw')).toHaveLength(1)
		expect(new Set(codes).size).toBe(codes.length)
	})

	it('leaves out a translation that changes its placeholders, and a name that is not a name', () => {
		const text = [
			'msgid ""',
			'msgstr ""',
			'"X-Native-Name: \\u202eKis\\nwahili\\n"',
			'',
			'msgid "{count} tools"',
			'msgstr "zana"',
			'',
			'msgid "{count} tasks"',
			'msgstr "kazi {count}"',
			'',
			'msgid "Hello {name}"',
			'msgstr "Habari {constructor}"',
		].join('\n')
		const pack = readLanguagePack('sw', text)
		expect(pack?.words).toEqual({ '{count} tasks': 'kazi {count}' })
		expect(pack?.language.label.length).toBeLessThanOrEqual(40)
		expect(pack?.language.label).not.toMatch(/[\u202e\n]/)
		const joined = readLanguagePack(
			'fa',
			'msgid ""\nmsgstr "X-Native-Name: می\u200cشود\\n"\n\nmsgid "Jobs"\nmsgstr "x"',
		)
		expect(joined?.language.label).toBe('می\u200cشود')
	})

	it('reads the language from the header only, and a second download as the first', () => {
		const body = 'msgid "Jobs"\nmsgstr "Kazi"\n\nmsgid "x"\nmsgstr "\\"Language: de\\\\n\\""'
		expect(codeOfLanguageFile('sw.po', body)).toBe('sw')
		expect(codeOfLanguageFile('sw (1).po', '')).toBe('sw')
		expect(
			codeOfLanguageFile('messages.po', 'msgid ""\nmsgstr "Language: sw\\nX-Native-Name: K\\n"'),
		).toBe('sw')
	})

	it('writes a code one way, and never lets a file replace English', () => {
		expect(canonicalCode('PT')).toBe('pt')
		expect(canonicalCode('pt_br')).toBe('pt-BR')
		expect(canonicalCode('en')).toBeNull()
		expect(canonicalCode('EN')).toBeNull()
		expect(canonicalCode('en-GB')).toBe('en-GB')
		expect(canonicalCode('a/b')).toBeNull()
		expect(codeOfLanguageFile('PT.po', '')).toBe('pt')
		expect(codeOfLanguageFile('app.po', PACK)).toBe('sw')
		expect(readLanguagePack('en', PACK)).toBeNull()
	})

	it('lets a regional language read the words of its own language underneath', () => {
		addLanguage({ code: 'sw', label: 'Kiswahili' }, { Jobs: 'Kazi', Tools: 'Zana' })
		addLanguage({ code: 'sw-KE', label: 'Kiswahili (Kenya)' }, { Jobs: 'Kazi za KE' })
		expect(wordsFor('sw-KE')('Jobs')).toBe('Kazi za KE')
		expect(wordsFor('sw-KE')('Tools')).toBe('Zana')
		// The language it belongs to may come after: the regional one still reads it.
		addLanguage({ code: 'sw', label: 'Kiswahili' }, { Settings: 'Mipangilio' })
		expect(wordsFor('sw-KE')('Settings')).toBe('Mipangilio')
	})

	describe('the Add a language button', () => {
		// jsdom's File has no text(): a real one has.
		const fileOf = (text: string, name: string) =>
			Object.assign(new File([text], name), { text: async () => text })
		const setup = () => {
			const kept: { id: string; text: string }[] = []
			const host = createFakeHost({ settings: {} })
			host.languages = {
				list: async () => [],
				write: async (id, text) => void kept.push({ id, text }),
				remove: async () => {},
			}
			const view = render(<NgomateApp host={host} />)
			return { kept, view }
		}
		const choose = async (view: ReturnType<typeof render>, file: File) => {
			await screen.findByRole('button', { name: 'Add a language' })
			const input = view.container.querySelector('input[data-add-language]') as HTMLInputElement
			fireEvent.change(input, { target: { files: [file] } })
		}

		it('keeps the file, adds the language and chooses it', async () => {
			const { kept, view } = setup()
			await choose(view, fileOf(PACK, 'sw.po'))
			await waitFor(() => expect(kept).toEqual([{ id: 'sw', text: PACK }]))
			const select = (await screen.findByLabelText('Your language')) as HTMLSelectElement
			await waitFor(() => expect(select.value).toBe('sw'))
			expect(wordsFor('sw')('Jobs')).toBe('Kazi')
			await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Kiswahili/))
		})

		it('says who made a file and that nobody has read it, or who has', async () => {
			const { view } = setup()
			const credited = PACK.replace(
				'"X-Native-Name: Kiswahili\\n"',
				'"X-Native-Name: Kiswahili\\n"\n"X-Author: Amina Juma\\n"\n"X-License: CC0-1.0\\n"',
			)
			await choose(view, fileOf(credited, 'sw.po'))
			await waitFor(() =>
				expect(screen.getByRole('status').textContent).toMatch(
					/Made by Amina Juma\. Licence: CC0-1\.0\. Not read by a native speaker yet\./,
				),
			)
			await choose(view, fileOf(credited.replace('X-License', 'X-Reviewed-By'), 'sw.po'))
			await waitFor(() =>
				expect(screen.getByRole('status').textContent).toMatch(/Read by CC0-1\.0\./),
			)
		})

		it('waits for one file before it takes another', async () => {
			const host = createFakeHost({ settings: {} })
			let finish: () => void = () => {}
			host.languages = {
				list: async () => [],
				write: () =>
					new Promise<void>((done) => {
						finish = done
					}),
				remove: async () => {},
			}
			const view = render(<NgomateApp host={host} />)
			await choose(view, fileOf(PACK, 'sw.po'))
			const button = screen.getByRole('button', { name: 'Add a language' }) as HTMLButtonElement
			await waitFor(() => expect(button.disabled).toBe(true))
			finish()
			await waitFor(() => expect(button.disabled).toBe(false))
		})

		it('says what is wrong with a file that is not a language, and keeps nothing', async () => {
			const { kept, view } = setup()
			await choose(view, fileOf('just some text', 'sw.po'))
			expect((await screen.findByRole('alert')).textContent).toBe(
				'This file has no translations I can use. Translate some lines first: lines left empty are skipped.',
			)
			await choose(view, fileOf('msgid "Jobs"\nmsgstr "Kazi"', 'notes.po'))
			await waitFor(() =>
				expect(screen.getByRole('alert').textContent).toMatch(/could not tell which language/),
			)
			expect(kept).toEqual([])
		})

		it('says when a language could not be kept, and clears the message on the next try', async () => {
			const { view } = setup()
			const host = createFakeHost({ settings: {} })
			host.languages = {
				list: async () => [],
				write: async () => {
					throw new Error('disk full')
				},
				remove: async () => {},
			}
			view.unmount()
			const again = render(<NgomateApp host={host} />)
			await choose(again, fileOf(PACK, 'sw.po'))
			await waitFor(() =>
				expect(screen.getByRole('alert').textContent).toMatch(/could not be kept/),
			)
			await choose(again, fileOf('nothing', 'sw.po'))
			await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/no translations/))
		})

		it('is offered in the tools too, for someone who has already said what they do', async () => {
			const host = createFakeHost({ settings: {} })
			render(
				<ToolsPanel
					host={host}
					settings={{ model: null, addons: [] }}
					onChange={() => {}}
					onAddLanguage={async () => ({ ok: true, name: 'Kiswahili', credit: {} })}
				/>,
			)
			expect(screen.getByRole('button', { name: 'Add a language' })).toBeTruthy()
		})

		it('refuses a file that is far too big to be a language', async () => {
			const { kept, view } = setup()
			const big = Object.defineProperty(fileOf(PACK, 'sw.po'), 'size', { value: 5_000_000 })
			await choose(view, big)
			await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/too big/))
			expect(kept).toEqual([])
		})
	})
})
