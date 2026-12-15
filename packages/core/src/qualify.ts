/**
 * "Do we qualify?" The model reads a funder's call and lists its conditions, each with the sentence of the
 * call it comes from. Code then checks that the sentence is really there, so a condition cannot be
 * invented, and counts the answers. Nothing here says a team is eligible: only what is checked and what
 * is not.
 */

export type Answer = 'yes' | 'no' | 'unknown'

export type Condition = {
	/** The condition in plain words. */
	text: string
	/** The words of the call it comes from, copied. */
	quote: string
	/** What the team said about it. */
	answer: Answer
}

/**
 * `found`: the quote is in the call. `missing`: it is not, so the condition may be invented. `short`: too
 * short to prove anything.
 */
export type QuoteStatus = 'found' | 'missing' | 'short'

export type CheckedCondition = Condition & { status: QuoteStatus }

/** Shortest quote that shows a condition is in the call: a word or two is in every call. */
export const MIN_QUOTE_CHARS = 15

/** Quotes, dashes, spaces and case do not make two sentences different. */
function plain(text: string): string {
	return text
		.normalize('NFKC')
		.replace(/[­​]/g, '')
		.replace(/[‘’‚‛′`´]/g, "'")
		.replace(/[“”„‟″]/g, '"')
		.replace(/[‐‑‒–—―−]/g, '-')
		.replace(/\s+/g, ' ')
		.trim()
		.toLowerCase()
}

export function checkQuote(quote: string, call: string): QuoteStatus {
	const wanted = plain(quote).replace(/^[.…\s]+|[.…\s]+$/g, '')
	if (wanted.length < MIN_QUOTE_CHARS) return 'short'
	return plain(call).includes(wanted) ? 'found' : 'missing'
}

export function checkConditions(conditions: Condition[], call: string): CheckedCondition[] {
	return conditions.map((condition) => ({
		...condition,
		status: checkQuote(condition.quote, call),
	}))
}

/**
 * `blocked`: a condition whose quote is in the call is answered no. `unclear`: nothing blocks, but an
 * answer is not known, or a quote could not be found. `possible`: every condition is answered yes and
 * every quote is in the call. Even then it only says the answers fit what the call says.
 */
export type Outcome = 'blocked' | 'unclear' | 'possible'

export type Summary = {
	outcome: Outcome
	yes: number
	no: number
	unknown: number
	/** Conditions whose quote is not in the call: shown to the person, never counted as met. */
	unchecked: number
}

export function summarize(conditions: CheckedCondition[]): Summary {
	const checked = conditions.filter((condition) => condition.status === 'found')
	const yes = checked.filter((condition) => condition.answer === 'yes').length
	const no = checked.filter((condition) => condition.answer === 'no').length
	const unknown = checked.filter((condition) => condition.answer === 'unknown').length
	const unchecked = conditions.length - checked.length
	const outcome: Outcome =
		no > 0
			? 'blocked'
			: conditions.length > 0 && unknown === 0 && unchecked === 0
				? 'possible'
				: 'unclear'
	return { outcome, yes, no, unknown, unchecked }
}
