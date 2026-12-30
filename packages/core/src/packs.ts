import { type SkillFile, parseSkillFile, readHeader } from './skills.js'

/**
 * A pack is a folder a person can read before they add it: `PACK.md` and the skills it brings, each in
 * `skills/<id>/SKILL.md`. It holds text only, never code. This first version takes skills and nothing
 * else, so what is added is exactly what is shown.
 */
export interface PackManifest {
	id: string
	title: string
	description: string
	author?: string
	version?: string
	/** A BCP 47 tag, such as `pt-BR`. */
	lang?: string
	license?: string
	/** What the maker says apart from the header: who it is for, how to use it. */
	notes: string
}

export interface PackSkill {
	skill: SkillFile
	/** The file as it was, which is what is shown and what is saved. */
	text: string
}

export interface Pack {
	manifest: PackManifest
	skills: PackSkill[]
}

export const PACK_LIMITS = { skills: 30, fileBytes: 100_000, totalBytes: 1_000_000, files: 500 }

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** Folders a later version may give a meaning to. Until then a pack that has one is refused, not half read. */
const LATER = ['sources', 'screens', 'connectors']

/**
 * A pack from the files of a folder, each with its path from the folder the person chose. The folder's own
 * name may come first (a browser gives `my-pack/PACK.md`). Throws a sentence a person can read.
 */
export function readPack(files: { path: string; text: string }[]): Pack {
	const paths = files.map((file) => file.path.replace(/\\/g, '/'))
	// The manifest nearest the top: a folder of examples inside a pack may carry a PACK.md of its own.
	const root = paths
		.filter((path) => /(^|\/)PACK\.md$/.test(path))
		.sort((a, b) => a.split('/').length - b.split('/').length)[0]
	if (root === undefined) throw new Error('There is no PACK.md in this folder.')
	const prefix = root.slice(0, root.length - 'PACK.md'.length)
	if (prefix.split('/').length > 2) throw new Error('PACK.md is nested too deep.')
	const inside = files
		.map((file, at) => ({ path: paths[at] as string, text: file.text }))
		.filter((file) => file.path.startsWith(prefix))
		.map((file) => ({ rest: file.path.slice(prefix.length), text: file.text }))
	const total = inside.reduce((sum, file) => sum + file.text.length, 0)
	if (total > PACK_LIMITS.totalBytes) throw new Error('This pack is too big.')

	const later = [...new Set(inside.map((file) => file.rest.split('/')[0] as string))].filter(
		(top) => LATER.includes(top),
	)
	if (later.length)
		throw new Error(
			`This version of the app takes packs that hold skills only. This one also holds: ${later.join(', ')}.`,
		)

	const header = readHeader(inside.find((file) => file.rest === 'PACK.md')?.text ?? '', 'PACK.md')
	const id = header.top.get('name')
	if (!id || id.length > 64 || !NAME.test(id))
		throw new Error('PACK.md needs a name: lower case letters, digits and single hyphens.')
	const description = header.top.get('description')
	if (!description) throw new Error('PACK.md needs a description.')
	if (description.length > 1024) throw new Error('The description is at most 1024 characters.')
	const fields = (key: string) => header.metadata.get(key) || undefined
	const manifest: PackManifest = {
		id,
		title: fields('title') || id,
		description,
		...(fields('author') ? { author: fields('author') as string } : {}),
		...(fields('version') ? { version: fields('version') as string } : {}),
		...(fields('lang') ? { lang: fields('lang') as string } : {}),
		...(header.top.get('license') ? { license: header.top.get('license') as string } : {}),
		notes: header.body.trim(),
	}

	const skills: PackSkill[] = []
	const found = inside.filter((file) => /^skills\/[^/]+\/SKILL\.md$/.test(file.rest))
	if (!found.length) throw new Error('This pack has no skills in skills/<name>/SKILL.md.')
	if (found.length > PACK_LIMITS.skills) throw new Error('This pack has too many skills.')
	for (const file of found) {
		const folder = file.rest.split('/')[1] as string
		if (file.text.length > PACK_LIMITS.fileBytes)
			throw new Error(`${folder} is too long to be a skill.`)
		let skill: SkillFile
		try {
			skill = parseSkillFile(file.text)
		} catch (error) {
			throw new Error(`${folder}: ${error instanceof Error ? error.message : 'not a skill'}`)
		}
		if (skill.id !== folder) throw new Error(`The skill in ${folder} is named ${skill.id}.`)
		if (skills.some((each) => each.skill.id === skill.id))
			throw new Error(`${folder} is there twice.`)
		skills.push({ skill, text: file.text })
	}
	// Any other file is not read and not added: a pack is its manifest and its skills.
	return { manifest, skills }
}

const quoted = (text: string) =>
	`"${text.replace(/\s+/g, ' ').trim().replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

/**
 * The folder a pack is written as: `PACK.md` and each skill at `skills/<id>/SKILL.md`, as they were. Reads
 * back with `readPack`; throws rather than write a pack that would not.
 */
export function packFiles(
	manifest: Omit<PackManifest, 'notes'> & { notes?: string },
	skills: PackSkill[],
): { path: string; text: string }[] {
	if (!NAME.test(manifest.id) || manifest.id.length > 64)
		throw new Error('PACK.md needs a name: lower case letters, digits and single hyphens.')
	const meta = [
		['title', manifest.title],
		['author', manifest.author],
		['version', manifest.version],
		['lang', manifest.lang],
	].flatMap(([key, value]) => (value ? [`  ${key}: ${quoted(value)}`] : []))
	const head = [
		'---',
		`name: ${manifest.id}`,
		`description: ${quoted(manifest.description)}`,
		...(manifest.license ? [`license: ${quoted(manifest.license)}`] : []),
		'metadata:',
		...meta,
		'---',
	]
	const files = [
		{ path: 'PACK.md', text: `${head.join('\n')}\n${manifest.notes ? `${manifest.notes}\n` : ''}` },
		...skills.map(({ skill, text }) => ({ path: `skills/${skill.id}/SKILL.md`, text })),
	]
	readPack(files)
	return files
}
