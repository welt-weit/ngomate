import { type ModelClient, type SkillFile, parseSkillFile } from '@ngomate/core'

/**
 * What the model is told to write a skill file. The format is spelled out in full, because a small model
 * cannot be trusted to know it, and every file it writes is read by `parseSkillFile` and shown to the
 * person in full before it is theirs.
 */
export const MAKER_INSTRUCTIONS = `You write a "skill" for a small organisation: a short guided list of steps that an assistant walks a person through, one question at a time. The person describes what they want help with. Reply with the skill file and nothing else.

The file is Markdown. It starts with a header between two lines of three dashes:
---
name: lower-case-words-with-hyphens
description: "One sentence saying what the skill does, in plain words."
metadata:
  title: "A short title"
  tools: "none"
  reads: ""
  leaves: "a-short-note-name"
---
Then one paragraph saying how to follow the steps. Then the steps. Each step is a heading "## id" (lower case, one word or hyphens), and its first line is "kind:". Every step line is "field: text" on one line.

The kinds, and the fields each needs:
- say: say (words shown, nothing to answer)
- ask: ask (the question), why (one line on why it is asked)
- pick: ask, options (a few words separated by commas)
- rows: ask, columns (two to four words separated by commas, the first names the item), why. The person adds one row at a time.
- write: from (ids of earlier steps, separated by commas), ask (the title of the text), instructions (what to write, in plain words), limit (optional, such as "120 words"). The assistant writes a short text from what the person said, and the person can change it.
- keep: file (the name of the file the person saves), next (optional: one next thing to do)
Use only these kinds. Do not use any other field names. Never write code. A skill has three to eight steps and the last one is keep. Ask only what a person can answer without looking anything up. Write every question in the words of the person's own language, short and plain, and never ask for more than one thing at a time.

Example:
---
name: thank-a-donor
description: "Writes a short thank-you note to someone who gave to your work."
metadata:
  title: "Thank a donor"
  tools: "none"
  reads: ""
  leaves: "thank-you"
---

Work through the steps in order, in the language of the person you help. Never fill in what they did not say.

## who
kind: ask
ask: Who gave, and what did they give?
why: The note names them and what they gave.

## used
kind: ask
ask: What did it make possible?
why: People want to know what their gift did.

## note
kind: write
from: who, used
ask: Your thank-you note
instructions: A warm, short thank-you in the first person, naming the giver and what the gift made possible. Add nothing that was not said.
limit: 80 words

## file
kind: keep
file: Thank-you note
next: Write a first message to another supporter.`

const FENCE = /^```[a-z]*\n([\s\S]*?)\n```\s*$/i

/** The file out of a reply: without a code fence round it, and starting at its header. */
export function fileFromReply(reply: string): string {
	let text = reply.trim()
	const fenced = text.match(FENCE)
	if (fenced) text = (fenced[1] as string).trim()
	const start = text.indexOf('---')
	return `${(start > 0 ? text.slice(start) : text).trim()}\n`
}

/** Why a file cannot be offered, or null when it can. Beyond what reading it already checks. */
export function problemWith(skill: SkillFile, taken: string[]): string | null {
	if (skill.steps.length < 2) return 'It needs at least two steps.'
	if (skill.steps.at(-1)?.kind !== 'keep') return 'The last step has to be a keep step.'
	if (skill.steps.some((step) => step.kind === 'compute' || step.kind === 'check'))
		return 'Use only say, ask, pick, rows, write and keep.'
	if (
		skill.steps.some(
			(step) => step.kind === 'read' || step.kind === 'find' || step.kind === 'fetch',
		)
	)
		return 'Use only say, ask, pick, rows, write and keep.'
	// A skill the model drafted never asks for the connected tools: it only talks and keeps a note.
	if (skill.tools !== 'none') return 'It must not ask for tools: set tools to none.'
	if (taken.includes(skill.id)) return `The name ${skill.id} is taken: give it another name.`
	return null
}

/** A free name: the file's own when it is free, otherwise numbered. */
export function freeName(file: string, taken: string[]): string {
	const name = file.match(/^name:\s*(\S+)/m)?.[1]
	if (!name || !taken.includes(name)) return file
	let n = 2
	while (taken.includes(`${name}-${n}`)) n += 1
	return file.replace(/^name:\s*\S+/m, `name: ${name}-${n}`)
}

export type Drafted = { skill: SkillFile; text: string }

/**
 * Drafts a skill from what the person says they want, and reads it back. A file that does not read is
 * given back to the model once with what is wrong; a second failure is told to the person.
 */
export async function draftSkill(
	client: ModelClient,
	wish: string,
	taken: string[],
	signal?: AbortSignal,
): Promise<Drafted> {
	const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
		{ role: 'system', content: MAKER_INSTRUCTIONS },
		{ role: 'user', content: `What the person wants help with:\n"""\n${wish}\n"""` },
	]
	let failure = ''
	for (let attempt = 0; attempt < 2; attempt += 1) {
		const reply = await client.chat({ messages, tools: [], maxOutputTokens: 2_500, signal })
		const text = freeName(fileFromReply(reply.content ?? ''), taken)
		try {
			const skill = parseSkillFile(text)
			const why = problemWith(skill, taken)
			if (!why) return { skill, text }
			failure = why
		} catch (error) {
			failure = error instanceof Error ? error.message : String(error)
		}
		messages.push(
			{ role: 'assistant', content: reply.content ?? '' },
			{
				role: 'user',
				content: `That file cannot be used: ${failure} Write the whole file again, fixed.`,
			},
		)
	}
	throw new Error(`I could not make a skill that works from that. ${failure}`)
}
