import { GENERATED, LANGUAGES } from './generated.js'

/**
 * The interface in the person's language. The English sentence is the key, so a missing one shows in
 * English. The words are written in packages/ui/locales/*.po and built into `generated.ts`.
 */
export const TABLES: Record<string, Record<string, string>> = { ...GENERATED }

export type WelcomeLanguage = { code: string; label: string; dir?: 'rtl' }

/**
 * Each named as its speakers write it, for someone who reads nothing else on the screen. A language
 * written from right to left says so, and the whole screen then runs that way.
 */
export const WELCOME_LANGUAGES: WelcomeLanguage[] = [
	{ code: 'en', label: 'English' },
	...(LANGUAGES as WelcomeLanguage[]),
]

export type Translate = (english: string, values?: Record<string, string | number>) => string

/** Where a context and a sentence meet in a key. The same character gettext uses. */
const CONTEXT = '\u0004'

/**
 * The same English word in two places can need two translations: "Open" as a policy and "Open" as a
 * button. Say which, and the translator is shown the context beside the word.
 */
export function inContext(context: string, english: string): string {
	return `${context}${CONTEXT}${english}`
}

function make(table: Record<string, string> | undefined): Translate {
	return (english, values) => {
		const own = table && Object.hasOwn(table, english) ? table[english] : undefined
		const text = own ?? english.slice(english.indexOf(CONTEXT) + 1)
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

/**
 * What the person chose, or else what their computer is set to, where there are words for it. A regional
 * tag such as pt-BR finds its own words first (pt-BR.po), then those of its language (pt).
 */
export function welcomeLanguage(chosen: string | undefined): string {
	const set = chosen || (typeof navigator === 'undefined' ? '' : navigator.language)
	const exact = Object.keys(TABLES).find((code) => code.toLowerCase() === set.toLowerCase())
	if (exact) return exact
	const code = set.split('-')[0]?.toLowerCase() ?? ''
	return Object.hasOwn(TABLES, code) ? code : 'en'
}

/** A sentence in every language it can have been written in, so a note is read back in any. */
export function everyWay(sentence: string): string[] {
	return [sentence, ...Object.values(TABLES).flatMap((table) => table[sentence] ?? [])]
}
