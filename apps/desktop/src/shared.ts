import { parseSkillFile, parseTaskFile } from '@ngomate/core'
import logoDark from './assets/mark-dark.svg'
import logoLight from './assets/mark-light.svg'

const taskFiles = import.meta.glob<string>('./tasks/*.md', {
	query: '?raw',
	import: 'default',
	eager: true,
})

const skillFiles = import.meta.glob<string>('./skills/*/SKILL.md', {
	query: '?raw',
	import: 'default',
	eager: true,
})

/** The guided skills the app ships with, each a folder with a SKILL.md. */
export const skills = Object.values(skillFiles).map(parseSkillFile)

/** The ready-made tasks the app ships with. */
export const tasks = Object.values(taskFiles).map(parseTaskFile)

export const logo = { light: logoLight, dark: logoDark }
