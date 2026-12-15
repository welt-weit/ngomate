import type { SkillFile } from '@ngomate/core'
import type { Translate } from './words/index.js'

/** What a person reads of a step: its words, never the names the engine reads (options, columns, ids). */
const SPOKEN = ['ask', 'why', 'say', 'file', 'next']

/**
 * The skill with what a person reads in their language, where the app has the words: the title, what it
 * does, and each step's question, reason, file name and next step. A sentence without words stays as
 * written, so a skill someone made or took in shows as it is. The steps and what they name are kept, so
 * a run goes on as it was.
 */
export function localizeSkill(skill: SkillFile, t: Translate): SkillFile {
	return {
		...skill,
		title: t(skill.title),
		description: t(skill.description),
		steps: skill.steps.map((step) => ({
			...step,
			fields: Object.fromEntries(
				Object.entries(step.fields).map(([key, value]) => [
					key,
					SPOKEN.includes(key) ? t(value) : value,
				]),
			),
		})),
	}
}
