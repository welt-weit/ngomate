import { de } from './de.js'
import { es } from './es.js'
import { fr } from './fr.js'
import { pt } from './pt.js'
import { skillsDe } from './skills-de.js'
import { skillsEs } from './skills-es.js'
import { skillsFr } from './skills-fr.js'
import { skillsPt } from './skills-pt.js'
import { uiDe } from './ui-de.js'
import { uiEs } from './ui-es.js'
import { uiFr } from './ui-fr.js'
import { uiPt } from './ui-pt.js'

/**
 * The welcome screens in the person's language. The English sentence is the key, so a missing one
 * shows in English. The rest of the interface is English.
 */
export const TABLES: Record<string, Record<string, string>> = {
	de: { ...uiDe, ...de, ...skillsDe },
	es: { ...uiEs, ...es, ...skillsEs },
	fr: { ...uiFr, ...fr, ...skillsFr },
	pt: { ...uiPt, ...pt, ...skillsPt },
}

export type WelcomeLanguage = { code: string; label: string; dir?: 'rtl' }

/**
 * Each named as its speakers write it, for someone who reads nothing else on the screen. A language
 * written from right to left says so, and the whole screen then runs that way.
 */
export const WELCOME_LANGUAGES: WelcomeLanguage[] = [
	{ code: 'en', label: 'English' },
	{ code: 'de', label: 'Deutsch' },
	{ code: 'fr', label: 'Français' },
	{ code: 'es', label: 'Español' },
	{ code: 'pt', label: 'Português' },
]

export type Translate = (english: string, values?: Record<string, string | number>) => string

function make(table: Record<string, string> | undefined): Translate {
	return (english, values) => {
		const text = table?.[english] ?? english
		if (!values) return text
		return text.replace(/\{(\w+)\}/g, (hole, name: string) => String(values[name] ?? hole))
	}
}

export const english = make(undefined)

const translators = new Map(
	Object.entries(TABLES).map(([code, table]) => [code, make(table)] as const),
)

/** One more language beside the built-in ones. */
export function addLanguage(language: WelcomeLanguage, words: Record<string, string>): void {
	if (!TABLES[language.code]) WELCOME_LANGUAGES.push(language)
	TABLES[language.code] = words
	translators.set(language.code, make(words))
}

export function directionOf(code: string): 'ltr' | 'rtl' {
	return WELCOME_LANGUAGES.find((each) => each.code === code)?.dir ?? 'ltr'
}

/** For the list to choose from: the computer's own language first. */
export function languagesToChoose(): WelcomeLanguage[] {
	const own = welcomeLanguage(undefined)
	return [...WELCOME_LANGUAGES].sort((a, b) => Number(b.code === own) - Number(a.code === own))
}

export function wordsFor(code: string): Translate {
	return translators.get(code) ?? english
}

/** What the person chose, or else what their computer is set to, where there are words for it. */
export function welcomeLanguage(chosen: string | undefined): string {
	const set = chosen || (typeof navigator === 'undefined' ? '' : navigator.language)
	const code = set.split('-')[0]?.toLowerCase() ?? ''
	return TABLES[code] ? code : 'en'
}

/** A sentence in every language it can have been written in, so a note is read back in any. */
export function everyWay(sentence: string): string[] {
	return [sentence, ...Object.values(TABLES).flatMap((table) => table[sentence] ?? [])]
}
