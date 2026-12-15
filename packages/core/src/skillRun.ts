import { type Budget, type BudgetRow, budgetTotals } from './budget.js'
import {
	type Answer,
	type CheckedCondition,
	type Condition,
	type Summary,
	checkConditions,
	summarize,
} from './qualify.js'
import { type SkillFile, type SkillStep, listOf } from './skills.js'

/**
 * Where a person is in a skill, and what they have given so far. Plain data, so a half-done skill can be
 * kept and picked up again. The functions below only move it: the screen, the model and the files are the
 * host's, and the sums and checks are the app's own code.
 */
export type Run = {
	skill: string
	/** The step being asked, as its place in the skill. Past the last step: done. */
	at: number
	/** What each step produced, by its id. */
	data: Record<string, unknown>
}

export type Verdicts = { conditions: CheckedCondition[]; summary: Summary }
export type LimitCheck = {
	count: number
	limit: number
	unit: 'words' | 'characters'
	over: boolean
}

const AUTOMATIC = new Set(['compute', 'check'])

function words(text: string): number {
	return text.trim() ? text.trim().split(/\s+/).length : 0
}

/** What a sum or a check needs from earlier steps, found by the names its step gives. */
function computeStep(step: SkillStep, data: Record<string, unknown>): unknown {
	const input = data[step.fields.from as string]
	switch (step.fields.use) {
		case 'budget_totals':
			return budgetTotals(Array.isArray(input) ? (input as BudgetRow[]) : []) satisfies Budget
		case 'qualify_summary': {
			const found = data[step.fields.conditions as string]
			const conditions = (Array.isArray(found) ? found : []).map((each) => ({
				text: String(each?.text ?? ''),
				quote: String(each?.quote ?? ''),
			}))
			const given = Array.isArray(input) ? input : []
			// Any answer that is not one of the three counts as not known, never as a yes.
			const answers = given.map(
				(each): Answer => (each === 'yes' || each === 'no' ? each : 'unknown'),
			)
			const call = String(data[step.fields.against as string] ?? '')
			const checked = checkConditions(
				conditions.map((condition, index) => ({
					...condition,
					answer: answers[index] ?? 'unknown',
				})) satisfies Condition[],
				call,
			)
			return { conditions: checked, summary: summarize(checked) } satisfies Verdicts
		}
		case 'within_limit': {
			const text = String(input ?? '')
			// A step with no limit set only counts: nothing is over.
			return (
				limitOf(step, text) ??
				({ count: words(text), limit: 0, unit: 'words', over: false } satisfies LimitCheck)
			)
		}
		default:
			throw new Error(`The app has no sum or check called ${step.fields.use}`)
	}
}

/** Runs the sums and checks that come next, which ask the person nothing. */
function settle(skill: SkillFile, run: Run): Run {
	let { at } = run
	const data = { ...run.data }
	for (let step = skill.steps[at]; step; step = skill.steps[at]) {
		if (AUTOMATIC.has(step.kind)) data[step.id] = computeStep(step, data)
		// A step that goes through items has nothing to ask when the earlier step found none.
		else if (step.fields.over && itemsOf(step, { ...run, at, data })?.length === 0)
			data[step.id] = []
		else break
		at += 1
	}
	return { ...run, at, data }
}

export function startRun(skill: SkillFile): Run {
	return settle(skill, { skill: skill.id, at: 0, data: {} })
}

export function currentStep(skill: SkillFile, run: Run): SkillStep | null {
	return skill.steps[run.at] ?? null
}

/** How many a step asks about, when it goes through the items an earlier step found. */
export function itemsOf(step: SkillStep, run: Run): unknown[] | null {
	const over = step.fields.over
	if (!over) return null
	const found = run.data[over]
	return Array.isArray(found) ? found : []
}

/** Which item a step is asking about now, counting from 0, when it goes through items. */
export function itemAt(step: SkillStep, run: Run): number {
	const given = run.data[step.id]
	return Array.isArray(given) ? given.length : 0
}

/**
 * The person's answer to the current step, or the result of a step the host did (a document read, facts
 * found). A step that goes through items takes one answer per item and moves on after the last.
 */
export function submit(skill: SkillFile, run: Run, value: unknown): Run {
	const step = currentStep(skill, run)
	if (!step) return run
	const items = itemsOf(step, run)
	if (items) {
		const given = [...((run.data[step.id] as unknown[] | undefined) ?? []), value]
		const data = { ...run.data, [step.id]: given }
		return given.length < items.length
			? { ...run, data }
			: settle(skill, { ...run, at: run.at + 1, data })
	}
	return settle(skill, { ...run, at: run.at + 1, data: { ...run.data, [step.id]: value } })
}

/** One step back to where the person was last asked something, forgetting what came after. */
export function back(skill: SkillFile, run: Run): Run {
	const step = currentStep(skill, run)
	// Inside a list of items, one item back.
	if (step && Array.isArray(run.data[step.id]) && (run.data[step.id] as unknown[]).length > 0) {
		return {
			...run,
			data: { ...run.data, [step.id]: (run.data[step.id] as unknown[]).slice(0, -1) },
		}
	}
	let at = run.at - 1
	while (at > 0 && AUTOMATIC.has(skill.steps[at]?.kind ?? '')) at -= 1
	const kept = new Set(skill.steps.slice(0, Math.max(at, 0)).map((each) => each.id))
	return {
		...run,
		at: Math.max(at, 0),
		data: Object.fromEntries(Object.entries(run.data).filter(([id]) => kept.has(id))),
	}
}

export const isDone = (skill: SkillFile, run: Run) => run.at >= skill.steps.length

/** What a pick offers, in the order the file gives. */
export const optionsOf = (step: SkillStep) => listOf(step.fields.options)
export const columnsOf = (step: SkillStep) => listOf(step.fields.columns)

/** The name a column goes by in a row: "unit cost" is `unitCost`, so a budget's rows keep their old names. */
export function columnKey(column: string): string {
	const [first = '', ...rest] = column
		.trim()
		.split(/[^\p{L}\p{N}]+/u)
		.filter(Boolean)
	return (
		first.toLowerCase() +
		rest.map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join('')
	)
}

/** A step's rows as lines, "activity: dig · who: Ana". Empty cells are left out. */
export function rowLines(step: SkillStep, rows: Record<string, string>[]): string[] {
	const columns = listOf(step.fields.columns)
	return rows.map((row) =>
		columns
			.flatMap((column) => {
				const value = (row[columnKey(column)] ?? '').trim()
				return value ? [`${column}: ${value}`] : []
			})
			.join(' · '),
	)
}

/**
 * What a write step has to go on: each step it names, as the question and what the person said, in the
 * order the skill asks. Steps with nothing yet are left out, so the model is never handed an empty answer.
 */
export function gatheredFor(skill: SkillFile, run: Run, step: SkillStep): string {
	const wanted = listOf(step.fields.from)
	return skill.steps
		.filter((each) => wanted.includes(each.id))
		.flatMap((each) => {
			const value = run.data[each.id]
			if (value === undefined || value === null || value === '') return []
			const title = each.fields.ask ?? each.id
			if (each.kind === 'rows') {
				const lines = rowLines(each, value as Record<string, string>[])
				return lines.length ? [`${title}\n${lines.map((line) => `- ${line}`).join('\n')}`] : []
			}
			return [`${title}\n${String(value).trim()}`]
		})
		.join('\n\n')
}

/** How long a text is against a step's limit ("120 words"), or null when the step sets none. */
export function limitOf(step: SkillStep, text: string): LimitCheck | null {
	const [amount, unit] = (step.fields.limit ?? '').split(/\s+/)
	const limit = Number(amount)
	if (!limit) return null
	const kind = unit?.startsWith('char') ? 'characters' : 'words'
	const count = kind === 'words' ? words(text) : text.length
	return { count, limit, unit: kind, over: count > limit }
}
