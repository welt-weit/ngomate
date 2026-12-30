/**
 * A skill is a folder with a `SKILL.md`, the open Agent Skills layout (agentskills.io), so another agent
 * can read it and ours can read theirs. Its header holds `name` and `description` and, in the `metadata`
 * map, what is ours: title, tools, notes read and left, and what sharing needs. Its body is the
 * instructions. A guided skill's steps follow, each under a `## id` heading that starts with a `kind:`
 * line: the app runs them one at a time, and any other agent can follow them as written. A skill without
 * steps is plain instructions. A skill file cannot hold code.
 */

export const STEP_KINDS = [
	'say',
	'ask',
	'pick',
	'read',
	'fetch',
	'find',
	'rows',
	'compute',
	'write',
	'check',
	'keep',
	'remind',
] as const
export type StepKind = (typeof STEP_KINDS)[number]

/** What each kind cannot do without. `over` and `limit` and the like are optional beyond these. */
const REQUIRED: Record<StepKind, string[]> = {
	say: ['say'],
	ask: ['ask', 'why'],
	pick: ['ask', 'options'],
	read: ['ask'],
	fetch: ['ask'],
	find: ['from', 'fields', 'what'],
	rows: ['ask', 'columns', 'why'],
	compute: ['use', 'from'],
	write: ['from', 'instructions'],
	check: ['use', 'from'],
	keep: ['file'],
	remind: ['from'],
}

/** The sums and checks a step may name. They are code in the app, so a file cannot add one. */
export const COMPUTATIONS = ['budget_totals', 'qualify_summary', 'within_limit'] as const
export type ComputationName = (typeof COMPUTATIONS)[number]

export type SkillStep = {
	id: string
	kind: StepKind
	fields: Record<string, string>
}

export type SkillFile = {
	id: string
	title: string
	description: string
	/** Tools the skill may use, as in a task file: `none`, `all` or a list. */
	tools: 'none' | 'all' | string[]
	/** Notes it reads when it starts, such as the team profile. */
	reads: string[]
	/** What it leaves for later skills to read. */
	leaves: string
	/** What a person told us about (the ids of the questions about their work) that make it worth offering. */
	when: string[]
	/** Words in those answers that make it more so, in any language the skill is meant for. */
	words: string[]
	/**
	 * For sharing. All optional, so a skill written for oneself needs none; a skill offered to others should
	 * name its author and licence, and say which language it is written in and which skill it translates.
	 */
	author?: string
	version?: string
	/** A BCP 47 tag, such as `pt-BR`. */
	lang?: string
	license?: string
	/** The id of the skill this is a translation of. */
	translates?: string
	/** What the body says apart from the steps: how to use the skill, or all of it when it has no steps. */
	instructions: string
	/** Empty for a skill that is plain instructions. */
	steps: SkillStep[]
}

/** Whether the app runs it as questions one at a time, or only hands the instructions to the model. */
export const isGuided = (skill: SkillFile) => skill.steps.length > 0

/** The fields that are there for sharing, and need not be in a skill kept for oneself. */
const SHARING = ['author', 'version', 'lang', 'license', 'translates'] as const

const list = (text: string | undefined) =>
	(text ?? '')
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean)

/** One line per field, so no field carries a line break, and with it another field, into the file. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** A YAML text value, plain or in quotes. */
function scalar(raw: string): string {
	const text = raw.trim()
	if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
		return text.slice(1, -1).replace(/\\(["\\])/g, '$1')
	}
	if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) {
		return text.slice(1, -1).replace(/''/g, "'")
	}
	return text
}

/** In quotes always: a colon, a hash or a number in a plain value would be read as something else. */
const quoted = (text: string) => `"${oneLine(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

/** The header: its own keys, and the `metadata` map under them, which holds only text. */
function headerOf(block: string) {
	const top = new Map<string, string>()
	const metadata = new Map<string, string>()
	let key: string | null = null
	let inMetadata = false
	for (const line of block.split(/\r?\n/)) {
		if (!line.trim() || line.trim().startsWith('#')) continue
		const at = line.indexOf(':')
		if (/^\s/.test(line)) {
			if (inMetadata && at > 0) metadata.set(line.slice(0, at).trim(), scalar(line.slice(at + 1)))
			else if (key && !inMetadata) top.set(key, `${top.get(key)} ${line.trim()}`.trim())
			continue
		}
		if (at <= 0) continue
		key = line.slice(0, at).trim()
		const value = line.slice(at + 1).trim()
		inMetadata = key === 'metadata' && value === ''
		// A block scalar (`>` or `|`) holds its text on the lines under it, which are joined above.
		if (!inMetadata) top.set(key, /^[>|][+-]?$/.test(value) ? '' : scalar(value))
	}
	return { top, metadata }
}

/** A file with a header between two --- lines: the header's own keys, its `metadata` map and the text under it. */
export function readHeader(source: string, what: string) {
	const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
	if (!match) throw new Error(`${what} starts with a block between two --- lines`)
	return { ...headerOf(match[1] as string), body: match[2] as string }
}

/** The key and value lines of a step. A line that begins with a space goes on from the one before. */
function fieldsOf(block: string): Map<string, string> {
	const fields = new Map<string, string>()
	let key: string | null = null
	for (const line of block.split(/\r?\n/)) {
		if (/^\s+\S/.test(line) && key) {
			fields.set(key, `${fields.get(key)} ${line.trim()}`)
			continue
		}
		const at = line.indexOf(':')
		if (at > 0) {
			key = line.slice(0, at).trim()
			fields.set(key, line.slice(at + 1).trim())
		}
	}
	return fields
}

/** The name an Agent Skills folder may have, which is also the skill's id. */
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/
/** A name is a folder on someone's disk, and a Windows computer cannot keep a folder called con, nul or com1. */
const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/
export const isFolderName = (name: string) =>
	name.length <= 64 && NAME.test(name) && !DEVICE.test(name)
const humanize = (name: string) => {
	const spaced = name.replace(/-/g, ' ')
	return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function parseSkillFile(source: string): SkillFile {
	const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
	if (!match) throw new Error('A skill file starts with a block between two --- lines')
	const { top, metadata } = headerOf(match[1] as string)
	const name = top.get('name')
	if (!name) throw new Error('A skill file needs name')
	if (!isFolderName(name)) {
		throw new Error(
			`The name ${name} is lower case letters, digits and single hyphens, up to 64, and not a name a Windows computer keeps for itself`,
		)
	}
	const description = top.get('description')
	if (!description) throw new Error('A skill file needs description')
	if (description.length > 1024) throw new Error('The description is at most 1024 characters')
	const tools = metadata.get('tools') ?? 'none'
	const steps: SkillStep[] = []
	const prose: string[] = []
	for (const section of (match[2] as string).split(/^(?=## )/m)) {
		const heading = section.match(/^## (\S+)[ \t]*\r?\n?([\s\S]*)$/)
		// A step is a heading whose first line is `kind:`; any other heading is part of the instructions.
		if (!heading || !/^\s*kind:/.test(heading[2] as string)) {
			if (section.trim()) prose.push(section.trim())
			continue
		}
		const id = heading[1] as string
		const fields = fieldsOf(heading[2] as string)
		const kind = fields.get('kind') as StepKind | undefined
		if (!kind || !STEP_KINDS.includes(kind)) {
			throw new Error(`Step ${id} needs a kind: one of ${STEP_KINDS.join(', ')}`)
		}
		fields.delete('kind')
		const missing = REQUIRED[kind].filter((key) => !fields.get(key))
		if (missing.length) throw new Error(`Step ${id} (${kind}) needs ${missing.join(', ')}`)
		steps.push({ id, kind, fields: Object.fromEntries(fields) })
	}
	const seen = new Set<string>()
	for (const step of steps) {
		if (seen.has(step.id)) throw new Error(`Two steps are called ${step.id}`)
		for (const key of ['from', 'against', 'conditions', 'over']) {
			// A write step gathers from several steps, named with commas.
			const targets =
				key === 'from' && step.kind === 'write' ? list(step.fields.from) : [step.fields[key]]
			for (const target of targets) {
				if (target && !seen.has(target)) {
					throw new Error(`Step ${step.id} reads ${target}, which does not come before it`)
				}
			}
		}
		const use = step.fields.use
		if (use && !(COMPUTATIONS as readonly string[]).includes(use)) {
			throw new Error(`Step ${step.id} uses ${use}, which the app does not have`)
		}
		seen.add(step.id)
	}
	const license = top.get('license')
	return {
		id: name,
		title: metadata.get('title') || humanize(name),
		description,
		tools: tools === 'none' || tools === 'all' ? tools : list(tools),
		reads: list(metadata.get('reads')),
		leaves: metadata.get('leaves') ?? '',
		when: list(metadata.get('when')),
		words: list(metadata.get('words')),
		...Object.fromEntries(
			SHARING.flatMap((key) => {
				const value = key === 'license' ? license : metadata.get(key)
				return value ? [[key, value]] : []
			}),
		),
		instructions: prose.join('\n\n'),
		steps,
	}
}

/**
 * The `SKILL.md` for a skill, readable by a person, by `parseSkillFile` and by any agent that reads the
 * open layout. Throws rather than write a file that would not read back.
 */
export function serializeSkillFile(skill: SkillFile): string {
	const meta = [
		['title', skill.title],
		['tools', Array.isArray(skill.tools) ? skill.tools.join(', ') : skill.tools],
		['reads', skill.reads.join(', ')],
		['leaves', skill.leaves],
		['when', skill.when.join(', ')],
		['words', skill.words.join(', ')],
		['author', skill.author],
		['version', skill.version],
		['lang', skill.lang],
		['translates', skill.translates],
	].flatMap(([key, value]) => (value ? [`  ${key}: ${quoted(value)}`] : []))
	const head = [
		'---',
		`name: ${skill.id}`,
		`description: ${quoted(skill.description)}`,
		...(skill.license ? [`license: ${quoted(skill.license)}`] : []),
		'metadata:',
		...meta,
		'---',
	]
	const steps = skill.steps.map((step) =>
		[
			`## ${step.id}`,
			`kind: ${step.kind}`,
			...Object.entries(step.fields).map(([key, value]) => `${key}: ${oneLine(value)}`),
		].join('\n'),
	)
	const text = `${[...head, '', [skill.instructions.trim(), ...steps].filter(Boolean).join('\n\n')].join('\n')}\n`
	parseSkillFile(text)
	return text
}

export { list as listOf }
