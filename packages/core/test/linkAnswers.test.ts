import { describe, expect, it } from 'vitest'
import { answerLinks, answerTable, pagePrompt, readPageAnswer } from '../src/linkAnswers.js'
import type { LinkRun } from '../src/linkRun.js'

const text =
	'The deadline for applications is 15 March 2027. Grants range from 5,000 to 20,000 euros.'

describe('readPageAnswer', () => {
	it('marks an answer supported only when its quote is on the page', () => {
		const ok = readPageAnswer(
			'ANSWER: 15 March 2027\nQUOTE: The deadline for applications is 15 March 2027',
			text,
		)
		expect(ok.verdict).toBe('supported')
		const bad = readPageAnswer('ANSWER: 1 April\nQUOTE: The deadline is 1 April 2027', text)
		expect(bad.verdict).toBe('unsupported')
		expect(bad.answer).toBe('1 April')
	})

	it('ignores case, spacing and curly quotes when matching the quote', () => {
		const page = 'Grants range from “5,000”\n to 20,000 euros.'
		expect(
			readPageAnswer('ANSWER: up to 20,000\nQUOTE: grants range from "5,000" to 20,000 euros', page)
				.verdict,
		).toBe('supported')
	})

	it('treats an answer without a quote, or a very short one, as unsupported', () => {
		expect(readPageAnswer('ANSWER: 15 March', text).verdict).toBe('unsupported')
		expect(readPageAnswer('ANSWER: yes\nQUOTE: the', text).verdict).toBe('unsupported')
	})

	it('reads not found and unreadable replies', () => {
		expect(readPageAnswer('ANSWER: NOT FOUND\nQUOTE: -', text).verdict).toBe('not_found')
		expect(readPageAnswer('I think it is March.', text).verdict).toBe('no_answer')
	})
})

describe('pagePrompt', () => {
	it('keeps page text from closing its own fence', () => {
		const prompt = pagePrompt('When?', { url: 'https://x.org', text: 'a """ b' })
		expect(prompt.match(/"""/g)).toHaveLength(2)
	})
})

describe('answerLinks and answerTable', () => {
	const run: LinkRun = {
		skipped: 2,
		links: [
			{ url: 'https://a.org/', status: 'read', title: 'A', text },
			{ url: 'https://b.org/', status: 'failed', why: 'The page is not there any more.' },
			{ url: 'https://c.org/', status: 'read', text: 'Nothing relevant here at all.' },
		],
	}

	it('asks only the pages that were read, in order, and keeps a row for every link', async () => {
		const asked: string[] = []
		const answers = await answerLinks(run, 'When is the deadline?', async (prompt) => {
			asked.push(prompt)
			return prompt.includes('15 March')
				? 'ANSWER: 15 March 2027\nQUOTE: deadline for applications is 15 March 2027'
				: 'ANSWER: NOT FOUND\nQUOTE: -'
		})
		expect(asked).toHaveLength(2)
		expect(answers.map((a) => a.verdict ?? a.status)).toEqual(['supported', 'failed', 'not_found'])
		const table = answerTable(answers, run.skipped)
		expect(table).toContain('https://b.org/ |  |  | Failed: The page is not there any more.')
		expect(table).toContain('Found, with its source')
		expect(table).toContain('2 more links were not followed.')
	})

	it('a model failure costs one row, not the run', async () => {
		let n = 0
		const answers = await answerLinks(run, 'q', async () => {
			if (n++ === 0) throw new Error('model down')
			return 'ANSWER: NOT FOUND'
		})
		expect(answers.map((a) => a.verdict ?? a.status)).toEqual(['no_answer', 'failed', 'not_found'])
	})

	it('stops asking after an abort and still lists every link', async () => {
		const controller = new AbortController()
		const answers = await answerLinks(run, 'q', async () => 'ANSWER: NOT FOUND', {
			signal: controller.signal,
			onProgress: () => controller.abort(),
		})
		expect(answers).toHaveLength(3)
		expect(answers[2]?.verdict).toBeUndefined()
	})

	it('keeps a pipe in an answer from breaking the table', () => {
		const table = answerTable([
			{
				url: 'https://a.org/',
				status: 'read',
				verdict: 'supported',
				answer: 'a | b',
				quote: 'x\ny',
			},
		])
		expect(table).toContain('a / b')
		expect(table).toContain('"x y"')
	})
})

describe('an answer and its quote must say the same thing', () => {
	const page =
		'The fund offers grants. Applications close on 30 March 2027. Groups must be registered.'
	it('does not call an answer supported by a quote about something else', () => {
		const reply =
			'ANSWER: Non, les frais de voyage ne sont pas couverts.\nQUOTE: Applications close on 30 March 2027.'
		expect(readPageAnswer(reply, page).verdict).toBe('unsupported')
		const echoed = 'ANSWER: Are travel costs covered?\nQUOTE: Groups must be registered.'
		expect(readPageAnswer(echoed, page).verdict).toBe('unsupported')
	})
	it('still supports an answer that shares a number or a word with its quote', () => {
		const reply =
			'ANSWER: Applications close on 30 March 2027.\nQUOTE: Applications close on 30 March 2027.'
		expect(readPageAnswer(reply, page).verdict).toBe('supported')
		const short = 'ANSWER: 30 March 2027\nQUOTE: Applications close on 30 March 2027.'
		expect(readPageAnswer(short, page).verdict).toBe('supported')
	})
})
