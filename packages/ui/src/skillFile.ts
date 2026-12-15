import {
	type Budget,
	type Run,
	type SkillFile,
	type Verdicts,
	formatCents,
	rowLines,
} from '@ngomate/core'
import { type Translate, english } from './words/index.js'

const ANSWERS = { yes: 'yes', no: 'no', unknown: 'not known' } as const

/** What a skill's result says in words, for the card and the file. The outcome never says "you qualify". */
export function outcomeWords(
	outcome: Verdicts['summary']['outcome'],
	t: Translate = english,
): string {
	switch (outcome) {
		case 'blocked':
			return t('At least one condition of the call rules you out, going by what you told me.')
		case 'possible':
			return t(
				'Nothing in the call rules you out, going by what you told me. Read the call yourself before you apply.',
			)
		default:
			return t(
				'Not clear yet: some conditions are not known, or I could not find their words in the call.',
			)
	}
}

const money = (cents: number, locale: string, currency: string) =>
	`${formatCents(cents, locale)} ${currency}`.trim()

/** The budget as a Markdown table, with the rows that could not be read named. */
export function budgetTable(
	budget: Budget,
	currency: string,
	locale: string,
	t: Translate = english,
): string {
	const lines = budget.lines.map(
		(line) =>
			`| ${line.item} | ${line.quantity} | ${money(line.unitCents, locale, currency)} | ${money(line.totalCents, locale, currency)} |`,
	)
	const left = budget.problems.map((problem) =>
		t('Row {row}: the {what} could not be read, so it is not in the total.', {
			row: problem.row,
			what: t(problem.what),
		}),
	)
	return [
		`| ${t('Item')} | ${t('Quantity')} | ${t('Unit cost')} | ${t('Total')} |`,
		'| --- | --- | --- | --- |',
		...lines,
		`| **${t('Total')}** | | | **${money(budget.totalCents, locale, currency)}** |`,
		...(left.length ? ['', ...left] : []),
	].join('\n')
}

export function verdictList(
	verdicts: Verdicts,
	withOutcome = true,
	t: Translate = english,
): string {
	return [
		...(withOutcome ? [outcomeWords(verdicts.summary.outcome, t), ''] : []),
		...verdicts.conditions.flatMap((condition) => [
			`- ${condition.text}: **${t(ANSWERS[condition.answer])}**`,
			condition.status === 'found'
				? `  ${t('From the call: “{quote}”', { quote: condition.quote })}`
				: `  ${t('I could not find these words in the call, so this is not counted.')}`,
		]),
	].join('\n')
}

/** The whole run as a file to keep or send: what was asked and answered, then what the checks found. */
export function resultText(
	skill: SkillFile,
	run: Run,
	locale: string,
	today: string,
	t: Translate = english,
): string {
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
			return [`## ${t('Budget')}\n\n${budgetTable(value as Budget, currency, locale, t)}`]
		}
		if (step.fields.use === 'qualify_summary') {
			return [`## ${t('Do we qualify?')}\n\n${verdictList(value as Verdicts, true, t)}`]
		}
		return []
	})
	return `${[`# ${skill.title}`, `_${t('Made on {date}', { date: today })}_`, ...parts].join('\n\n')}\n`
}
