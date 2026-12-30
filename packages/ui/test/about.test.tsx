// @vitest-environment jsdom
import { type ChatRequest, PROFILE_NOTE, buildMemoryContext } from '@ngomate/core'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { NgomateApp } from '../src/NgomateApp.js'
import { aboutText, onePageText, readAbout, upkeepOf } from '../src/about.js'
import { proposeFacts, readFacts, withFacts } from '../src/facts.js'
import { material } from '../src/material.js'
import { createFakeHost } from '../src/preview-host.js'
import { spokenCard } from '../src/readAloud.js'
import { addLanguage } from '../src/words/index.js'

afterEach(cleanup)

const box = () => screen.getByLabelText('Message') as HTMLTextAreaElement
const answer = async (text: string) => userEvent.type(box(), `${text}{Enter}`)

describe('getting to know the work', () => {
	it('asks one question at a time and keeps the answers only when told to', async () => {
		const host = createFakeHost()
		render(<NgomateApp host={host} />)
		await userEvent.click(await screen.findByRole('button', { name: 'Get started' }))
		await answer('We run a water project in Larem.')
		await answer('A second pump.')
		for (let left = 0; left < 5; left++) {
			await userEvent.click(screen.getByRole('button', { name: 'Skip' }))
		}
		await userEvent.click(screen.getByRole('button', { name: 'Nothing to add' }))
		const needs = (await screen.findByLabelText('What we need')) as HTMLTextAreaElement
		expect(needs.value).toBe('A second pump.')
		await userEvent.type(needs, ' And a filter.')
		expect(await host.memory.read(PROFILE_NOTE)).toBeNull()

		await userEvent.click(screen.getByRole('button', { name: 'Keep this' }))
		await waitFor(async () =>
			expect(await host.memory.read(PROFILE_NOTE)).toContain(
				'## What we need\nA second pump. And a filter.',
			),
		)
		expect(await host.memory.read(PROFILE_NOTE)).toContain('water project in Larem')
		// Nothing went to the model: these were answers, not messages.
		expect(await host.listConversations()).toEqual([])
		// The page of who they are and what they need is on the card, in their own words.
		expect(screen.getByText('Who we are')).toBeTruthy()
		expect(screen.getByText(/water project in Larem/)).toBeTruthy()
		const saved: [string, string][] = []
		host.saveDocument = async (name, text) => saved.push([name, text]) > 0
		await userEvent.click(screen.getByRole('button', { name: 'Save my page' }))
		await waitFor(() => expect(saved).toHaveLength(1))
		expect(saved[0]?.[0]).toBe('Who we are and what we need.md')
		expect(saved[0]?.[1]).toContain('## Who we are')
		expect(saved[0]?.[1]).toContain('## What we need\n\nA second pump. And a filter.')
		// One next step, and pressing it asks the assistant at once: nothing to type or send.
		await userEvent.click(screen.getByRole('button', { name: /who could help us/i }))
		expect(await screen.findByText(/Who could help us/, { selector: '.ngm-user' })).toBeTruthy()
	})

	it('starts from what is already known, and can be put off', async () => {
		const host = createFakeHost()
		await host.memory.write(PROFILE_NOTE, '## Our work\nSeeds for farmers.')
		render(<NgomateApp host={host} />)
		await userEvent.click(
			await screen.findByRole('button', { name: 'Change what I know about your work' }),
		)
		expect(box().value).toBe('Seeds for farmers.')
		cleanup()

		const fresh = createFakeHost()
		render(<NgomateApp host={fresh} />)
		await userEvent.click(await screen.findByRole('button', { name: 'Not now' }))
		await waitFor(async () => expect((await fresh.loadSettings()).aboutDismissed).toBe(true))
		expect(screen.getByRole('button', { name: 'Tell me about your work' })).toBeTruthy()
	})

	it('works out from the note what is missing, what is old and how long ago it was told', () => {
		const note = [
			'# About our work',
			'_Told by us, last on 2026-01-10_',
			'## Our work',
			'We run a water project.',
			'## Our community',
			'About 400 families. (from "Report", 2025-06-01)',
			'## What we need',
			'A second pump. (from "Plan", 2026-11-20)',
		].join('\n')
		const upkeep = upkeepOf(note, '2026-12-30')
		expect(upkeep.old).toEqual(['community'])
		expect(upkeep.missing).toEqual(['projects', 'challenges', 'people', 'partners'])
		expect(upkeep.staleDays).toBe(354)
		// Told recently and complete: nothing to look at.
		const fresh = upkeepOf(
			'# About our work\n_Told by us, last on 2026-12-20_\n## Our work\nSeeds.',
			'2026-12-30',
		)
		expect(fresh.staleDays).toBeNull()
		expect(fresh.old).toEqual([])
	})

	it('says what needs a look next to the way back to what is known', async () => {
		const host = createFakeHost()
		await host.memory.write(PROFILE_NOTE, '## Our work\nSeeds for farmers.')
		render(<NgomateApp host={host} />)
		expect(await screen.findByText(/Not told yet: .*What we need/)).toBeTruthy()
	})

	it('sends a file that says what it is, without the parts left out', async () => {
		const host = createFakeHost()
		await host.memory.write(
			PROFILE_NOTE,
			'# About our work\n_Told by us, last on 2027-01-02_\n\n## Our work\nSeeds.\n\n## What is hard\nA private worry.',
		)
		const saved: [string, string][] = []
		host.saveDocument = async (name, text) => saved.push([name, text]) > 0
		render(<NgomateApp host={host} />)
		await userEvent.click(await screen.findByRole('button', { name: 'Send my file' }))
		await userEvent.click(screen.getByRole('checkbox', { name: 'What is hard' }))
		const shown = (screen.getByLabelText('What the file will say') as HTMLTextAreaElement).value
		expect(shown).not.toContain('A private worry')
		await userEvent.click(screen.getByRole('button', { name: 'Save a copy' }))

		expect(saved).toEqual([['About our work.md', shown]])
		expect(shown).toContain('last told on 2027-01-02')
		expect(shown).toContain('Do not fill in what is missing')
		expect(shown).toContain('## Our work\nSeeds.')
		// Leaving a part out of the file takes nothing from the note.
		expect(await host.memory.read(PROFILE_NOTE)).toContain('A private worry')
	})

	it('keeps pasted text and linked pages as notes, only once told to', async () => {
		const host = createFakeHost()
		host.fetchText = async () =>
			'<html><head><title>Larem Water</title><script>track()</script></head><body><nav>Menu</nav><p>We keep two pumps running.</p></body></html>'
		render(<NgomateApp host={host} />)
		await userEvent.click(await screen.findByRole('button', { name: 'Add files or links' }))
		await answer('Minutes: the well was dry in March.')
		await answer('www.example.org/about')
		expect(await screen.findByText('Larem Water')).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: 'Done' }))
		await screen.findByRole('button', { name: 'Keep this' })
		expect(await host.memory.read('from-larem-water')).toBeNull()

		await userEvent.click(screen.getByRole('button', { name: 'Keep this' }))
		await waitFor(async () => expect(await host.memory.read(PROFILE_NOTE)).not.toBeNull())
		const page = await host.memory.read('from-larem-water')
		expect(page).toContain('We keep two pumps running.')
		expect(page).toContain('from https://www.example.org/about')
		expect(page).not.toContain('track()')
		expect(page).not.toContain('Menu')
		expect((await host.memory.list()).length).toBeGreaterThanOrEqual(3)
	})

	it('takes an attached file, but not one the policy rates above notes', async () => {
		for (const documents of ['internal', 'confidential'] as const) {
			const host = createFakeHost()
			const settings = await host.loadSettings()
			await host.saveSettings({ ...settings, labels: { documents, notes: 'internal' } })
			render(<NgomateApp host={host} />)
			await userEvent.click(await screen.findByRole('button', { name: 'Add files or links' }))
			await userEvent.click(screen.getByRole('button', { name: 'Attach document' }))
			if (documents === 'internal') {
				expect(await screen.findByRole('button', { name: 'Remove field-notes' })).toBeTruthy()
			} else {
				expect(await screen.findByText(/more sensitive than a note/)).toBeTruthy()
				expect(screen.queryByRole('button', { name: 'Remove field-notes' })).toBeNull()
			}
			cleanup()
		}
	})

	it('keeps the person’s own sentences, never the model’s words', () => {
		const item = material(
			'Report',
			'We run 2 pumps in Larem. We do not have money for spare parts.\nA church gave 1.500 bricks.',
			'pasted',
		)
		const facts = readFacts(
			[
				'work | We run 2 pumps in Larem.',
				'needs | have money for spare parts',
				'- **partners**: A church gave 1.500 bricks.',
				'projects | 9 pumps run in Larem.',
				'gossip | We run 2 pumps in Larem.',
			].join('\n'),
			item,
		)
		expect(facts.map((fact) => [fact.part, fact.text])).toEqual([
			['work', 'We run 2 pumps in Larem.'],
			// The whole sentence, so the "not" the model left out is still there.
			['needs', 'We do not have money for spare parts.'],
			['partners', 'A church gave 1.500 bricks.'],
		])

		const about = withFacts(
			{ answers: { work: 'A school.' }, rest: '' },
			facts.slice(0, 1),
			'2027-01-02',
		)
		expect(about.answers).toEqual({
			work: 'A school.\nWe run 2 pumps in Larem. (from "Report", 2027-01-02)',
		})
	})

	it('gives the model a long text in pieces', async () => {
		const asked: string[] = []
		const client = {
			chat: async ({ messages }: ChatRequest) => {
				asked.push(String(messages[1]?.content))
				return { content: 'NONE', toolCalls: [], promptTokens: null, completionTokens: null }
			},
		}
		await proposeFacts(client, material('Long', 'The roof leaks. '.repeat(300), 'pasted'))
		expect(asked.length).toBeGreaterThan(2)
		expect(Math.max(...asked.map((piece) => piece.length))).toBeLessThanOrEqual(2_000 + 300)
	})

	it('talks: shows what it heard, waits for a yes, and asks once more when it is short', async () => {
		const host = createFakeHost({
			voice: { heard: 'Water pumps.', installed: ['whisper-base-q5'] },
		})
		render(<NgomateApp host={host} />)
		await userEvent.click(await screen.findByRole('button', { name: 'Talk with me' }))
		const speak = async () => {
			await userEvent.click(screen.getByRole('button', { name: 'Speak your answer' }))
			await userEvent.click(await screen.findByRole('button', { name: 'I am done speaking' }))
			await screen.findByText('Is that right?')
		}
		await speak()
		// Heard, but not yet an answer, and not typed into the message box.
		expect(box().value).toBe('')
		await userEvent.click(screen.getByRole('button', { name: 'No, again' }))
		expect(screen.queryByText('Is that right?')).toBeNull()
		await speak()
		await userEvent.click(screen.getByRole('button', { name: 'Yes' }))
		expect(screen.getByText(/Where is it, and since when/)).toBeTruthy()
		await speak()
		await userEvent.click(screen.getByRole('button', { name: 'Yes' }))
		expect(screen.getByText('Question 2 of 7')).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: 'Back' }))
		expect(box().value).toBe('Water pumps. Water pumps.')
	})

	it('speaks the language the person presses on the first screen', async () => {
		const host = createFakeHost()
		render(<NgomateApp host={host} />)
		await userEvent.selectOptions(
			await screen.findByRole('combobox', { name: 'Your language' }),
			'fr',
		)
		expect(await screen.findByText('Parlez-moi de votre travail')).toBeTruthy()
		expect((await host.loadSettings()).language).toBe('fr')
		await userEvent.click(screen.getByRole('button', { name: 'Commencer' }))
		expect(screen.getByText('Question 1 sur 7')).toBeTruthy()
		await userEvent.type(box(), 'Nous creusons des puits.{Enter}')
		for (let left = 0; left < 6; left++) {
			await userEvent.click(screen.getByRole('button', { name: 'Passer' }))
		}
		await userEvent.click(screen.getByRole('button', { name: 'Rien à ajouter' }))
		await userEvent.click(await screen.findByRole('button', { name: 'Garder' }))
		await screen.findByText('Merci. Voici votre travail sur une page.')
		expect(await host.memory.read(PROFILE_NOTE)).toContain(
			'## Notre travail\nNous creusons des puits.',
		)
	})

	it('asks for the voice model on the card, with a button and no window', async () => {
		const host = createFakeHost({ voice: { heard: 'Water pumps.' } })
		render(<NgomateApp host={host} />)
		await userEvent.click(await screen.findByRole('button', { name: 'Talk with me' }))
		await userEvent.click(screen.getByRole('button', { name: 'Speak your answer' }))
		const get = await screen.findByRole('button', { name: /^Download / })
		expect(screen.queryByRole('dialog')).toBeNull()
		await userEvent.click(get)
		await userEvent.click(await screen.findByRole('button', { name: 'Speak your answer' }))
		await userEvent.click(await screen.findByRole('button', { name: 'I am done speaking' }))
		expect(await screen.findByText('Is that right?')).toBeTruthy()
	})

	it('reads a card out with what can be pressed', () => {
		const card = document.createElement('section')
		card.innerHTML =
			'<button data-listen>x</button><h3>Who does the work?</h3><p>Say it.</p><button>Skip</button><button disabled>Done</button>'
		expect(spokenCard(card)).toBe('Who does the work?\nSay it.\nYou can press: Skip.')
	})

	it('keeps what a person wrote into the note themselves', () => {
		const note = aboutText(
			{ answers: { work: 'Seeds.' }, rest: '## Our history\nSince 2019.' },
			'2027-01-02',
		)
		expect(readAbout(note)).toEqual({
			answers: { work: 'Seeds.' },
			rest: '## Our history\nSince 2019.',
		})
		expect(aboutText(readAbout(note), '2027-01-02')).toBe(note)
	})

	it('gives every conversation the profile, cut to fit, before newer notes', async () => {
		const notes = new Map([
			[PROFILE_NOTE, `## Our work\n${'water '.repeat(200)}`],
			['newer', 'x'.repeat(300)],
		])
		const context = await buildMemoryContext(
			{
				list: async () =>
					[...notes].map(([name, text]) => ({
						name,
						chars: text.length,
						updatedAt: name === 'newer' ? '2027-02-01' : '2027-01-01',
					})),
				read: async (name) => notes.get(name) ?? null,
				write: async () => {},
				remove: async () => {},
			},
			500,
		)
		expect(context).toContain(`## ${PROFILE_NOTE}\n## Our work`)
		expect(context.length).toBeLessThanOrEqual(500)
	})
})

describe('the one page', () => {
	it('puts who they are before what they need, in their own words, and nothing else', () => {
		const text = onePageText({
			answers: { needs: 'A pump.', work: 'We dig wells.', partners: '', projects: 'Three wells.' },
			rest: 'Not on the page.',
		})
		expect(text).toBe(
			`${[
				'# Who we are and what we need',
				'## Who we are\n\n### Our work\nWe dig wells.\n\n### Our projects\nThree wells.',
				'## What we need\n\nA pump.',
			].join('\n\n')}\n`,
		)
	})
})

describe('the direction of the screen', () => {
	it('turns round for a language written from right to left, and leaves it to the page otherwise', async () => {
		addLanguage({ code: 'qab', label: 'Made up', dir: 'rtl' }, {})
		const host = createFakeHost({ settings: { language: 'qab' } })
		const { container } = render(<NgomateApp host={host} />)
		await screen.findByRole('combobox', { name: 'Your language' })
		expect(container.querySelector('.ngm-app')?.getAttribute('dir')).toBe('rtl')
		await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Your language' }), 'de')
		await waitFor(() =>
			expect(container.querySelector('.ngm-app')?.hasAttribute('dir')).toBe(false),
		)
	})
})
