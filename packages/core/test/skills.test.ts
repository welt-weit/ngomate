import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
	PROFILE_NOTE,
	type SkillFile,
	type SkillStep,
	back,
	budgetTotals,
	checkQuote,
	columnKey,
	currentStep,
	formatCents,
	gatheredFor,
	isDone,
	isGuided,
	itemAt,
	keepSkillNote,
	limitOf,
	parseCents,
	parseQuantity,
	parseSkillFile,
	readSkillNotes,
	rowLines,
	serializeSkillFile,
	startRun,
	submit,
	summarize,
	summarizeSkill,
} from '../src/index.js'

const FOLDER = new URL('../../../apps/desktop/src/skills/', import.meta.url)
const shipped = readdirSync(FOLDER, { withFileTypes: true })
	.filter((entry) => entry.isDirectory())
	.map((entry) => entry.name)
const load = (name: string): SkillFile =>
	parseSkillFile(readFileSync(new URL(`${name}/SKILL.md`, FOLDER), 'utf8'))

describe('the skills that come with the app', () => {
	it('are there, and each one reads', () => {
		expect(shipped.sort()).toEqual([
			'ask-your-community',
			'do-we-qualify',
			'first-message',
			'know-it-worked',
			'plan-the-work',
			'shape-an-idea',
			'small-budget',
		])
		for (const name of shipped) expect(load(name).steps.length).toBeGreaterThan(2)
	})

	it('are valid in the open Agent Skills layout, so any agent can read them', () => {
		for (const name of shipped) {
			const text = readFileSync(new URL(`${name}/SKILL.md`, FOLDER), 'utf8')
			const header = text.split('\n---\n')[0] as string
			// Only the header keys the layout has: our own are inside `metadata`.
			const keys = [...header.matchAll(/^([a-z-]+):/gm)].map((match) => match[1])
			expect(
				keys.filter(
					(key) =>
						![
							'name',
							'description',
							'license',
							'compatibility',
							'metadata',
							'allowed-tools',
						].includes(key as string),
				),
			).toEqual([])
			// The folder is the skill's name, the description fits, and the metadata is all text.
			const skill = load(name)
			expect(skill.id).toBe(name)
			expect(skill.description.length).toBeLessThanOrEqual(1024)
			expect(skill.instructions).toMatch(/Work through them in order/)
		}
	})
})

describe('a skill file', () => {
	const head = '---\nname: x\ndescription: "Does x."\n---\n'

	it('says what is wrong with a step, by its name', () => {
		expect(() => parseSkillFile(`${head}## one\nkind: ask\nask: Why?\n`)).toThrow(
			/one \(ask\) needs why/,
		)
		expect(() => parseSkillFile(`${head}## one\nkind: dance\n`)).toThrow(/one needs a kind/)
		expect(() => parseSkillFile('---\nname: Bad_Name\ndescription: "d"\n---\n')).toThrow(
			/lower case/,
		)
		expect(() => parseSkillFile('---\nname: x\n---\n')).toThrow(/needs description/)
	})

	it('refuses a step that reads what has not happened yet, or a sum the app does not have', () => {
		const sum = '## sum\nkind: compute\nuse: budget_totals\nfrom: rows\n'
		expect(() => parseSkillFile(`${head}${sum}`)).toThrow(/does not come before it/)
		expect(() =>
			parseSkillFile(
				`${head}## a\nkind: say\nsay: Hi.\n## b\nkind: compute\nuse: run_code\nfrom: a\n`,
			),
		).toThrow(/does not have/)
		expect(() =>
			parseSkillFile(`${head}## a\nkind: say\nsay: Hi.\n## a\nkind: say\nsay: Again.\n`),
		).toThrow(/Two steps/)
	})

	it('reads a description written as a block, the way other tools write it', () => {
		const skill = parseSkillFile(
			'---\nname: block-one\ndescription: >\n  Helps with\n  a thing.\n---\n## a\nkind: say\nsay: Hi.\n',
		)
		expect(skill.description).toBe('Helps with a thing.')
	})

	it('lets a long line go on over the next', () => {
		const skill = parseSkillFile(`${head}## a\nkind: say\nsay: One\n  and two.\n`)
		expect(skill.steps[0]?.fields.say).toBe('One and two.')
	})
})

describe('money', () => {
	it('reads amounts as people write them', () => {
		expect(parseCents('1.200,50')).toBe(120050)
		expect(parseCents('1,200.50')).toBe(120050)
		expect(parseCents('1 200')).toBe(120000)
		expect(parseCents('€ 12,5')).toBe(1250)
		expect(parseCents('40 USD')).toBe(4000)
		expect(parseCents('1,200')).toBe(120000)
		expect(parseCents('1.5')).toBe(150)
		expect(parseCents('about ten')).toBeNull()
		expect(parseCents('')).toBeNull()
		expect(parseCents('1.234.567,89')).toBe(123456789)
	})

	it('does not add a credit or a discount as a cost', () => {
		expect(parseCents('-50')).toBeNull()
		expect(parseCents('(50)')).toBeNull()
		expect(parseCents('\u221250')).toBeNull()
	})

	it('does not guess whether 1,000 is one thousand or one', () => {
		expect(parseQuantity('1,000')).toBeNull()
		expect(parseQuantity('1.000')).toBeNull()
		expect(parseQuantity('1,5')).toBe(1.5)
		expect(parseQuantity('2,25')).toBe(2.25)
	})

	it('leaves a row that is not shaped as asked out instead of failing', () => {
		const budget = budgetTotals([{ description: 'Pump', qty: 2 }] as never)
		expect(budget.lines).toEqual([])
		expect(budget.problems.length).toBeGreaterThan(0)
	})

	it('reads a quantity, and not zero or less', () => {
		expect(parseQuantity('3')).toBe(3)
		expect(parseQuantity('2,5')).toBe(2.5)
		expect(parseQuantity('0')).toBeNull()
		expect(parseQuantity('-1')).toBeNull()
		expect(parseQuantity('a few')).toBeNull()
	})

	it('adds in whole cents, and says which rows it left out', () => {
		const budget = budgetTotals([
			{ item: 'Pump', quantity: '2', unitCost: '1.250,40' },
			{ item: 'Pipe, per metre', quantity: '2,5', unitCost: '3,10' },
			{ item: '', quantity: '1', unitCost: '5' },
			{ item: 'Training', quantity: 'some', unitCost: 'free' },
		])
		expect(budget.lines.map((line) => line.totalCents)).toEqual([250080, 775])
		expect(budget.totalCents).toBe(250855)
		expect(budget.problems).toEqual([
			{ row: 3, what: 'item' },
			{ row: 4, what: 'quantity' },
			{ row: 4, what: 'cost' },
		])
		// Ten of 0.10 is exactly one, which floating point would not give.
		expect(budgetTotals([{ item: 'Pen', quantity: '10', unitCost: '0,10' }]).totalCents).toBe(100)
		expect(formatCents(250855, 'en')).toBe('2,508.55')
	})
})

describe('quotes of a call', () => {
	const call = 'Applicants must be a registered non-profit organisation, based in Kenya or Uganda.'

	it('are found when the call says it, whatever the spacing, quotes and case', () => {
		expect(checkQuote('registered NON-PROFIT   organisation', call)).toBe('found')
		expect(checkQuote('based in Kenya or Uganda.', call)).toBe('found')
	})

	it('are not found when the call does not say it, or when too little is quoted to prove it', () => {
		expect(checkQuote('applicants must have a bank account', call)).toBe('missing')
		expect(checkQuote('Kenya', call)).toBe('short')
	})

	it('only count when checked: a no against a quote that is not there blocks nothing', () => {
		const made = (quote: string, answer: 'yes' | 'no' | 'unknown') => ({
			text: 'c',
			quote,
			answer,
			status: checkQuote(quote, call),
		})
		const real = 'registered non-profit organisation'
		expect(summarize([made(real, 'yes'), made('based in Kenya or Uganda', 'yes')]).outcome).toBe(
			'possible',
		)
		expect(summarize([made(real, 'yes'), made('based in Kenya or Uganda', 'no')]).outcome).toBe(
			'blocked',
		)
		expect(
			summarize([made(real, 'yes'), made('based in Kenya or Uganda', 'unknown')]).outcome,
		).toBe('unclear')
		const invented = summarize([
			made(real, 'yes'),
			made('must have been founded before 2010', 'no'),
		])
		expect(invented.outcome).toBe('unclear')
		expect(invented.unchecked).toBe(1)
		expect(summarize([]).outcome).toBe('unclear')
	})
})

describe('running "Do we qualify?"', () => {
	const skill = load('do-we-qualify')
	const call = 'Applicants must be a registered non-profit organisation, based in Kenya or Uganda.'
	const found = [
		{ text: 'A registered non-profit', quote: 'a registered non-profit organisation' },
		{ text: 'Based in Kenya or Uganda', quote: 'based in Kenya or Uganda' },
	]

	it('goes through each condition, then checks them in code', () => {
		let run = startRun(skill)
		expect(currentStep(skill, run)?.id).toBe('call')
		run = submit(skill, run, call)
		run = submit(skill, run, found)
		expect(currentStep(skill, run)?.id).toBe('answers')
		expect(itemAt(currentStep(skill, run) as SkillStep, run)).toBe(0)
		run = submit(skill, run, 'yes')
		expect(currentStep(skill, run)?.id).toBe('answers')
		expect(itemAt(currentStep(skill, run) as SkillStep, run)).toBe(1)
		run = submit(skill, run, 'no')
		// The check ran by itself and the next thing asked is the file.
		expect(currentStep(skill, run)?.id).toBe('file')
		const verdict = run.data.verdict as { summary: { outcome: string; yes: number; no: number } }
		expect(verdict.summary).toMatchObject({ outcome: 'blocked', yes: 1, no: 1 })
	})

	it('counts an answer that is not yes or no as not known, and skips what has nothing to ask', () => {
		let run = startRun(skill)
		run = submit(skill, run, call)
		run = submit(skill, run, found)
		run = submit(skill, run, 'Yes please')
		run = submit(skill, run, 'maybe')
		const verdict = run.data.verdict as { summary: { yes: number; no: number; unknown: number } }
		expect(verdict.summary).toMatchObject({ yes: 0, no: 0, unknown: 2 })

		// A call with no conditions found: nothing to ask about, so the run moves on.
		let empty = startRun(skill)
		empty = submit(skill, empty, call)
		empty = submit(skill, empty, [])
		expect(currentStep(skill, empty)?.id).toBe('file')
	})

	it('goes back one answer, then one step, forgetting what came after', () => {
		let run = startRun(skill)
		run = submit(skill, run, call)
		run = submit(skill, run, found)
		run = submit(skill, run, 'yes')
		run = back(skill, run)
		expect(run.data.answers).toEqual([])
		run = back(skill, run)
		expect(currentStep(skill, run)?.id).toBe('conditions')
		expect(run.data.conditions).toBeUndefined()
		expect(run.data.call).toBe(call)
	})
})

describe('running "Build a small budget"', () => {
	const skill = load('small-budget')

	it('adds the rows by itself once they are in, and is done after the file', () => {
		let run = startRun(skill)
		run = submit(skill, run, 'Two wells')
		run = submit(skill, run, 'EUR')
		run = submit(skill, run, [{ item: 'Pump', quantity: '2', unitCost: '100' }])
		expect(currentStep(skill, run)?.id).toBe('file')
		expect((run.data.totals as { totalCents: number }).totalCents).toBe(20000)
		run = submit(skill, run, 'saved')
		expect(isDone(skill, run)).toBe(true)
	})
})

describe('a skill from elsewhere', () => {
	const foreign = [
		'---',
		'name: pdf-processing',
		'description: Extract text and tables from PDF files: use when the task mentions PDFs.',
		'license: Apache-2.0',
		'compatibility: Needs python and network access',
		'allowed-tools: Bash(git:*) Read',
		'metadata:',
		'  author: someone',
		'  version: "1.0"',
		'---',
		'',
		'# PDF processing',
		'',
		'## When to use',
		'Use this when a PDF is attached.',
		'',
		'## How',
		'Read the file, then summarise it.',
		'',
	].join('\n')

	it('runs as plain instructions, with its headings kept as text and its tools left unused', () => {
		const skill = parseSkillFile(foreign)
		expect(isGuided(skill)).toBe(false)
		expect(skill).toMatchObject({
			id: 'pdf-processing',
			title: 'Pdf processing',
			license: 'Apache-2.0',
			author: 'someone',
			version: '1.0',
			tools: 'none',
		})
		expect(skill.instructions).toContain('## When to use')
		expect(skill.instructions).toContain('Read the file, then summarise it.')
	})

	it('can be written back as it was understood', () => {
		const skill = parseSkillFile(foreign)
		expect(parseSkillFile(serializeSkillFile(skill))).toEqual(skill)
	})
})

describe('sharing a skill', () => {
	it('writes a file that reads back as the same skill, with what sharing needs', () => {
		const skill = {
			...load('small-budget'),
			author: 'A community group',
			version: '1.2',
			lang: 'pt-BR',
			license: 'CC-BY-4.0',
			translates: 'small-budget',
		}
		const again = parseSkillFile(serializeSkillFile(skill))
		expect(again).toEqual(skill)
		for (const name of shipped) {
			const original = load(name)
			expect(parseSkillFile(serializeSkillFile(original))).toEqual(original)
		}
	})

	it('says which answers make it worth offering, and survives the round trip', () => {
		const skill = load('small-budget')
		expect(skill.when).toEqual(['needs', 'projects'])
		expect(skill.words).toContain('budget')
		expect(parseSkillFile(serializeSkillFile(skill)).words).toEqual(skill.words)
	})

	it('needs none of it for a skill kept for oneself', () => {
		const skill = load('small-budget')
		expect(skill.author).toBeUndefined()
		expect(serializeSkillFile(skill)).not.toMatch(/^(author|license|lang):/m)
	})
})

describe('notes a skill reads and leaves', () => {
	const memory = () => {
		const notes = new Map<string, string>()
		return {
			notes,
			store: {
				list: async () =>
					[...notes].map(([name, text]) => ({ name, updatedAt: null, chars: text.length })),
				read: async (name: string) => notes.get(name) ?? null,
				write: async (name: string, text: string) => void notes.set(name, text),
				remove: async (name: string) => void notes.delete(name),
			},
		}
	}

	it('reads the profile and earlier results, and leaves out what is not there', async () => {
		const { notes, store } = memory()
		notes.set(PROFILE_NOTE, '# About our work\nWe repair pumps.')
		notes.set('budget', 'Total 50')
		const skill = { ...load('small-budget'), reads: ['team-profile', 'Budget', 'nothing-yet'] }
		const found = await readSkillNotes(store, skill)
		expect(found.map((note) => note.name)).toEqual([PROFILE_NOTE, 'budget'])
		expect(found[0]?.text).toContain('pumps')
	})

	it('keeps a result under the name the skill leaves, and never over the profile', async () => {
		const { notes, store } = memory()
		const skill = load('small-budget')
		expect(await keepSkillNote(store, skill, 'Total 50')).toBe('budget')
		expect(notes.get('budget')).toBe('<!-- skill: small-budget -->\nTotal 50')
		// Its own earlier note is replaced.
		expect(await keepSkillNote(store, skill, 'Total 60')).toBe('budget')
		expect(notes.get('budget')).toContain('Total 60')
		// A note it did not make is left alone.
		notes.set('budget', 'Our own words')
		expect(await keepSkillNote(store, skill, 'Total 70')).toBeNull()
		expect(notes.get('budget')).toBe('Our own words')
		expect(await keepSkillNote(store, { ...skill, leaves: '' }, 'x')).toBeNull()
		expect(await keepSkillNote(store, { ...skill, leaves: 'team-profile' }, 'x')).toBeNull()
		expect(notes.has(PROFILE_NOTE)).toBe(false)
	})
})

describe('describing a skill before it is used', () => {
	it('says in plain lines what each step does, and never calls a model step a sum', () => {
		const summary = summarizeSkill(load('do-we-qualify'))
		expect(summary.steps.join('\n')).toMatch(/Has the model list from your text/)
		expect(summary.steps.join('\n')).toMatch(/Checks in the app, not by the model: qualify_summary/)
		expect(summarizeSkill(load('small-budget')).steps.join('\n')).toMatch(/Adds up in the app/)
	})

	it('names what it can reach: tools, the model, notes, and its result', () => {
		const cautions = summarizeSkill(load('do-we-qualify')).cautions.join('\n')
		expect(cautions).toMatch(/sends what you give it to the model you chose/)
		expect(cautions).toMatch(/reads your notes: team-profile/)
		expect(cautions).toMatch(/only if you say so/)
		const none = summarizeSkill({ ...load('small-budget'), tools: 'none', reads: [], leaves: '' })
		expect(none.cautions).toEqual([])
		expect(summarizeSkill({ ...load('small-budget'), tools: 'all' }).cautions[0]).toMatch(
			/every tool/,
		)
	})

	it('warns that a skill without steps is only instructions', () => {
		const plain = parseSkillFile('---\nname: x\ndescription: "y"\n---\n\nDo it well.')
		expect(summarizeSkill(plain).cautions.join(' ')).toMatch(/no steps/)
	})
})

describe('the write step', () => {
	const PLAN = load('plan-the-work')
	const MESSAGE = load('first-message')

	it('names a column the way a budget row always has', () => {
		expect(columnKey('unit cost')).toBe('unitCost')
		expect(columnKey('from month')).toBe('fromMonth')
		expect(columnKey('what we count')).toBe('whatWeCount')
		expect(columnKey('item')).toBe('item')
	})

	it('lists rows as lines, leaving empty cells out', () => {
		const step = PLAN.steps.find((each) => each.id === 'activities') as SkillStep
		expect(rowLines(step, [{ activity: 'Dig', who: 'Ana', fromMonth: '1', toMonth: '' }])).toEqual([
			'activity: Dig · who: Ana · from month: 1',
		])
	})

	it('hands the model only the steps it names, each with its question, and none that are empty', () => {
		const step = MESSAGE.steps.find((each) => each.kind === 'write') as SkillStep
		let run = startRun(MESSAGE)
		run = submit(MESSAGE, run, 'The Lakes Foundation')
		run = submit(MESSAGE, run, 'You fund wells.')
		run = submit(MESSAGE, run, 'We repair pumps.')
		run = submit(MESSAGE, run, '')
		const text = gatheredFor(MESSAGE, run, step)
		expect(text).toContain('Who will you write to?')
		expect(text).toContain('The Lakes Foundation')
		expect(text).toContain('We repair pumps.')
		expect(text).not.toContain('What do you ask of them?')
	})

	it('counts a text against its limit, in words or characters, and says when it is over', () => {
		const step = MESSAGE.steps.find((each) => each.kind === 'write') as SkillStep
		expect(limitOf(step, 'one two three')).toMatchObject({ count: 3, limit: 120, over: false })
		expect(limitOf(step, 'word '.repeat(121))?.over).toBe(true)
		expect(
			limitOf({ ...step, fields: { ...step.fields, limit: '10 characters' } }, 'x'.repeat(11)),
		).toMatchObject({
			unit: 'characters',
			over: true,
		})
		expect(limitOf({ ...step, fields: { ...step.fields, limit: '' } }, 'any')).toBeNull()
	})

	it('refuses a write step that reads a step that does not come before it', () => {
		const text = readFileSync(new URL('first-message/SKILL.md', FOLDER), 'utf8').replace(
			'from: who, why, about, want',
			'from: who, later',
		)
		expect(() => parseSkillFile(text)).toThrow(/later/)
	})

	it('has every shipped skill read what an earlier one leaves, by a name something leaves', () => {
		const leaves = new Set(shipped.map((name) => load(name).leaves).filter(Boolean))
		for (const name of shipped) {
			for (const read of load(name).reads) {
				expect(['team-profile', ...leaves]).toContain(read)
			}
		}
	})
})

describe('a skill name is a folder name', () => {
	it('is refused when a Windows computer keeps it for itself', () => {
		for (const name of ['con', 'nul', 'com1', 'lpt9']) {
			expect(() => parseSkillFile(`---\nname: ${name}\ndescription: "x"\n---\n`)).toThrow(/Windows/)
		}
		expect(parseSkillFile('---\nname: console\ndescription: "x"\n---\n').id).toBe('console')
	})
})
