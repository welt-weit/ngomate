import type { Run } from './skillRun.js'
import type { SkillFile } from './skills.js'

/** A skill started and not finished: what was asked and answered, and where it stopped. Plain JSON. */
export type SavedRun = {
	id: string
	/** The skill's name, as in its folder. */
	skill: string
	title: string
	startedAt: string
	updatedAt: string
	run: Run
}

/** A saved run's id: the skill and the moment it began, so each start is its own run. */
export const runIdOf = (skill: SkillFile, now: Date): string =>
	`${skill.id}-${now
		.toISOString()
		.replace(/[^0-9]/g, '')
		.slice(0, 17)}`

export const serializeSavedRun = (saved: SavedRun): string => JSON.stringify(saved)

/**
 * A saved run read back for the skill it belongs to, or null when it cannot continue: damaged, from a skill
 * that is no longer here, already finished, or stopped at a step the skill no longer has. What no step of
 * the skill produces is dropped, so an edited skill never meets answers it did not ask for.
 */
export function parseSavedRun(text: string, skills: SkillFile[]): SavedRun | null {
	let found: unknown
	try {
		found = JSON.parse(text)
	} catch {
		return null
	}
	const saved = found as Partial<SavedRun> | null
	if (!saved || typeof saved !== 'object' || typeof saved.id !== 'string') return null
	// The id names a file: only letters, digits and hyphens, so a damaged or crafted run cannot name another path.
	if (!/^[a-z0-9-]+$/.test(saved.id)) return null
	const skill = skills.find((each) => each.id === saved.skill)
	const run = saved.run
	if (!skill || !run || typeof run.at !== 'number' || !run.data || typeof run.data !== 'object') {
		return null
	}
	if (!Number.isInteger(run.at) || run.at < 0 || run.at >= skill.steps.length) return null
	const ids = new Set(skill.steps.map((step) => step.id))
	const data = Object.fromEntries(Object.entries(run.data).filter(([id]) => ids.has(id)))
	return {
		id: saved.id,
		skill: skill.id,
		title: typeof saved.title === 'string' ? saved.title : skill.title,
		startedAt: String(saved.startedAt ?? ''),
		updatedAt: String(saved.updatedAt ?? ''),
		run: { skill: skill.id, at: run.at, data },
	}
}
