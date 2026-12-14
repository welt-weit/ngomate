/**
 * The languages a person can name as theirs: the ones the built-in speech model knows. One choice
 * serves the whole app, so nobody sets a language twice.
 */
const CODES = (
	'af am ar as az ba be bg bn bo br bs ca cs cy da de el en es et eu fa fi fo fr gl gu ha haw he ' +
	'hi hr ht hu hy id is it ja jw ka kk km kn ko la lb ln lo lt lv mg mi mk ml mn mr ms mt my ne ' +
	'nl nn no oc pa pl ps pt ro ru sa sd si sk sl sn so sq sr su sv sw ta te tg th tk tl tr tt uk ' +
	'ur uz vi yi yo yue zh'
).split(' ')

/** Where the speech model's code is not the one the rest of the world uses. */
const STANDARD: Record<string, string> = { jw: 'jv' }

function nameIn(locale: string, code: string): string | undefined {
	try {
		return new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' }).of(code)
	} catch {
		return undefined
	}
}

/** The language's name in English, for the model and for a list read in English. */
export function languageName(code: string): string {
	return nameIn('en', STANDARD[code] ?? code) ?? code
}

export type Language = { code: string; label: string }

/** Every language, named as its speakers write it with the English name beside it, by English name. */
export function languages(): Language[] {
	return CODES.map((code) => {
		const english = languageName(code)
		const own = nameIn(STANDARD[code] ?? code, STANDARD[code] ?? code)
		const label =
			own && own.toLocaleLowerCase() !== english.toLocaleLowerCase()
				? `${own} (${english})`
				: english
		return { code, english, label }
	})
		.sort((a, b) => a.english.localeCompare(b.english))
		.map(({ code, label }) => ({ code, label }))
}

/** Told to the model, so answers come in the person's language even when the material is in another. */
export function answerLanguage(code: string | undefined): string {
	return code
		? `The person's language is ${languageName(code)}. Write in it unless they ask for another.`
		: ''
}
