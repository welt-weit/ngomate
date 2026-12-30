import { GENERATED, LANGUAGES } from './generated.js'
import { SAFETY_SENTENCES } from './protected.js'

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
export const CONTEXT = '\u0004'

/**
 * The same English word in two places can need two translations: "Open" as a policy and "Open" as a
 * button. Say which, and the translator is shown the context beside the word.
 */
export function inContext(context: string, english: string): string {
	return `${context}${CONTEXT}${english}`
}

/**
 * Says a sentence in a language, from its words as they are when it is said. A regional language
 * (pt-BR) reads its own words first and then those of the language it belongs to (pt), whichever of
 * the two was added first.
 */
function make(code?: string): Translate {
	const base = code?.split('-')[0]
	const codes = code ? (base && base !== code ? [code, base] : [code]) : []
	return (english, values) => {
		let own: string | undefined
		for (const each of codes) {
			const table = Object.hasOwn(TABLES, each) ? TABLES[each] : undefined
			if (table && Object.hasOwn(table, english)) {
				own = table[english]
				break
			}
		}
		const text = own ?? english.slice(english.indexOf(CONTEXT) + 1)
		if (!values) return text
		return text.replace(/\{(\w+)\}/g, (hole, name: string) =>
			String(Object.hasOwn(values, name) ? (values[name] ?? hole) : hole),
		)
	}
}

export const english = make()

/** What the app shipped with, so a language added again starts from this and not from the last file. */
const BUILT_IN: Record<string, Record<string, string>> = { ...TABLES }

const translators = new Map(Object.keys(TABLES).map((code) => [code, make(code)] as const))

/**
 * One more language beside the built-in ones. Words for a language that is there already are added over
 * the ones it came with, so a person can mend a line without making the rest again. Adding the same
 * language again replaces the earlier file, so a line taken out stays out.
 */
export function addLanguage(language: WelcomeLanguage, words: Record<string, string>): void {
	const known = WELCOME_LANGUAGES.findIndex((each) => each.code === language.code)
	if (known < 0) WELCOME_LANGUAGES.push(language)
	else {
		// A file with no name of its own leaves the name the language had.
		const own = WELCOME_LANGUAGES[known] as WelcomeLanguage
		// The direction is the new file's own: a file without X-Direction is left to right.
		const { dir: _earlier, ...rest } = own
		WELCOME_LANGUAGES[known] = {
			...rest,
			...language,
			label: language.label === language.code ? own.label : language.label,
		}
	}
	const own = Object.hasOwn(BUILT_IN, language.code) ? BUILT_IN[language.code] : undefined
	const merged = { ...own, ...words }
	// What the app already says in this language (or in the language a regional one sits on) about
	// leaving the computer stays as it is: a file from outside is not read by anyone we know.
	const theirs = own ?? BUILT_IN[language.code.split('-')[0] as string]
	if (theirs)
		for (const sentence of SAFETY_SENTENCES) {
			const kept = theirs[sentence]
			if (kept !== undefined) merged[sentence] = kept
		}
	TABLES[language.code] = merged
	translators.set(language.code, make(language.code))
}

export function directionOf(code: string): 'ltr' | 'rtl' {
	return WELCOME_LANGUAGES.find((each) => each.code === code)?.dir ?? 'ltr'
}

/** For the list to choose from: the computer's own language first. */
export function languagesToChoose(): WelcomeLanguage[] {
	const own = welcomeLanguage(undefined)
	return [...WELCOME_LANGUAGES].sort((a, b) => Number(b.code === own) - Number(a.code === own))
}

/** Every language's words as they are now, for reading text that may be in any of them. */
export function allTranslators(): Translate[] {
	return WELCOME_LANGUAGES.map(({ code }) => wordsFor(code))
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
