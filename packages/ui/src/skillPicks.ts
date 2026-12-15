import type { SkillFile } from '@ngomate/core'
import { type About, QUESTIONS } from './about.js'

/** How many skills stand on the home screen before "More". */
export const HOME_SKILLS = 3

export type Picked = {
	skill: SkillFile
	/** Which of their answers it was chosen for, as the question's heading, or null when nothing was. */
	because: string | null
}

/**
 * Which skills to put in front of a person, from what they told us about their work. A skill says which
 * answers make it worth offering (`when`) and which words in them make it more so (`words`). Plain counting,
 * no model: it can be read, argued with and changed in the file. Nobody told us anything yet: every skill
 * keeps the order it was shipped in.
 */
export function chooseSkills(skills: SkillFile[], about: About | null): Picked[] {
	const scored = skills.map((skill, order) => {
		let score = 0
		let because: string | null = null
		for (const id of skill.when) {
			const answer = about?.answers[id]?.toLowerCase().trim()
			if (!answer) continue
			const hits = skill.words.filter((word) => answer.includes(word.toLowerCase())).length
			score += 1 + 2 * hits
			because ??= QUESTIONS.find((question) => question.id === id)?.heading ?? null
		}
		return { skill, because: score ? because : null, score, order }
	})
	return scored
		.sort((a, b) => b.score - a.score || a.order - b.order)
		.map(({ skill, because }) => ({ skill, because }))
}
