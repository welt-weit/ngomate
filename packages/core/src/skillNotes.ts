import { type MemoryStore, PROFILE_NOTE, memoryNoteName } from './memory.js'
import type { SkillFile } from './skills.js'

/** The name a skill's `reads` and `leaves` give a note, as the note is called in memory. */
export const noteNameOf = (ref: string): string =>
	ref.trim() === 'team-profile' ? PROFILE_NOTE : memoryNoteName(ref)

export type SkillNote = { ref: string; name: string; text: string }

/**
 * The notes a skill says it reads, as they stand now. One that is not there is left out, never an error: a
 * skill must work for a team that has told us nothing yet.
 */
export async function readSkillNotes(memory: MemoryStore, skill: SkillFile): Promise<SkillNote[]> {
	const notes = await Promise.all(
		skill.reads.map(async (ref) => {
			const name = noteNameOf(ref)
			const text = name ? await memory.read(name).catch(() => null) : null
			return text?.trim() ? [{ ref, name, text }] : []
		}),
	)
	return notes.flat()
}

/**
 * Keeps what a skill made as the note it says it leaves, for later skills and for the assistant, which
 * reads every note. Returns the note's name, or null for a skill that leaves nothing. It replaces the
 * skill's own earlier note, and never touches another's.
 */
export async function keepSkillNote(
	memory: MemoryStore,
	skill: SkillFile,
	text: string,
): Promise<string | null> {
	const name = noteNameOf(skill.leaves)
	if (!name || name === PROFILE_NOTE) return null
	await memory.write(name, text)
	return name
}
