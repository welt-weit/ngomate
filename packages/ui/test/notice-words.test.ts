import type { PolicyAction } from '@ngomate/core'
import { describe, expect, it } from 'vitest'
import type { AnswerNotice, PolicyNotice } from '../src/host.js'
import { noticeLines } from '../src/notices.js'
import { keptHereText, policyNoticeText } from '../src/policyCheck.js'
import { WELCOME_LANGUAGES, english, wordsFor } from '../src/words/index.js'

const others = WELCOME_LANGUAGES.filter((each) => each.code !== 'en')

/** Every line the checks can put under an answer. */
const everything: AnswerNotice = {
	stopped: 'Stopped because its tool calls kept failing.',
	tookOut: 2,
	knowledgeEntries: ['Guide'],
	knowledgeUnavailable: true,
	cutOff: true,
	toolsDidNotFit: ['search'],
	neverRead: ['a.pdf'],
	partlyRead: ['b.pdf'],
	fromScan: ['c.pdf'],
	pagesLeftOut: ['d.pdf'],
	earlierLeftOut: true,
	figureProblems: [
		{ figure: '40', problem: 'different', material: ['4'] },
		{ figure: '7', problem: 'missing' },
	],
	checkFigures: true,
	unsourcedDates: ['1 May'],
	unsourcedLinks: ['https://example.org'],
	policy: {
		action: 'block',
		dataClass: 'secret',
		where: ['model'],
		observed: false,
		template: 'standard',
	},
	keptHere: { model: 'Small' },
} as AnswerNotice

const policies = (['block', 'allow_with_review', 'redact', 'local_only'] as PolicyAction[]).flatMap(
	(action) =>
		(['personal', 'secret'] as const).flatMap((dataClass) =>
			([['model'], ['connector'], ['model', 'connector']] as const).flatMap((where) =>
				[true, false].map(
					(observed): PolicyNotice => ({
						action,
						dataClass,
						where: [...where],
						observed,
						template: 'strict',
						localModel: 'Small',
					}),
				),
			),
		),
)

describe('the lines under an answer, in each language', () => {
	it('keeps the English as it was written', () => {
		const lines = noticeLines(everything, english).map((line) => line.text)
		expect(lines).toContain(
			'2 details that say who someone is went out as stand-ins, and are shown here again.',
		)
		expect(lines).toContain('Looked up in the knowledge base: Guide.')
	})

	for (const language of others) {
		it(`says every check in ${language.label}, and fills every blank`, () => {
			const ui = wordsFor(language.code)
			const lines = noticeLines(everything, ui)
			const same = noticeLines(everything, english)
			expect(lines.length).toBe(same.length)
			lines.forEach((line, index) => {
				expect(line.text, same[index]?.text).not.toBe(same[index]?.text)
				expect(line.text).not.toMatch(/\{\w+\}/)
				for (const [at, item] of (line.items ?? []).entries()) {
					expect(item.text).not.toBe(same[index]?.items?.[at]?.text)
				}
			})
		})

		it(`says what the policy did, in every case, in ${language.label}`, () => {
			const ui = wordsFor(language.code)
			for (const notice of policies) {
				const text = policyNoticeText(notice, ui)
				expect(text, JSON.stringify(notice)).not.toBe(policyNoticeText(notice))
				expect(text).not.toMatch(/\{\w+\}|undefined/)
				expect(text).not.toMatch(/\b(this conversation|Under your)\b/)
			}
			expect(keptHereText({}, ui)).not.toBe(keptHereText({}))
			expect(keptHereText({ model: 'Small' }, ui)).toContain('Small')
		})
	}
})
