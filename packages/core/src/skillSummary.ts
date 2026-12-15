import { type SkillFile, type SkillStep, listOf } from './skills.js'

/** One plain line for a step: what it does for the person, and what it does with what they give it. */
export function stepLine(step: SkillStep): string {
	const f = step.fields
	switch (step.kind) {
		case 'say':
			return `Tells you: ${f.say}`
		case 'ask':
			return `Asks: ${f.ask}`
		case 'pick':
			return `Asks you to choose${f.over ? ' for each item found' : ''}: ${f.ask} (${listOf(f.options).join(', ')})`
		case 'read':
			return `Takes a document or web address from you: ${f.ask}`
		case 'fetch':
			return `Opens a web address: ${f.ask}`
		case 'find':
			return `Has the model list from your text: ${f.what}`
		case 'rows':
			return `Takes items one at a time (${listOf(f.columns).join(', ')})`
		case 'compute':
			return `Adds up in the app, not by the model: ${f.use}`
		case 'write':
			return `Has the model write: ${f.instructions}`
		case 'check':
			return `Checks in the app, not by the model: ${f.use}`
		case 'keep':
			return `Gives you a file called ${f.file}${f.next ? ` and offers: ${f.next}` : ''}`
		case 'remind':
			return `Reminds you about what you entered earlier (${f.from})`
	}
}

export type SkillSummary = {
	steps: string[]
	/** What it reads from earlier work, and what it leaves for later. */
	reads: string[]
	leaves: string
	/** What a person should know before they let it in: where their words go, what it can reach. */
	cautions: string[]
}

/**
 * A skill described for someone who has not read its file, before they take it in or run it. Never
 * softer than the file: a skill that has the model read their text, open an address or use a tool says so.
 */
export function summarizeSkill(skill: SkillFile): SkillSummary {
	const kinds = new Set(skill.steps.map((step) => step.kind))
	const cautions: string[] = []
	if (skill.tools !== 'none') {
		cautions.push(
			skill.tools === 'all'
				? 'It may use every tool and connector you have set up.'
				: `It may use these tools and connectors: ${skill.tools.join(', ')}.`,
		)
	}
	if (kinds.has('fetch')) cautions.push('It opens web addresses.')
	if (kinds.has('find') || kinds.has('write')) {
		cautions.push(
			'It sends what you give it to the model you chose, as your AI-use policy allows. Nothing leaves this computer otherwise.',
		)
	}
	if (skill.reads.length) {
		cautions.push(`It reads your notes: ${skill.reads.join(', ')}.`)
	}
	if (skill.leaves)
		cautions.push(`It can keep its result as a note called ${skill.leaves}, only if you say so.`)
	if (!skill.steps.length) {
		cautions.push(
			'It has no steps: it is instructions for the assistant, which follows them as it sees fit.',
		)
	}
	return {
		steps: skill.steps.map(stepLine),
		reads: skill.reads,
		leaves: skill.leaves,
		cautions,
	}
}
