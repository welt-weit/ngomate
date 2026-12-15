import {
	type Budget,
	type Run,
	type SkillFile,
	type Verdicts,
	formatCents,
	rowLines,
} from '@ngomate/core'

const ANSWERS = { yes: 'yes', no: 'no', unknown: 'not known' } as const

/** What a skill's result says in words, for the card and the file. The outcome never says "you qualify". */
export function outcomeWords(outcome: Verdicts['summary']['outcome']): string {
	switch (outcome) {
		case 'blocked':
			return 'At least one condition of the call rules you out, going by what you told me.'
		case 'possible':
			return 'Nothing in the call rules you out, going by what you told me. Read the call yourself before you apply.'
		default:
			return 'Not clear yet: some conditions are not known, or I could not find their words in the call.'
	}
}

const money = (cents: number, locale: string, currency: string) =>
	`${formatCents(cents, locale)} ${currency}`.trim()

/** The budget as a Markdown table, with the rows that could not be read named. */
export function budgetTable(budget: Budget, currency: string, locale: string): string {
	const lines = budget.lines.map(
		(line) =>
			`| ${line.item} | ${line.quantity} | ${money(line.unitCents, locale, currency)} | ${money(line.totalCents, locale, currency)} |`,
	)
	const left = budget.problems.map(
		(problem) =>
			`- Row ${problem.row}: the ${problem.what} could not be read, so it is not in the total.`,
	)
	return [
		'| Item | Quantity | Unit cost | Total |',
		'| --- | --- | --- | --- |',
		...lines,
		`| **Total** | | | **${money(budget.totalCents, locale, currency)}** |`,
		...(left.length ? ['', ...left] : []),
	].join('\n')
}

export function verdictList(verdicts: Verdicts, withOutcome = true): string {
	return [
		...(withOutcome ? [outcomeWords(verdicts.summary.outcome), ''] : []),
		...verdicts.conditions.flatMap((condition) => [
			`- ${condition.text}: **${ANSWERS[condition.answer]}**`,
			condition.status === 'found'
				? `  From the call: "${condition.quote}"`
				: '  I could not find these words in the call, so this is not counted.',
		]),
	].join('\n')
}

/** The whole run as a file to keep or send: what was asked and answered, then what the checks found. */
export function resultText(skill: SkillFile, run: Run, locale: string, today: string): string {
	const currency = String(run.data.currency ?? '').trim()
	const parts = skill.steps.flatMap((step) => {
		const value = run.data[step.id]
		if (value === undefined) return []
		if (step.kind === 'ask') return [`## ${step.fields.ask}\n${String(value)}`]
		if (step.kind === 'write') return [`## ${step.fields.ask ?? step.id}\n\n${String(value)}`]
		if (
			step.kind === 'rows' &&
			!skill.steps.some(
				(each) => each.fields.use === 'budget_totals' && each.fields.from === step.id,
			)
		) {
			const lines = rowLines(step, value as Record<string, string>[])
			return lines.length
				? [`## ${step.fields.ask}\n\n${lines.map((line) => `- ${line}`).join('\n')}`]
				: []
		}
		if (step.fields.use === 'budget_totals') {
			return [`## Budget\n\n${budgetTable(value as Budget, currency, locale)}`]
		}
		if (step.fields.use === 'qualify_summary') {
			return [`## Do we qualify?\n\n${verdictList(value as Verdicts)}`]
		}
		return []
	})
	return `${[`# ${skill.title}`, `_Made on ${today}_`, ...parts].join('\n\n')}\n`
}
