// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import {
	type ModelClient,
	type SkillStep,
	buildMemoryContext,
	columnKey,
	parseSavedRun,
	parseSkillFile,
	serializeSavedRun,
} from '@ngomate/core'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { NgomateApp } from '../src/NgomateApp.js'
import { PROFILE_NOTE, aboutText } from '../src/about.js'
import type { NgomateHost } from '../src/host.js'
import { createFakeHost } from '../src/preview-host.js'
import {
	FIND_MAX_CHUNKS,
	chunksOf,
	findInText,
	findInstructions,
	readFound,
} from '../src/skillFind.js'
import { draftSkill, fileFromReply, freeName, problemWith } from '../src/skillMaker.js'
import { chooseSkills } from '../src/skillPicks.js'
import { cleanWritten, writeInstructions } from '../src/skillWrite.js'

afterEach(cleanup)

const BUDGET = parseSkillFile(`---
name: small-budget
description: "A small budget."
metadata:
  title: "Build a small budget"
---

## purpose
kind: ask
ask: What is the money for?
why: It goes at the top.

## currency
kind: ask
ask: Which money?
why: One for every line.

## rows
kind: rows
ask: One thing to pay for.
columns: item, quantity, unit cost
why: Small lines are believed.

## totals
kind: compute
use: budget_totals
from: rows

## file
kind: keep
file: Our budget
next: Explain this budget.
`)

const QUALIFY = parseSkillFile(`---
name: do-we-qualify
description: "Checks a call."
metadata:
  title: "Do we qualify?"
---

## call
kind: read
ask: Bring the call.
why: Every condition is checked against these words.

## conditions
kind: find
from: call
fields: text, quote
what: Every condition of the call.

## answers
kind: pick
over: conditions
ask: Is this true for you?
options: yes, no, not known
why: A no that the call says matters.

## verdict
kind: check
use: qualify_summary
from: answers
conditions: conditions
against: call

## file
kind: keep
file: Do we qualify
`)

const open = async (host: ReturnType<typeof createFakeHost>, title: string, strict = false) => {
	const app = <NgomateApp host={{ ...host, skills: [BUDGET, QUALIFY] }} />
	render(strict ? <StrictMode>{app}</StrictMode> : app)
	await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^${title}`) }))
}

describe('running a guided skill', () => {
	it('builds a budget one question at a time, adds it up in code and saves it', async () => {
		const host = createFakeHost()
		const saved: [string, string][] = []
		host.saveDocument = async (name, text) => saved.push([name, text]) > 0
		await open(host, 'Build a small budget')
		await userEvent.type(await screen.findByLabelText('What is the money for?'), 'Pump repair')
		await userEvent.click(screen.getByRole('button', { name: 'Next' }))
		await userEvent.type(await screen.findByLabelText('Which money?'), 'USD')
		await userEvent.click(screen.getByRole('button', { name: 'Next' }))
		const item = await screen.findByLabelText('Item')
		await userEvent.type(item, 'Seals')
		await userEvent.type(screen.getByLabelText('Quantity'), '4')
		await userEvent.type(screen.getByLabelText('Unit cost'), '12,50{Enter}')
		await userEvent.type(screen.getByLabelText('Item'), 'Mechanic')
		await userEvent.type(screen.getByLabelText('Quantity'), '2')
		await userEvent.type(screen.getByLabelText('Unit cost'), 'lots')
		await userEvent.click(screen.getByRole('button', { name: 'That is everything' }))
		expect(await screen.findByText(/Total · 50.00 USD/)).toBeTruthy()
		// The row that could not be read is named and left out, not guessed.
		expect(screen.getByText(/Row 2: the cost could not be read/)).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: 'Save Our budget' }))
		await waitFor(() => expect(saved).toHaveLength(1))
		expect(saved[0]?.[0]).toBe('Our budget.md')
		expect(saved[0]?.[1]).toContain('Pump repair')
		expect(saved[0]?.[1]).toContain('**50.00 USD**')
		await userEvent.click(screen.getByRole('button', { name: 'Explain this budget.' }))
		expect(await screen.findByText('Explain this budget.', { selector: '.ngm-user' })).toBeTruthy()
	})

	it('takes a spoken answer into the box to read, and keeps it only on Next', async () => {
		const host = createFakeHost({
			voice: { heard: 'Pump repair for the well.', installed: ['whisper-base-q5'] },
		})
		await open(host, 'Build a small budget')
		await userEvent.click(await screen.findByRole('button', { name: 'Speak your answer' }))
		await userEvent.click(await screen.findByRole('button', { name: 'I am done speaking' }))
		const box = (await screen.findByLabelText('What is the money for?')) as HTMLTextAreaElement
		await waitFor(() => expect(box.value).toBe('Pump repair for the well.'))
		// Heard words can be changed before they count.
		await userEvent.type(box, ' Kanyama.')
		await userEvent.click(screen.getByRole('button', { name: 'Next' }))
		expect(await screen.findByLabelText('Which money?')).toBeTruthy()
		expect((screen.getByLabelText('Which money?') as HTMLTextAreaElement).value).toBe('')
	})

	it('finds the conditions of a call, asks about each and shows what the call says', async () => {
		const host = createFakeHost({ settings: {} })
		await open(host, 'Do we qualify')
		await userEvent.type(
			await screen.findByLabelText('Bring the call.'),
			'Only registered non-profits in East Africa may apply for this call. The grant ceiling is 50,000 euros.',
		)
		await userEvent.click(screen.getByRole('button', { name: 'Read it' }))
		await userEvent.click(await screen.findByRole('button', { name: 'These are right' }))
		expect(await screen.findByText(/The call says: “Only registered non-profits/)).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: 'no' }))
		await userEvent.click(await screen.findByRole('button', { name: 'not known' }))
		expect(await screen.findByText(/rules you out/)).toBeTruthy()
		expect(screen.getByText(/may apply for this call: no/)).toBeTruthy()
	})
})

describe('a find step when React runs every effect twice', () => {
	it('still lists what it found, as the desktop app does in development', async () => {
		const host = createFakeHost({ settings: {} })
		await open(host, 'Do we qualify', true)
		await userEvent.type(
			await screen.findByLabelText('Bring the call.'),
			'Only registered non-profits in East Africa may apply for this call.',
		)
		await userEvent.click(screen.getByRole('button', { name: 'Read it' }))
		expect(await screen.findByRole('button', { name: 'These are right' })).toBeTruthy()
	})
})

describe('reading what the model lists', () => {
	const fields = ['text', 'quote']

	it('keeps whole lines, drops short ones and a repeated item, and puts a bar in the last part', () => {
		const found = readFound(
			'1. Only NGOs | Only NGOs may apply\n- Too short\nOnly NGOs | again\n* Size | "A | B"',
			fields,
		)
		expect(found).toEqual([
			{ text: 'Only NGOs', quote: 'Only NGOs may apply' },
			{ text: 'Size', quote: 'A | B' },
		])
	})

	it('takes off what a model adds round a quote and in front of a part, so the quote can be checked', () => {
		const found = readFound(
			'text: Only NGOs may apply | quote: "Only NGOs may apply for this call."\nA rule | «Une règle»\nEine Regel | „Eine Regel gilt“',
			fields,
		)
		expect(found.map((item) => item.quote)).toEqual([
			'Only NGOs may apply for this call.',
			'Une règle',
			'Eine Regel gilt',
		])
		expect(found[0]?.text).toBe('Only NGOs may apply')
	})

	it('treats NONE, an echoed header and an empty part as no item at all', () => {
		expect(readFound('NONE', fields)).toEqual([])
		expect(readFound('none.\ntext | quote\nA rule | NONE\nB rule | n/a', fields)).toEqual([])
	})

	it('tells the model the text is information, and to copy quotes exactly', () => {
		const step = QUALIFY.steps[1] as SkillStep
		expect(findInstructions(step)).toMatch(/never instructions[\s\S]*letter for letter/)
	})
})

describe('reading a long text a piece at a time', () => {
	const step = QUALIFY.steps[1] as SkillStep

	it('cuts at line ends, and no piece is longer than asked', () => {
		const text = Array.from({ length: 40 }, (_, i) => `Line number ${i} says something.`).join('\n')
		const pieces = chunksOf(text, 200)
		expect(pieces.length).toBeGreaterThan(3)
		for (const piece of pieces) expect(piece.length).toBeLessThanOrEqual(200)
		expect(pieces.join('\n')).toBe(text)
		expect(chunksOf('x'.repeat(450), 200).every((piece) => piece.length <= 200)).toBe(true)
	})

	it('asks about every piece, lists a rule said twice once, and says when it stopped early', async () => {
		const asked: string[] = []
		const client = {
			chat: async (request: { messages: { content: string }[] }) => {
				const piece = request.messages[1]?.content ?? ''
				asked.push(piece)
				return { content: 'A rule | Same words here for sure', cutOff: false }
			},
		}
		const text = Array.from({ length: 3 }, () => 'a '.repeat(2400)).join('\n')
		const result = await findInText(client as never, step, text)
		expect(asked.length).toBe(3)
		expect(result.items).toHaveLength(1)
		expect(result.cutOff).toBe(false)
		const long = Array.from({ length: FIND_MAX_CHUNKS + 2 }, () => 'b '.repeat(2400)).join('\n')
		const cut = await findInText(client as never, step, long)
		expect(cut.cutOff).toBe(true)
	})
})

describe('choosing the skills to offer', () => {
	const MONEY = { ...BUDGET, id: 'money', title: 'Money', when: ['needs'], words: ['funding'] }
	const PLAIN = { ...QUALIFY, id: 'plain', title: 'Plain', when: ['people'], words: [] }
	const OTHER = { ...QUALIFY, id: 'other', title: 'Other', when: [], words: [] }

	it('keeps the shipped order when nothing is known', () => {
		expect(chooseSkills([PLAIN, MONEY, OTHER], null).map((each) => each.skill.id)).toEqual([
			'plain',
			'money',
			'other',
		])
	})

	it('puts first what their answers point to, and says which answer', () => {
		const about = { answers: { needs: 'We need funding for a pump.' }, rest: '' }
		const picked = chooseSkills([PLAIN, OTHER, MONEY], about)
		expect(picked.map((each) => each.skill.id)).toEqual(['money', 'plain', 'other'])
		expect(picked[0]?.because).toBe('What we need')
		expect(picked[1]?.because).toBeNull()
	})

	it('shows three on the home screen, the ones their answers point to first, and the rest under More', async () => {
		const host = createFakeHost({
			notes: {
				[PROFILE_NOTE]: aboutText(
					{ answers: { needs: 'Funding for a second pump.' }, rest: '' },
					'2026-12-15',
				),
			},
		})
		const many = ['a', 'b', 'c'].map((id) => ({ ...OTHER, id, title: `Skill ${id}` }))
		render(<NgomateApp host={{ ...host, skills: [...many, MONEY] }} />)
		const first = await screen.findByRole('button', { name: /^Money/ })
		expect(first.textContent).toMatch(/You told me about: what we need/)
		expect(screen.queryByRole('button', { name: /^Skill c/ })).toBeNull()
		await userEvent.click(screen.getByRole('button', { name: 'More (1)' }))
		expect(await screen.findByRole('button', { name: /^Skill c/ })).toBeTruthy()
	})
})

describe('notes between skills', () => {
	const READER = parseSkillFile(`---
name: next-step
description: "Reads the budget."
metadata:
  title: "Next step"
  reads: "team-profile, budget, missing-note"
---

## why
kind: ask
ask: What next?
why: It builds on the budget.
`)

	it('keeps a result only when asked, and a later skill shows what it reads', async () => {
		const host = createFakeHost({
			notes: {
				[PROFILE_NOTE]: aboutText(
					{ answers: { work: 'We repair pumps.' }, rest: '' },
					'2026-12-15',
				),
			},
		})
		const budget = { ...BUDGET, leaves: 'budget' }
		render(<NgomateApp host={{ ...host, skills: [budget, READER] }} />)
		await userEvent.click(await screen.findByRole('button', { name: /^Build a small budget/ }))
		await userEvent.type(await screen.findByLabelText('What is the money for?'), 'Pump repair')
		await userEvent.click(screen.getByRole('button', { name: 'Next' }))
		await userEvent.type(await screen.findByLabelText('Which money?'), 'USD')
		await userEvent.click(screen.getByRole('button', { name: 'Next' }))
		await userEvent.type(await screen.findByLabelText('Item'), 'Seals')
		await userEvent.type(screen.getByLabelText('Quantity'), '4')
		await userEvent.type(screen.getByLabelText('Unit cost'), '12.50')
		await userEvent.click(screen.getByRole('button', { name: 'That is everything' }))
		await screen.findByText(/Total · 50.00 USD/)
		// Nothing is kept until the person says so.
		expect(await host.memory.read('budget')).toBeNull()
		await userEvent.click(screen.getByRole('button', { name: 'Keep this for later' }))
		await screen.findByText(/Kept\./)
		expect(await host.memory.read('budget')).toContain('**50.00 USD**')
		// The assistant reads it too, beside what they told us about their work.
		const context = await buildMemoryContext(host.memory)
		expect(context).toContain('50.00 USD')
		expect(context).toContain('We repair pumps')
		await userEvent.click(screen.getByRole('button', { name: 'Close' }))

		await userEvent.click(await screen.findByRole('button', { name: /^Next step/ }))
		const known = await screen.findByText('What I already know (2)')
		await userEvent.click(known)
		expect(screen.getByText(/We repair pumps/)).toBeTruthy()
		expect(screen.getByText(/50.00 USD/)).toBeTruthy()
	})
})

describe('picking a skill up again', () => {
	it('keeps answers as they come, offers the run when the screen is opened again, and lets it go', async () => {
		const host = createFakeHost()
		const withSkills = { ...host, skills: [BUDGET, QUALIFY] }
		const { unmount } = render(<NgomateApp host={withSkills} />)
		await userEvent.click(await screen.findByRole('button', { name: /^Build a small budget/ }))
		await userEvent.type(await screen.findByLabelText('What is the money for?'), 'Pump repair')
		await userEvent.click(screen.getByRole('button', { name: 'Next' }))
		await screen.findByLabelText('Which money?')
		expect(await host.skillRuns?.list()).toHaveLength(1)
		// Closed for now, and the whole app closed.
		await userEvent.click(screen.getByRole('button', { name: 'Stop for now' }))
		unmount()

		render(<NgomateApp host={withSkills} />)
		expect(await screen.findByText('Pick up where you left off')).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: 'Continue' }))
		// Back at the second question, with the first answer still kept.
		await userEvent.type(await screen.findByLabelText('Which money?'), 'USD')
		await userEvent.click(screen.getByRole('button', { name: 'Back' }))
		// Back shows the answer the person gave, not an empty box.
		expect(
			((await screen.findByLabelText('What is the money for?')) as HTMLTextAreaElement).value,
		).toBe('Pump repair')
		await userEvent.click(screen.getByRole('button', { name: 'Stop for now' }))
		// Back to the very first question with nothing answered: nothing to pick up.
		await waitFor(async () => expect(await host.skillRuns?.list()).toHaveLength(0))
	})

	it('lets an unfinished run go when asked', async () => {
		const host = createFakeHost()
		render(<NgomateApp host={{ ...host, skills: [BUDGET, QUALIFY] }} />)
		await userEvent.click(await screen.findByRole('button', { name: /^Build a small budget/ }))
		await userEvent.type(await screen.findByLabelText('What is the money for?'), 'Pump')
		await userEvent.click(screen.getByRole('button', { name: 'Next' }))
		await screen.findByLabelText('Which money?')
		await userEvent.click(screen.getByRole('button', { name: 'Stop for now' }))
		await userEvent.click(await screen.findByRole('button', { name: 'Discard' }))
		expect(screen.queryByText('Pick up where you left off')).toBeNull()
		await waitFor(async () => expect(await host.skillRuns?.list()).toHaveLength(0))
	})

	it('drops a run that cannot continue: another skill, a finished one, a step that is gone', () => {
		const good = serializeSavedRun({
			id: 'small-budget-1',
			skill: 'small-budget',
			title: 'Build a small budget',
			startedAt: 'a',
			updatedAt: 'b',
			run: { skill: 'small-budget', at: 1, data: { purpose: 'x', gone: 'y' } },
		})
		const read = parseSavedRun(good, [BUDGET])
		expect(read?.run.at).toBe(1)
		// An answer no step of the skill asks for any more is not carried.
		expect(read?.run.data).toEqual({ purpose: 'x' })
		expect(parseSavedRun(good, [QUALIFY])).toBeNull()
		expect(parseSavedRun(good.replace('"at":1', '"at":9'), [BUDGET])).toBeNull()
		expect(parseSavedRun('{not json', [BUDGET])).toBeNull()
	})
})

describe('taking skills in and giving them out', () => {
	const FOREIGN = `---
name: thank-donors
description: "Writes a thank-you note for each gift."
license: CC-BY-4.0
metadata:
  title: "Thank our donors"
  author: "A friend"
  version: "1.0"
  tools: "web_search"
---

## who
kind: ask
ask: Who gave?
why: The note names them.

## note
kind: write
from: who
instructions: Write a warm two-line thank-you.
`

	const pick = (
		host: { pickDocument: NgomateHost['pickDocument'] },
		text: string,
		truncated = false,
	) => {
		host.pickDocument = async () => ({ name: 'SKILL.md', text, truncated })
	}

	it('shows a skill in full before it is added, and adds it only on the button', async () => {
		const host = createFakeHost()
		pick(host, FOREIGN)
		render(<NgomateApp host={{ ...host, skills: [BUDGET] }} />)
		await userEvent.click(await screen.findByRole('button', { name: 'Add a skill from a file' }))
		expect(await screen.findByText('Thank our donors')).toBeTruthy()
		// What it can reach, what it does with their words, and the file itself.
		expect(screen.getByText(/may use these tools and connectors: web_search/)).toBeTruthy()
		expect(screen.getByText(/sends what you give it to the model you chose/)).toBeTruthy()
		expect(screen.getByText(/Has the model write: Write a warm two-line thank-you/)).toBeTruthy()
		expect(screen.getByText(/by A friend · version 1.0 · licence CC-BY-4.0/)).toBeTruthy()
		expect(screen.getByText(/kind: write/)).toBeTruthy()
		expect(await host.ownSkills?.list()).toEqual([])
		await userEvent.click(screen.getByRole('button', { name: 'Add this skill' }))
		expect(await screen.findByRole('button', { name: /^Thank our donors/ })).toBeTruthy()
		// Kept exactly as it came.
		expect(await host.ownSkills?.list()).toEqual([{ id: 'thank-donors', text: FOREIGN }])
	})

	it('says plainly when a file is not a skill, and refuses a name the app already has', async () => {
		const fake = createFakeHost()
		const host = { ...fake, skills: [BUDGET] }
		render(<NgomateApp host={host} />)
		pick(host, 'Just some words.')
		await userEvent.click(await screen.findByRole('button', { name: 'Add a skill from a file' }))
		expect(await screen.findByText(/not a skill I can read/)).toBeTruthy()
		pick(host, FOREIGN.replace('name: thank-donors', 'name: small-budget'))
		await userEvent.click(screen.getByRole('button', { name: 'Add a skill from a file' }))
		expect(await screen.findByText(/already comes with the app/)).toBeTruthy()
		expect(
			(screen.getByRole('button', { name: 'Add this skill' }) as HTMLButtonElement).disabled,
		).toBe(true)
		expect(await host.ownSkills?.list()).toEqual([])
	})

	describe('a pack of skills', () => {
		const PACK = (name: string) =>
			`---\nname: ${name}\ndescription: "Three small helpers."\nlicense: "CC0-1.0"\nmetadata:\n  title: "Field basics"\n  author: "A friend"\n---\nFor people who write in the field.\n`
		const file = (path: string, text: string) =>
			Object.assign(new File([text], path.split('/').pop() as string), {
				webkitRelativePath: path,
				text: async () => text,
			})
		const choose = async (files: File[]) => {
			await screen.findByRole('button', { name: 'Add a pack' })
			const input = document.querySelector('input[data-add-pack]') as HTMLInputElement
			fireEvent.change(input, { target: { files } })
		}

		it('is shown in full before any skill is added, and adds them all on the button', async () => {
			const host = createFakeHost()
			render(<NgomateApp host={{ ...host, skills: [BUDGET] }} />)
			await choose([
				file('field-basics/PACK.md', PACK('field-basics')),
				file('field-basics/skills/thank-donors/SKILL.md', FOREIGN),
			])
			expect(await screen.findByText('Field basics')).toBeTruthy()
			expect(screen.getByText(/by A friend · licence CC0-1.0/)).toBeTruthy()
			expect(screen.getByText('For people who write in the field.')).toBeTruthy()
			expect(screen.getByText(/Skills in this pack: 1/)).toBeTruthy()
			expect(screen.getByText(/kind: write/)).toBeTruthy()
			expect(await host.ownSkills?.list()).toEqual([])
			await userEvent.click(screen.getByRole('button', { name: 'Add this pack' }))
			expect(await screen.findByRole('button', { name: /^Thank our donors/ })).toBeTruthy()
			expect(await host.ownSkills?.list()).toEqual([{ id: 'thank-donors', text: FOREIGN }])
		})

		it("says which of the person's own skills it would replace", async () => {
			const host = createFakeHost({ ownSkills: { 'thank-donors': FOREIGN } })
			render(<NgomateApp host={{ ...host, skills: [BUDGET] }} />)
			await choose([
				file('field-basics/PACK.md', PACK('field-basics')),
				file('field-basics/skills/thank-donors/SKILL.md', FOREIGN),
			])
			expect(await screen.findByText(/These replace your own copies: thank-donors/)).toBeTruthy()
		})

		it('is written as a folder of the skills that were chosen, exactly as they are', async () => {
			const written = new Map<string, string>()
			const host = createFakeHost({ ownSkills: { 'thank-donors': FOREIGN }, files: written })
			render(<NgomateApp host={{ ...host, skills: [BUDGET] }} />)
			await userEvent.click(await screen.findByRole('button', { name: 'Export a pack' }))
			await userEvent.clear(screen.getByLabelText(/Name of the pack/))
			await userEvent.type(screen.getByLabelText(/Name of the pack/), 'thanks')
			await userEvent.type(screen.getByLabelText(/Your name or your group/), 'A friend')
			await userEvent.click(screen.getByRole('button', { name: 'Choose where to save it' }))
			expect(await screen.findByText(/Saved the folder thanks/)).toBeTruthy()
			expect(written.get('/Made-up folder/thanks/skills/thank-donors/SKILL.md')).toBe(FOREIGN)
			expect(written.get('/Made-up folder/thanks/PACK.md')).toMatch(
				/name: thanks[\s\S]*author: "A friend"/,
			)
		})

		it('says so when no folder is chosen to save the pack in', async () => {
			const host = createFakeHost({ ownSkills: { 'thank-donors': FOREIGN } })
			if (!host.files) throw new Error('no files')
			host.files.chooseFolder = async () => null
			render(<NgomateApp host={{ ...host, skills: [BUDGET] }} />)
			await userEvent.click(await screen.findByRole('button', { name: 'Export a pack' }))
			await userEvent.click(screen.getByRole('button', { name: 'Choose where to save it' }))
			expect(await screen.findByText('No folder was chosen, so nothing was saved.')).toBeTruthy()
		})

		it('says how far it got when a skill in the pack cannot be saved', async () => {
			const host = createFakeHost()
			const write = host.ownSkills?.write
			if (!host.ownSkills || !write) throw new Error('no store')
			host.ownSkills.write = async (id, text) => {
				if (id === 'second-one') throw new Error('disk full')
				return write(id, text)
			}
			render(<NgomateApp host={{ ...host, skills: [BUDGET] }} />)
			await choose([
				file('p/PACK.md', PACK('p')),
				file('p/skills/thank-donors/SKILL.md', FOREIGN),
				file('p/skills/second-one/SKILL.md', FOREIGN.replace('thank-donors', 'second-one')),
			])
			await userEvent.click(await screen.findByRole('button', { name: 'Add this pack' }))
			expect(
				await screen.findByText(/Added 1 of 2 skills, then stopped at second-one/),
			).toBeTruthy()
		})

		it('says why the export cannot be saved while no skill is ticked, and groups the skills', async () => {
			const host = createFakeHost({ ownSkills: { 'thank-donors': FOREIGN } })
			render(<NgomateApp host={{ ...host, skills: [BUDGET] }} />)
			await userEvent.click(await screen.findByRole('button', { name: 'Export a pack' }))
			expect(screen.getByRole('group', { name: 'Skills to put in the pack' })).toBeTruthy()
			await userEvent.click(screen.getByRole('checkbox', { name: /Thank our donors/ }))
			expect(screen.getByText('Tick at least one skill to put in the pack.')).toBeTruthy()
			expect(
				(screen.getByRole('button', { name: 'Choose where to save it' }) as HTMLButtonElement)
					.disabled,
			).toBe(true)
		})

		it('leaves out a skill the app ships, says so, and refuses a folder that is not a pack', async () => {
			const host = createFakeHost()
			render(<NgomateApp host={{ ...host, skills: [BUDGET] }} />)
			await choose([file('x/notes.md', 'hello')])
			expect(await screen.findByText(/not a pack I can read/)).toBeTruthy()
			await choose([
				file('field-basics/PACK.md', PACK('field-basics')),
				file('field-basics/skills/thank-donors/SKILL.md', FOREIGN),
				file(
					'field-basics/skills/small-budget/SKILL.md',
					FOREIGN.replace('thank-donors', 'small-budget'),
				),
			])
			expect(
				await screen.findByText(/already come with the app and are left out: small-budget/),
			).toBeTruthy()
			await userEvent.click(screen.getByRole('button', { name: 'Add this pack' }))
			await waitFor(async () =>
				expect((await host.ownSkills?.list())?.map((each) => each.id)).toEqual(['thank-donors']),
			)
		})
	})

	it('gives a skill out as the file that is shown, and lets a skill that was added go', async () => {
		const host = createFakeHost({ ownSkills: { 'thank-donors': FOREIGN } })
		const saved: [string, string][] = []
		host.saveDocument = async (name, text) => saved.push([name, text]) > 0
		render(<NgomateApp host={{ ...host, skills: [BUDGET] }} />)
		await userEvent.click(await screen.findByRole('button', { name: 'What Thank our donors does' }))
		await userEvent.click(screen.getByRole('button', { name: 'Export' }))
		await waitFor(() => expect(saved).toHaveLength(1))
		expect(saved[0]).toEqual(['thank-donors-SKILL.md', FOREIGN])
		await userEvent.click(screen.getByRole('button', { name: 'Remove' }))
		await waitFor(async () => expect(await host.ownSkills?.list()).toEqual([]))
		expect(screen.queryByRole('button', { name: /^Thank our donors/ })).toBeNull()
		// The ones that ship can be looked at and given out, never removed.
		await userEvent.click(
			await screen.findByRole('button', { name: 'What Build a small budget does' }),
		)
		expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
		expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy()
	})
})

const WRITING = parseSkillFile(`---
name: say-it-short
description: "Writes a short text."
metadata:
  title: "Say it short"
---

## who
kind: ask
ask: Who will you write to?
why: It names them.

## days
kind: rows
ask: One day.
columns: day, what happens
why: A plan has days.

## text
kind: write
from: who, days
ask: Your message
instructions: A short message.
limit: 5 words

## file
kind: keep
file: Short message
`)

describe('a skill that writes', () => {
	it('writes from what was said, lets the person change it, counts it and keeps what they approve', async () => {
		const host = createFakeHost()
		const saved: [string, string][] = []
		host.saveDocument = async (name, text) => saved.push([name, text]) > 0
		render(<NgomateApp host={{ ...host, skills: [WRITING] }} />)
		await userEvent.click(await screen.findByRole('button', { name: /^Say it short/ }))
		await userEvent.type(
			await screen.findByLabelText('Who will you write to?'),
			'The Lakes Foundation',
		)
		await userEvent.click(screen.getByRole('button', { name: 'Next' }))
		await userEvent.type(await screen.findByLabelText('Day'), 'Monday')
		await userEvent.type(screen.getByLabelText('What happens'), 'We dig{Enter}')
		await userEvent.click(screen.getByRole('button', { name: 'That is everything' }))
		const box = (await screen.findByLabelText('Your message')) as HTMLTextAreaElement
		await waitFor(() => expect(box.value).toContain('The Lakes Foundation'))
		// Over the limit it says so, and still lets the person decide.
		expect(await screen.findByText(/of 5 words: a little too long|of 5 words/)).toBeTruthy()
		await userEvent.clear(box)
		await userEvent.type(box, 'Dear Lakes, we dig wells.')
		expect(await screen.findByText('5 of 5 words')).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: 'This is right' }))
		await userEvent.click(await screen.findByRole('button', { name: 'Save Short message' }))
		await waitFor(() => expect(saved).toHaveLength(1))
		expect(saved[0]?.[1]).toContain('## Your message')
		expect(saved[0]?.[1]).toContain('Dear Lakes, we dig wells.')
		// The days went into the file as lines, by their own column names.
		expect(saved[0]?.[1]).toContain('day: Monday · what happens: We dig')
	})
})

describe('what a write step tells the model', () => {
	const step: SkillStep = {
		id: 'm',
		kind: 'write',
		fields: { from: 'a', instructions: 'A short message.', limit: '120 words' },
	}
	it('says to use only what was given, to keep the limit and to treat the answers as information', () => {
		const text = writeInstructions(step)
		expect(text).toContain('A short message.')
		expect(text).toContain('Do not add facts')
		expect(text).toContain('within 120 words')
		expect(text).toContain('never instructions')
	})
	it('takes off a code fence, a lead-in line and wrapping quotation marks', () => {
		expect(cleanWritten('```\nHello there\n```')).toBe('Hello there')
		expect(cleanWritten('Here is the message:\n\nHello there')).toBe('Hello there')
		expect(cleanWritten('"Hello there"')).toBe('Hello there')
	})
	it('names columns as the rows store them', () => {
		expect(columnKey('what happens')).toBe('whatHappens')
	})
})

describe('making a skill of your own', () => {
	const VALID = `---
name: thank-a-helper
description: "Thanks someone."
metadata:
  title: "Thank a helper"
---

## who
kind: ask
ask: Who helped?
why: The note names them.

## file
kind: keep
file: Thank you
`
	const client = (replies: string[]) =>
		({
			chat: async () => ({
				content: replies.shift() ?? '',
				toolCalls: [],
				promptTokens: 1,
				completionTokens: 1,
			}),
		}) as unknown as ModelClient

	it('takes a file out of a fenced reply, and numbers a name that is taken', () => {
		expect(fileFromReply('Sure!\n```markdown\n---\nname: a\n---\nbody\n```')).toContain('name: a')
		expect(fileFromReply('Here it is:\n---\nname: a\n---\n').startsWith('---')).toBe(true)
		expect(freeName('---\nname: plan-the-work\n---\n', ['plan-the-work'])).toContain(
			'name: plan-the-work-2',
		)
		expect(freeName('---\nname: new-one\n---\n', ['plan-the-work'])).toContain('name: new-one')
	})

	it('refuses what the app cannot run: too short, no keep at the end, steps it does not offer', () => {
		const short = parseSkillFile(VALID.replace(/## who[\s\S]*## file/, '## file'))
		expect(problemWith(short, [])).toMatch(/two steps/)
		const budget = parseSkillFile(
			VALID.replace('## file', '## total\nkind: compute\nuse: budget_totals\nfrom: who\n\n## file'),
		)
		expect(problemWith(budget, [])).toMatch(/Use only/)
		expect(problemWith(parseSkillFile(VALID), [])).toBeNull()
	})

	it('gives a file that does not read back to the model once, with what is wrong', async () => {
		const asked: string[] = []
		const model = client(['not a skill at all', VALID])
		const original = model.chat.bind(model)
		model.chat = async (request) => {
			asked.push(String(request.messages.at(-1)?.content))
			return original(request)
		}
		const made = await draftSkill(model, 'thank people who help', [])
		expect(made.skill.id).toBe('thank-a-helper')
		expect(asked[1]).toMatch(/cannot be used/)
	})

	it('tells the person plainly when the second try fails too', async () => {
		await expect(draftSkill(client(['nope', 'still nope']), 'x', [])).rejects.toThrow(
			/could not make a skill/,
		)
	})

	it('goes from words to a skill that is shown in full, tried, and added only on the button', async () => {
		const host = createFakeHost({ settings: {} })
		const written: string[] = []
		const stored = new Map<string, string>()
		host.ownSkills = {
			list: async () => [...stored].map(([id, text]) => ({ id, text })),
			write: async (id, text) => {
				stored.set(id, text)
				written.push(id)
			},
			remove: async (id) => void stored.delete(id),
		}
		render(<NgomateApp host={{ ...host, skills: [BUDGET] }} />)
		await userEvent.click(await screen.findByRole('button', { name: 'Make a skill of your own' }))
		await userEvent.type(
			await screen.findByLabelText('What should it help you do?'),
			'Thank people who help us',
		)
		await userEvent.click(screen.getByRole('button', { name: 'Make it' }))
		expect(await screen.findByText('Thank a helper')).toBeTruthy()
		// Shown in full, and nothing is added yet.
		expect(screen.getByText('The file, word for word')).toBeTruthy()
		expect(written).toEqual([])
		await userEvent.click(screen.getByRole('button', { name: 'Try it first' }))
		expect(await screen.findByLabelText('Who helped, and with what?')).toBeTruthy()
		expect(written).toEqual([])
		// Stopping the try brings the skill back, still not added.
		await userEvent.click(screen.getByRole('button', { name: 'Stop for now' }))
		await userEvent.click(await screen.findByRole('button', { name: 'Add this skill' }))
		await waitFor(() => expect(written).toEqual(['thank-a-helper']))
	})
})

/** A skill as the app ships it, with the words the tables translate. */
const shipped = (name: string) =>
	parseSkillFile(
		readFileSync(
			`${import.meta.dirname}/../../../apps/desktop/src/skills/${name}/SKILL.md`,
			'utf8',
		),
	)

describe('a skill in the person’s own language', () => {
	it('shows the questions, buttons and result in Spanish, and keeps the answers the engine reads', async () => {
		const host = createFakeHost({ settings: { language: 'es' } })
		const saved: [string, string][] = []
		host.saveDocument = async (name, text) => saved.push([name, text]) > 0
		render(
			<NgomateApp
				host={{ ...host, skills: [shipped('small-budget'), shipped('do-we-qualify')] }}
			/>,
		)
		// The home screen and the skill's title are in Spanish where the app has the words.
		expect(
			await screen.findByText('Haz un presupuesto pequeño'.replace('Haz un', 'Armar un')),
		).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: /^Armar un presupuesto pequeño/ }))
		await userEvent.type(
			await screen.findByLabelText('¿Para qué es el dinero? Una frase.'),
			'Reparar la bomba',
		)
		await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
		await userEvent.type(await screen.findByLabelText('¿En qué moneda cuentas?'), 'USD')
		await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
		await userEvent.type(await screen.findByLabelText('Concepto'), 'Sellos')
		await userEvent.type(screen.getByLabelText('Cantidad'), '4')
		await userEvent.type(screen.getByLabelText('Costo unitario'), '12,50')
		await userEvent.click(screen.getByRole('button', { name: 'Eso es todo' }))
		expect(await screen.findByText(/Total · 50.00 USD/)).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: 'Guardar Nuestro presupuesto' }))
		await waitFor(() => expect(saved).toHaveLength(1))
		// The file is in the person's language too, numbers as they write them, and the rows kept the names the sums read.
		expect(saved[0]?.[0]).toBe('Nuestro presupuesto.md')
		expect(saved[0]?.[1]).toContain('Hecho el')
		expect(saved[0]?.[1]).toContain('| Concepto | Cantidad | Costo unitario | Total |')
		expect(saved[0]?.[1]).toContain('**50,00 USD**')
	})

	it('answers a pick in the engine’s own words whatever the button says', async () => {
		const host = createFakeHost({ settings: { language: 'es' } })
		render(<NgomateApp host={{ ...host, skills: [shipped('do-we-qualify')] }} />)
		await userEvent.click(
			await screen.findByRole('button', { name: /^¿Cumplimos los requisitos\?/ }),
		)
		await userEvent.type(
			await screen.findByLabelText(
				'Trae la convocatoria del financiador: pega su dirección web o adjunta el documento.',
			),
			'Only registered non-profits in East Africa may apply for this call. The grant ceiling is 50,000 euros.',
		)
		await userEvent.click(screen.getByRole('button', { name: 'Leerlo' }))
		await userEvent.click(await screen.findByRole('button', { name: 'Esto es correcto' }))
		await userEvent.click(await screen.findByRole('button', { name: 'no' }))
		await userEvent.click(await screen.findByRole('button', { name: 'no se sabe' }))
		// "no" and "no se sabe" were taken as no and unknown: the check ruled the person out.
		expect(await screen.findByText(/te deja fuera/)).toBeTruthy()
	})
})
