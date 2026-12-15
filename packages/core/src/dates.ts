/** Month names in English, German, French, Spanish and Portuguese, with common short forms. */
const MONTH_NAMES = [
	'january jan januar jänner janvier janv enero ene janeiro',
	'february feb februar février févr febrero fevereiro fev',
	'march mar märz mär mrz mars marzo março',
	'april apr avril avr abril abr',
	'may mai mayo maio',
	'june jun juni juin junio junho',
	'july jul juli juillet juil julio julho',
	'august aug août agosto ago',
	'september sep sept septembre septiembre setiembre setembro set',
	'october oct oktober okt octobre octubre outubro out',
	'november nov novembre noviembre novembro',
	'december dec dezember dez décembre déc diciembre dic dezembro',
].map((names) => names.split(' '))

const MONTH_NUMBER = new Map(
	MONTH_NAMES.flatMap((names, index) => names.map((name) => [name, index + 1] as const)),
)
/** Short forms that are ordinary words too: "set", "out", "ago". */
const ALSO_WORDS = new Set(['set', 'out', 'ago'])
// Where "15." means the 15th. Anywhere else a number with a point is the one before it in a list.
const GERMAN = new Set(
	'januar jänner februar märz april mai juni juli august september oktober november dezember jan feb mär mrz apr jun jul aug sep sept okt nov dez'.split(
		' ',
	),
)
// The longest first, so "mär" does not stop "märz" from being read.
const MONTH = `(${[...MONTH_NUMBER.keys()].sort((a, b) => b.length - a.length).join('|')})(?!\\p{L})\\.?`
/** Not inside a word or number. Matched rather than looked behind, which older WebKit cannot parse. */
const START = '(^|[^\\p{L}\\p{N}])'
/** "1st", "1er", "1ro", "1.º". A lone point is kept apart: see GERMAN. */
const ORDINAL = '(?:st|nd|rd|th|ero|er|ro|\\.º|\\.°|º|°)'

const ISO_DATE = /\b(\d{4})-(\d{2})-(\d{2})/g
// "15 March 2027", "15. März 2027", "15 de marzo del 2027", "1.-3. Mai 2027".
const DAY_MONTH_YEAR = new RegExp(
	`${START}(?:(\\d{1,2})\\.?[-–])?(\\d{1,2})(${ORDINAL}|\\.)?\\s+(?:(?:de|del|of)\\s+)?${MONTH},?\\s*(?:(?:de|del)\\s+)?(\\d{4})(?!\\d)`,
	'giu',
)
// "March 15th, 2027", "May 1-3, 2027".
const MONTH_DAY_YEAR = new RegExp(
	`${START}${MONTH}\\s+(\\d{1,2})${ORDINAL}?(?:[-–](\\d{1,2})${ORDINAL}?)?,?\\s+(\\d{4})(?!\\d)`,
	'giu',
)
// "15.03.2027", "15/03/2027", "15-03-2027".
const NUMBERS_ONLY = /(^|[^\d./-])(\d{1,2})([./-])(\d{1,2})\3(\d{4})(?![\d./-]*\d)/g
// "15.03.27", with two digits everywhere: "1.2.27" is a version.
const SHORT_YEAR = /(^|[^\d./-])(\d{2})\.(\d{2})\.(\d{2})(?![\d./-]*\d)/g

/** One date as written, with its readings: two when a day and month cannot be told apart. */
type Written = { start: number; end: number; readings: string[] }

function reading(year: string, month: number, day: number): string[] {
	if (month < 1 || month > 12 || day < 1) return []
	// The day has to exist in that month: "31 June" and "30 February" are not dates.
	const whole = year.length === 2 ? 2000 + Number(year) : Number(year)
	if (day > new Date(Date.UTC(whole, month, 0)).getUTCDate()) return []
	return [`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`]
}

function findDates(text: string): Written[] {
	const found: Written[] = []
	const add = (match: RegExpMatchArray, before: string, readings: string[]) => {
		if (!readings.length) return
		const start = (match.index ?? 0) + before.length
		found.push({ start, end: (match.index ?? 0) + match[0].length, readings })
	}
	const month = (name: string) => MONTH_NUMBER.get(name.toLowerCase()) ?? 0
	for (const match of text.matchAll(ISO_DATE)) {
		const [, year, number, day] = match
		add(match, '', reading(year as string, Number(number), Number(day)))
	}
	for (const match of text.matchAll(DAY_MONTH_YEAR)) {
		const [whole, before, from, day, ordinal, name, year] = match
		const word = (name as string).toLowerCase()
		if (ordinal === '.' && !GERMAN.has(word)) continue
		// "15 ago 2027" or "2 de set. de 2027", not "Phase 2 set 2027".
		const recent = Number(year) >= 2020 && Number(year) < 2050
		const marked = /\sde\s|set\.|out\.|ago\./i.test(whole)
		if (ALSO_WORDS.has(word) && !marked && !((day as string).length === 2 && recent)) continue
		// Not a range when it runs backwards: "2027-2 15 March" is something else.
		for (const each of from && Number(from) < Number(day) ? [from, day] : [day]) {
			add(match, before as string, reading(year as string, month(word), Number(each)))
		}
	}
	for (const match of text.matchAll(MONTH_DAY_YEAR)) {
		const [, before, name, day, to, year] = match
		// A day never stands after these: "we set 15 2000 litre tanks".
		if (ALSO_WORDS.has((name as string).toLowerCase())) continue
		for (const each of to && Number(day) < Number(to) ? [day, to] : [day]) {
			add(match, before as string, reading(year as string, month(name as string), Number(each)))
		}
	}
	for (const match of text.matchAll(NUMBERS_ONLY)) {
		const [, before, first, mark, second, year] = match
		// Day first, as in most of the world. A slash is also how the month comes first in the US.
		const readings = [
			...reading(year as string, Number(second), Number(first)),
			...(mark === '/' ? reading(year as string, Number(first), Number(second)) : []),
		]
		add(match, before as string, [...new Set(readings)])
	}
	for (const match of text.matchAll(SHORT_YEAR)) {
		const [, before, day, number, year] = match
		// Only this and the next decades: "clause 12.04.01" and "version 10.11.12" are not dates.
		if (Number(year) < 20 || Number(year) >= 50) continue
		add(match, before as string, reading(`20${year}`, Number(number), Number(day)))
	}
	return found
}

/** Every calendar date written in the text, as YYYY-MM-DD, read day first where it could be both. */
export function extractDates(text: string): Set<string> {
	return new Set(findDates(text).map((date) => date.readings[0] as string))
}

/** The dates in `text` that the sources give in no form. Any reading of either counts. */
export function findDatesNotIn(text: string, sources: string): string[] {
	const known = new Set(findDates(sources).flatMap((date) => date.readings))
	const unknown = findDates(text).filter((date) => !date.readings.some((day) => known.has(day)))
	return [...new Set(unknown.map((date) => date.readings[0] as string))]
}

/**
 * The text with each day blanked that it names without a year, as "12 June" or "June 12", when a date
 * in the sources has that day and month.
 */
export function withoutDaysOf(text: string, sources: string): string {
	let rest = text
	for (const date of new Set(findDates(sources).flatMap((written) => written.readings))) {
		const [, month, day] = date.split('-').map(Number) as [number, number, number]
		const names = (MONTH_NAMES[month - 1] as string[]).join('|')
		const number = `0?${day}(?:${ORDINAL}|\\.)?`
		rest = rest.replace(
			new RegExp(
				`${START}((?:${names})\\.?\\s+${number}|${number}\\s+(?:(?:de|of)\\s+)?(?:${names}))(?![\\p{L}\\p{N}])`,
				'giu',
			),
			(_, before: string, named: string) => before + ' '.repeat(named.length),
		)
	}
	return rest
}

/** The text with its dates blanked, so a day or a year is not also read as a figure. */
export function withoutDates(text: string): string {
	let rest = text
	for (const { start, end } of findDates(text)) {
		rest = rest.slice(0, start) + ' '.repeat(end - start) + rest.slice(end)
	}
	return rest
}

function collectStrings(value: unknown, strings: string[]): void {
	if (typeof value === 'string') strings.push(value)
	else if (Array.isArray(value)) for (const item of value) collectStrings(item, strings)
	else if (value && typeof value === 'object') {
		for (const item of Object.values(value)) collectStrings(item, strings)
	}
}

/** Dates in a write's arguments that appear in none of the sources. */
export function findUnsourcedDates(args: Record<string, unknown>, sources: string[]): string[] {
	const strings: string[] = []
	collectStrings(args, strings)
	return findDatesNotIn(strings.join('\n'), sources.join('\n'))
}
