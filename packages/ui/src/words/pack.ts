import { CONTEXT, type WelcomeLanguage } from './index.js'

const readEscapes = (text: string) =>
	text.replace(/\\(["\\nrt])/g, (_, c: string) =>
		c === 'n' ? '\n' : c === 'r' ? '\r' : c === 't' ? '\t' : c,
	)

const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join(' ')

/** The header and the translations of a gettext file, as written. Plural forms are not used and are skipped. */
function parsePo(text: string): { header: string; words: Record<string, string> } {
	const words: Record<string, string> = {}
	let header = ''
	for (const block of text.split(/\r?\n\s*\r?\n/)) {
		const fields: Record<string, string> = {}
		let field = ''
		let plural = false
		for (const raw of block.split(/\r?\n/)) {
			const line = raw.trim()
			const key = /^(msgctxt|msgid_plural|msgid|msgstr(?:\[\d+\])?)\s+"(.*)"$/.exec(line)
			if (key) {
				field = key[1] as string
				if (field === 'msgid_plural' || field.startsWith('msgstr[')) plural = true
				fields[field] = readEscapes(key[2] as string)
			} else if (line.startsWith('"') && line.endsWith('"') && field) {
				fields[field] = (fields[field] ?? '') + readEscapes(line.slice(1, -1))
			}
		}
		if (fields.msgid === undefined || plural) continue
		if (fields.msgid === '') header = fields.msgstr ?? ''
		// A translation that drops or renames a {placeholder} would show the wrong thing, or hide what is
		// being named: it is left out, and the sentence stays in English.
		else if (fields.msgstr && holes(fields.msgstr) === holes(fields.msgid))
			words[fields.msgctxt ? `${fields.msgctxt}${CONTEXT}${fields.msgid}` : fields.msgid] =
				fields.msgstr
	}
	return { header, words }
}

/** A name for the list: one line, no control or direction-changing characters, not longer than a name is. */
const cleanName = (name: string, longest = 40) =>
	name
		// Joiners (U+200C, U+200D) stay: Persian and Indic names are spelled with them.
		.replace(/[\p{Cc}\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu, '')
		.trim()
		.slice(0, longest)

/**
 * A language a person dropped in as a gettext file, read as it is: the words it has a translation for, and
 * its name in its own words from the header. A file that is not a language, or has no translations, gives
 * nothing.
 */
export function readLanguagePack(
	code: string,
	text: string,
): { language: WelcomeLanguage; words: Record<string, string>; credit: LanguageCredit } | null {
	if (canonicalCode(code) !== code) return null
	const { header, words } = parsePo(text)
	if (!Object.keys(words).length) return null
	const label = cleanName(/^X-Native-Name: (.+)$/m.exec(header)?.[1] ?? '') || code
	const dir = /^X-Direction: rtl$/m.test(header) ? ('rtl' as const) : undefined
	return { language: { code, label, ...(dir ? { dir } : {}) }, words, credit: creditOf(header) }
}

/** Who made a language file, under what licence, and who has read it: what its header says, as lines. */
export type LanguageCredit = { author?: string; license?: string; reviewedBy?: string }

const CREDIT_MAX = 80

const creditOf = (header: string): LanguageCredit => {
	const line = (field: string) => {
		const value = new RegExp(`^${field}: (.+)$`, 'm').exec(header)?.[1] ?? ''
		return cleanName(value, CREDIT_MAX) || undefined
	}
	const author = line('X-Author')
	const license = line('X-License')
	const reviewedBy = line('X-Reviewed-By')
	return {
		...(author ? { author } : {}),
		...(license ? { license } : {}),
		...(reviewedBy ? { reviewedBy } : {}),
	}
}

/**
 * The language code a chosen file stands for: the `Language:` line a translation tool writes in its header, or,
 * without one, its name (`sw.po`, `pt-BR.po`, and `sw (1).po` as a browser renames a second download).
 */
export function codeOfLanguageFile(fileName: string, text: string): string | null {
	const header = canonicalCode(/^Language: ([A-Za-z_-]+)$/m.exec(parsePo(text).header)?.[1] ?? '')
	return header ?? canonicalCode(fileName.replace(/\.po$/i, '').replace(/\s*\(\d+\)$/, ''))
}

/**
 * One way to write a code, so `PT.po`, `pt_br.po` and `pt-BR.po` are the same language: the language in
 * lower case, a two-letter region in upper case. Null when it is not a code, and for English, which is
 * what the sentences are written in and is not replaced by a file.
 */
export function canonicalCode(raw: string): string | null {
	const [language, region, ...rest] = raw.replace(/_/g, '-').split('-')
	if (rest.length || !language || !/^[A-Za-z]{2,3}$/.test(language)) return null
	if (region !== undefined && !/^[A-Za-z0-9]{2,8}$/.test(region)) return null
	const base = language.toLowerCase()
	if (base === 'en' && region === undefined) return null
	if (region === undefined) return base
	return `${base}-${region.length === 2 ? region.toUpperCase() : region}`
}

/** The most a language file may be: a whole language is some 170 KB. */
export const LANGUAGE_FILE_MAX_BYTES = 1_000_000

/** What came of a chosen file; the screen says it in the person's language. */
export type LanguageFileResult =
	| { ok: true; name: string; credit: LanguageCredit }
	| { ok: false; problem: 'big' | 'code' | 'words' | 'read' | 'save' }
