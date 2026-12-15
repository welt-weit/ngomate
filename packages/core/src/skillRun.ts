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
			return budgetTotals(input as BudgetRow[]) satisfies Budget
		case 'qualify_summary': {
			const conditions = (data[step.fields.conditions as string] ?? []) as {
				text: string
				quote: string
			}[]
			const answers = (input ?? []) as Answer[]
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
			const [amount, unit] = (step.fields.limit ?? '').split(/\s+/)
			const limit = Number(amount)
			const kind = unit?.startsWith('char') ? 'characters' : 'words'
			const text = String(input ?? '')
			const count = kind === 'words' ? words(text) : text.length
			return { count, limit, unit: kind, over: count > limit } satisfies LimitCheck
		}
		default:
			throw new Error(`The app has no sum or check called ${step.fields.use}`)
	}
}

/** Runs the sums and checks that come next, which ask the person nothing. */
function settle(skill: SkillFile, run: Run): Run {
	let { at } = run
	const data = { ...run.data }
	for (let step = skill.steps[at]; step && AUTOMATIC.has(step.kind); step = skill.steps[at]) {
		data[step.id] = computeStep(step, data)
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
