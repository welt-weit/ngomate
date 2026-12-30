import { readFileSync, readdirSync } from 'node:fs'
import { TABLE_WORDS, describeSchedule, listOf, parseSkillFile } from '@ngomate/core'
import { describe, expect, it } from 'vitest'
import { QUESTIONS, aboutText, fileText, readAbout, toldOn } from '../src/about.js'
import { sayReason } from '../src/runJob.js'
import {
	TABLES,
	WELCOME_LANGUAGES,
	english,
	inContext,
	welcomeLanguage,
	wordsFor,
} from '../src/words/index.js'
import { SAFETY_SENTENCES } from '../src/words/protected.js'

const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')

/** Every sentence the welcome screens ask to have translated. */
function asked(): string[] {
	const found = new Set<string>()
	for (const name of [
		'GetToKnow.tsx',
		'Chat.tsx',
		'about.ts',
		'material.ts',
		'readAloud.ts',
		'facts.ts',
		'SkillRun.tsx',
		'skillFile.ts',
	]) {
		const code = source(name)
		// Each call, with any choice between two sentences inside it.
		for (const call of code.matchAll(
			/(?:\bt|\bui|\bwelcome)\(\s*((?:[\w.]+ \?[^'"]*)?(?:'[^']*'[\s:?]*(?:[\w.]+ === '[^']*'[\s?]*)?)+)/g,
		)) {
			for (const sentence of (call[1] ?? '').matchAll(/(?<!=== )'([^']*)'/g)) {
				if (sentence[1]) found.add(sentence[1])
			}
		}
		// Sentences kept in state or thrown, and translated where they are shown.
		// The chat's own errors are the app's, which is in English; its `why` is shown on a card.
		const kept =
			name === 'Chat.tsx'
				? /why:\s*'([^']+)'/g
				: /(?:setNote|setProblem|new Error)\s*\(?\s*'([^']+)'/g
		for (const said of code.matchAll(kept)) {
			found.add(said[1] as string)
		}
	}
	for (const question of QUESTIONS) {
		for (const each of [question.heading, question.ask, question.why, question.more])
			found.add(each)
	}
	// The words of the skills that come with the app, as a person reads them.
	for (const skill of shippedSkills()) {
		found.add(skill.title)
		found.add(skill.description)
		for (const step of skill.steps) {
			for (const key of ['ask', 'why', 'say', 'file', 'next']) {
				if (step.fields[key]) found.add(step.fields[key] as string)
			}
			for (const key of ['options']) {
				for (const option of listOf(step.fields[key])) found.add(option)
			}
			// A column is shown with a capital letter, as the row card writes it.
			for (const column of listOf(step.fields.columns)) {
				found.add(column.replace(/^./, (letter) => letter.toUpperCase()))
			}
		}
	}
	return [...found]
}

function shippedSkills() {
	const folder = new URL('../../../apps/desktop/src/skills/', import.meta.url)
	return readdirSync(folder, { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => parseSkillFile(readFileSync(new URL(`${entry.name}/SKILL.md`, folder), 'utf8')))
}

describe('the safety sentences', () => {
	it('keeps a list of safety sentences that all still exist as sentences of the app', () => {
		const template = readFileSync(new URL('../locales/template.pot', import.meta.url), 'utf8')
		for (const sentence of SAFETY_SENTENCES)
			expect(template, sentence).toContain(`msgid "${sentence.replace(/"/g, '\\"')}"`)
	})
})

describe('the welcome screens in other languages', () => {
	it('have every sentence in every language offered', () => {
		const sentences = asked()
		expect(sentences.length).toBeGreaterThan(90)
		for (const { code } of WELCOME_LANGUAGES.filter((each) => each.code !== 'en')) {
			const missing = sentences.filter((sentence) => !TABLES[code]?.[sentence])
			expect(missing, code).toEqual([])
		}
	})

	it('keep the same blanks to fill in', () => {
		const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
		for (const [code, table] of Object.entries(TABLES)) {
			for (const [english, other] of Object.entries(table)) {
				expect(blanks(other), `${code}: ${english}`).toEqual(blanks(english))
			}
		}
	})

	it('read a note back whatever language it was written in', () => {
		const about = { answers: { work: 'Wir bohren Brunnen.', needs: 'Rohre.' }, rest: '' }
		for (const { code } of WELCOME_LANGUAGES) {
			const t = wordsFor(code)
			const note = aboutText(about, '2027-01-02', t)
			expect(readAbout(note), code).toEqual(about)
			expect(toldOn(note), code).toBe('2027-01-02')
			expect(fileText(about, '2027-01-02', [], t), code).toContain(`## ${t('Our work')}\n`)
		}
	})
})

describe('the everyday screens in other languages', () => {
	/** Every sentence those screens ask to have translated, either side of a choice included. */
	function shown(): string[] {
		const found = new Set<string>()
		for (const name of [
			'Chat.tsx',
			'TabBar.tsx',
			'TableView.tsx',
			'WorkPanel.tsx',
			'Settings.tsx',
			'ToolsPanel.tsx',
			'useAddLanguage.tsx',
			'AddonsPanel.tsx',
			'panels.tsx',
			'TeamPanel.tsx',
			'PolicyPanel.tsx',
			'JobDialog.tsx',
			'TaskDialog.tsx',
			'DraftCard.tsx',
			'UpdateNotice.tsx',
			'ProfileMenu.tsx',
			'primitives.tsx',
			'policyCheck.ts',
			'runJob.ts',
			'useJobs.ts',
			'useVoice.ts',
			'readAloud.ts',
			'drafts.ts',
			'material.ts',
			'NgomateApp.tsx',
			'useChat.ts',
		]) {
			for (const call of source(name).matchAll(/\bui\(\s*'((?:[^'\\]|\\.)*)'/g)) {
				found.add((call[1] as string).replace(/\\([\\'])/g, '$1'))
			}
		}
		const titles = /const PAGE_TITLES[^{]*\{([^}]*)\}/.exec(source('NgomateApp.tsx'))?.[1] ?? ''
		for (const title of titles.matchAll(/'([^']+)'/g)) found.add(title[1] as string)
		for (const word of TABLE_WORDS) found.add(word)
		for (const label of ['Chats', 'Tasks', 'Jobs', 'Today', 'Yesterday', 'Last 7 days', 'Earlier'])
			found.add(label)
		return [...found]
	}

	it('have every sentence in every language offered', () => {
		const sentences = shown()
		expect(sentences.length).toBeGreaterThan(80)
		for (const { code } of WELCOME_LANGUAGES.filter((each) => each.code !== 'en')) {
			const missing = sentences.filter((sentence) => !TABLES[code]?.[sentence])
			expect(missing, code).toEqual([])
		}
	})
})

describe('a word in its context', () => {
	it('reads the translation made for that context, and plain English where there is none', () => {
		expect(wordsFor('de')(inContext('policy', 'Open'))).toBe('Offen')
		expect(english(inContext('policy', 'Open'))).toBe('Open')
		expect(wordsFor('de')(inContext('nowhere', 'Open'))).toBe('Open')
	})
})

describe('a regional language tag', () => {
	it('reads the words of its language, and its own where there are some', () => {
		expect(welcomeLanguage('pt-BR')).toBe('pt')
		expect(welcomeLanguage('de-AT')).toBe('de')
		expect(welcomeLanguage('xx-YY')).toBe('en')
		TABLES['pt-BR'] = { Yes: 'Sim' }
		try {
			expect(welcomeLanguage('pt-br')).toBe('pt-BR')
		} finally {
			Reflect.deleteProperty(TABLES, 'pt-BR')
		}
		expect(welcomeLanguage('constructor')).toBe('en')
	})
})

describe('a schedule and a recorded reason in another language', () => {
	it('says the schedule in the language, and in English where there is none', () => {
		const weekly = { every: 'week', day: 'mon', time: '09:00' } as const
		expect(describeSchedule(weekly)).toBe('Every Monday at 09:00')
		expect(describeSchedule(weekly, wordsFor('de'))).toBe('Jeden Montag um 09:00')
		expect(describeSchedule({ every: 'month', day: 3, time: '08:00' }, wordsFor('fr'))).toBe(
			'Le 3 de chaque mois à 08:00',
		)
	})

	it('says a recorded reason with a name in it, and leaves one it does not know as it is', () => {
		const reason =
			'The task "Funding" is not there. If it is gone for good, delete this job and make it again.'
		expect(sayReason(reason)).toBe(reason)
		expect(sayReason(reason, wordsFor('de'))).toContain('„Funding“')
		expect(sayReason('Something nobody wrote a key for.', wordsFor('de'))).toBe(
			'Something nobody wrote a key for.',
		)
		expect(
			sayReason('The result could not be written to the file "A": disk full', wordsFor('es')),
		).toContain('archivo «A»')
	})
})
