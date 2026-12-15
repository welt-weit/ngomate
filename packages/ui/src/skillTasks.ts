import { type SkillFile, type TaskFile, parseSkillFile } from '@ngomate/core'
import { useEffect, useMemo, useState } from 'react'
import type { NgomateHost } from './host.js'

/**
 * A skill shows in the list of tasks a job can run as a task of this id. A job for a skill is a reminder:
 * a skill asks the person things, so nothing can run it while they are away.
 */
export const SKILL_TASK_PREFIX = 'skill:'
export const isSkillTask = (id: string) => id.startsWith(SKILL_TASK_PREFIX)
export const skillIdOf = (taskId: string) => taskId.slice(SKILL_TASK_PREFIX.length)

/** The skill as the task a job names. It only carries what the job form shows. */
export function skillAsTask(skill: SkillFile): TaskFile {
	return {
		id: `${SKILL_TASK_PREFIX}${skill.id}`,
		title: `Remind me: ${skill.title}`,
		description: `A reminder to do the skill "${skill.title}". When it is time it leaves a note that says so; nothing is done for you while you are away.`,
		ask: 'Why it is due, in a few words',
		tools: 'none',
		instructions: skill.description,
	}
}

/**
 * Every guided skill in hand: the ones that come with the app and the ones the person took in or made.
 * Read again when `again` changes, so a skill added in a chat is there when the list is opened.
 */
export function useSkillList(host: NgomateHost, again: unknown): SkillFile[] {
	const [own, setOwn] = useState<SkillFile[]>([])
	const shipped = host.skills
	// biome-ignore lint/correctness/useExhaustiveDependencies: `again` is when to read the folder again
	useEffect(() => {
		let current = true
		host.ownSkills
			?.list()
			.then((files) => {
				const found = files.flatMap((file) => {
					try {
						return [parseSkillFile(file.text)]
					} catch {
						return []
					}
				})
				if (current) setOwn(found)
			})
			.catch(() => {})
		return () => {
			current = false
		}
	}, [host, again])
	return useMemo(
		() => [
			...(shipped ?? []),
			...own.filter((skill) => !shipped?.some((each) => each.id === skill.id)),
		],
		[shipped, own],
	)
}
