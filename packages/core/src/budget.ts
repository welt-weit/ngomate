/**
 * The sums of a small budget, done in code. A model adds badly and never says so, so it never adds:
 * it is only asked for the lines, and everything below is arithmetic on whole cents.
 */

/** "1.200,50", "1,200.50", "1 200", "40 USD" and "€ 12,5" as cents, or null when it is no amount. */
export function parseCents(text: string): number | null {
	// A credit or a discount is not a cost to add: refuse it, so the person sees the row and corrects it.
	if (/^\s*[-\u2212(]/.test(text)) return null
	// The currency can be a sign or a code, in front or behind.
	const digits = text.replace(/[\s  ']/g, '').replace(/^[^\d.,]+|[^\d.,]+$/g, '')
	if (!digits || !/^\d[\d.,]*$/.test(digits)) return null
	const lastPoint = digits.lastIndexOf('.')
	const lastComma = digits.lastIndexOf(',')
	const last = Math.max(lastPoint, lastComma)
	let whole = digits
	let fraction = ''
	if (last >= 0) {
		const separator = digits[last] as string
		const after = digits.slice(last + 1)
		const times = digits.split(separator).length - 1
		// Both kinds present: the last is the decimal one. One kind: a single separator with one or two
		// digits after it is a decimal; groups of three digits, or a repeated one, are thousands.
		const decimal = lastPoint >= 0 && lastComma >= 0 ? true : times === 1 && after.length <= 2
		if (decimal) {
			whole = digits.slice(0, last)
			fraction = after
		}
	}
	whole = whole.replace(/[.,]/g, '')
	if (!/^\d+$/.test(whole) || (fraction && !/^\d{1,2}$/.test(fraction))) return null
	const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0') || 0)
	return Number.isSafeInteger(cents) ? cents : null
}

/** A count of things: "3", "2.5", "2,5". Zero and negatives are not a quantity. */
export function parseQuantity(text: string): number | null {
	const clean = text.replace(/[\s ]/g, '').replace(',', '.')
	if (!/^\d+(\.\d{1,3})?$/.test(clean)) return null
	// "1,000" could be one thousand or one: three digits after a lone separator is not guessed at.
	if (/\.\d{3}$/.test(clean)) return null
	const value = Number(clean)
	return value > 0 ? value : null
}

export type BudgetRow = { item: string; quantity: string; unitCost: string }

export type BudgetProblem = {
	/** The row, counting from 1, as the person would count. */
	row: number
	what: 'item' | 'quantity' | 'cost'
}

export type BudgetLine = {
	item: string
	quantity: number
	unitCents: number
	totalCents: number
}

export type Budget = {
	lines: BudgetLine[]
	totalCents: number
	/** Rows left out of the total, each with what was wrong, so none disappears quietly. */
	problems: BudgetProblem[]
}

export function budgetTotals(rows: BudgetRow[]): Budget {
	const lines: BudgetLine[] = []
	const problems: BudgetProblem[] = []
	rows.forEach((row, index) => {
		const number = index + 1
		// Rows from a saved run or an edited skill may not be shaped as asked: a missing part is a problem row.
		const item = typeof row?.item === 'string' ? row.item.trim() : ''
		const quantity = parseQuantity(String(row?.quantity ?? ''))
		const unitCents = parseCents(String(row?.unitCost ?? ''))
		const before = problems.length
		if (!item) problems.push({ row: number, what: 'item' })
		if (quantity === null) problems.push({ row: number, what: 'quantity' })
		if (unitCents === null) problems.push({ row: number, what: 'cost' })
		if (problems.length > before || quantity === null || unitCents === null) return
		lines.push({ item, quantity, unitCents, totalCents: Math.round(quantity * unitCents) })
	})
	const totalCents = lines.reduce((sum, line) => sum + line.totalCents, 0)
	return { lines, totalCents, problems }
}

/** Cents as the person writes money, in their own number format. */
export function formatCents(cents: number, locale?: string): string {
	return new Intl.NumberFormat(locale, {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	}).format(cents / 100)
}
