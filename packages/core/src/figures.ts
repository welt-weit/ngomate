import { withoutDates, withoutDaysOf } from './dates.js'

/**
 * Small models copy figures from a person's material and attach them to the wrong thing: 14 schools
 * where the notes say 9, 24 tanks where they say 20. This finds each figure in an answer, with the word
 * it counts, and compares it with the material, so the person is shown where to look.
 */

export type FigureProblem = {
	/** The figure as the answer writes it, such as "14 schools". */
	figure: string
	/** `different`: the material has this thing with other numbers. `missing`: the number is nowhere in it. */
	problem: 'different' | 'missing'
	/** What the material says about the same thing, for `different`. */
	material?: string[]
}

/** `units`: up to two words that may name what is counted, as in "20 rainwater tanks". */
type Figure = {
	value: string
	written: string
	units: string[]
	/** The numbers it may be instead of one: "5 200" after "grade", or "3,4" in a list. */
	parts?: string[]
}

// A number with a percent sign or a currency in front, its thousands grouped by a comma, point,
// space or apostrophe as different languages do. Not part of a date, a time, a version or an id.
// The character before is matched, not looked behind at, which older Macs cannot do.
const BEFORE = String.raw`(^|[^\w.,/:-])([$€£]\s?)?`
const AFTER = String.raw`(?:[.,](\d+))?(\s?%)?(?![\w/-]|[.,:]\d)`
const SPACES = '   '
// Never stopping short of a group: in "1 500-2 000" neither "1" nor "2" is a figure of its own.
const NUMBER = new RegExp(
	`${BEFORE}([1-9]\\d{0,2}([.,'’${SPACES}])\\d{3}(?:\\4\\d{3})*|\\d+(?![${SPACES}]\\d{3}(?!\\d)))${AFTER}`,
	'g',
)
// "41 of 62 schools" counts schools, as does "41 schools".
const OF = /^\s+(?:(?:out\s+)?of|von|sur|de)\s+[$€£]?\d[\d,.]*\s+(\p{L}[\p{L}-]*)/iu
const WORDS = /^\s+(\p{L}[\p{L}-]*)(?:\s+(\p{L}[\p{L}-]*))?/u
// Words after a number that say nothing about what is counted.
const NOT_A_UNIT = new Set(
	[
		'a an and are as at be but by for from had has have in into is it its of on or per than that the then these this those to was were will with',
		'der die das den dem ein eine und oder auf für von mit bei zu im am pro je ist sind war waren wurde wurden',
		'et ou le la les un une de des du en à au aux pour par sur avec est sont',
		'y o el los las una del al para por con es son',
		'e os um uma do da dos das em no na com é são',
	]
		.join(' ')
		.split(' '),
)
const MAX_SHOWN = 3

/** Singular and lower case, so "Schools" and "school" match. */
function unitOf(word: string): string {
	const lower = word.toLowerCase()
	if (lower.endsWith('ies') && lower.length > 4) return `${lower.slice(0, -3)}y`
	if (lower.endsWith('ses') || lower.endsWith('xes')) return lower.slice(0, -2)
	if (lower.endsWith('s') && !lower.endsWith('ss') && lower.length > 3) return lower.slice(0, -1)
	return lower
}

// Words ending in "en" that are things counted, where other such words after a capital are verbs.
const EN_THINGS = new Set(['children', 'women', 'men', 'kitchen', 'garden', 'chicken'])

/** "Familien erhielten": after a German noun comes its verb, not more of what is counted. */
function isVerbAfterNoun(first: string, second: string): boolean {
	return /^\p{Lu}\p{Ll}/u.test(first) && /^\p{Ll}+en$/u.test(second) && !EN_THINGS.has(second)
}

/** Each figure in the text, with the words that may say what it counts. Years are left out. */
export function extractFigures(text: string): Figure[] {
	const figures: Figure[] = []
	const rest = withoutDates(text)
	for (const match of rest.matchAll(NUMBER)) {
		const [matched, before, currency, digits, group, decimals, percent] = match
		const whole = matched.slice((before as string).length)
		// 148.000, 148,000 and 148 000 are one number, and so are 1200.50 and 1200,5.
		const fraction = decimals?.replace(/0+$/, '')
		// "000" is what is left of a number, or part of an id.
		if (/^0\d/.test(digits as string)) continue
		const value = `${(digits as string).replace(/\D/g, '')}${fraction ? `.${fraction}` : ''}`
		const spaced = (digits as string).split(/\s/)
		const list = !group && decimals?.length === 1 && whole.includes(',')
		const parts = spaced.length > 1 ? spaced : list ? [digits as string, decimals] : undefined
		const year =
			!group && !decimals && /^\d{4}$/.test(value) && Number(value) >= 1900 && Number(value) <= 2100
		if (year && !currency && !percent) continue
		if (percent) {
			figures.push({ value, written: whole.replace(/\s+/g, ''), units: ['%'] })
			continue
		}
		const end = (match.index ?? 0) + matched.length
		const after = rest.slice(end, end + 60)
		const of = OF.exec(after)
		const words = of ? null : WORDS.exec(after)
		// A second word only after one that is not already a plural thing: "20 rainwater tanks" and
		// "2 million people" read on, "62 schools got" stops at schools.
		const first = of?.[1] ?? words?.[1]
		const units: string[] = []
		let written = whole
		if (first && !NOT_A_UNIT.has(first.toLowerCase())) {
			units.push(unitOf(first))
			written += of ? of[0] : ` ${first}`
			const second = words?.[2]
			if (
				second &&
				!/s$/i.test(first) &&
				!NOT_A_UNIT.has(second.toLowerCase()) &&
				!isVerbAfterNoun(first, second)
			) {
				units.push(unitOf(second))
				written += ` ${second}`
			}
		}
		figures.push({ value, written: written.replace(/\s+/g, ' ').trim(), units, parts })
	}
	return figures
}

/**
 * Figures in an answer that the material does not back. A figure is backed when the material has the
 * same number counting one of the same words. A single digit counting nothing is left alone, because
 * "step 2" or "question 3" would only add noise.
 */
export function checkFigures(answer: string, material: string[]): FigureProblem[] {
	const text = material.join('\n')
	const known = extractFigures(text)
	const values = new Set(known.map((figure) => figure.value))
	const pairs = new Set(
		known.flatMap((figure) => figure.units.map((unit) => `${figure.value} ${unit}`)),
	)
	const byUnit = new Map<string, string[]>()
	for (const figure of known) {
		for (const unit of figure.units) {
			const shown = byUnit.get(unit) ?? []
			if (!shown.includes(figure.written)) shown.push(figure.written)
			byUnit.set(unit, shown)
		}
	}
	const problems = new Map<string, FigureProblem>()
	for (const figure of extractFigures(withoutDaysOf(answer, text))) {
		if (!figure.units.length && figure.value.length < 2) continue
		if (problems.has(figure.written)) continue
		if (figure.units.some((unit) => pairs.has(`${figure.value} ${unit}`))) continue
		// Two numbers that the material also has side by side are not a third that was made up.
		if (figure.parts && new RegExp(`(?:^|\\D)${figure.parts.join('\\D{1,3}')}(?!\\d)`).test(text))
			continue
		const other = [...new Set(figure.units.flatMap((unit) => byUnit.get(unit) ?? []))]
		if (other.length) {
			const shown = other.slice(0, MAX_SHOWN)
			problems.set(figure.written, {
				figure: figure.written,
				problem: 'different',
				material: shown,
			})
		} else if (!values.has(figure.value)) {
			problems.set(figure.written, { figure: figure.written, problem: 'missing' })
		}
	}
	return [...problems.values()]
}
