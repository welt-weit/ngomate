import type { AnswerNotice } from './host.js'
import { keptHereText, policyNoticeText } from './policyCheck.js'
import { type Translate, english } from './words/index.js'

export type NoticeLine = {
	text: string
	/** About the AI-use policy, shown apart from the checks. */
	policy?: boolean
	/** A list under the line: each name, and what follows it. */
	items?: { name: string; text: string }[]
}

/**
 * What the checks have to say about an answer, in words. One list for the screen and for an exported
 * file, so a warning cannot be worded two ways or get lost on the way out.
 */
export function noticeLines(notice: AnswerNotice, ui: Translate = english): NoticeLine[] {
	const lines: NoticeLine[] = []
	const say = (text: string) => lines.push({ text })
	const join = (names: string[]) => names.join(', ')
	if (notice.policy) lines.push({ text: policyNoticeText(notice.policy, ui), policy: true })
	if (notice.keptHere) lines.push({ text: keptHereText(notice.keptHere, ui), policy: true })
	if ((notice.tookOut ?? 0) > 0) {
		lines.push({
			text:
				notice.tookOut === 1
					? ui(
							'One detail that says who someone is went out as a stand-in, and is shown here again.',
						)
					: ui(
							'{count} details that say who someone is went out as stand-ins, and are shown here again.',
							{ count: notice.tookOut ?? 0 },
						),
			policy: true,
		})
	}
	if (notice.stopped) say(ui(notice.stopped))
	if (notice.knowledgeEntries?.length) {
		say(ui('Looked up in the knowledge base: {names}.', { names: join(notice.knowledgeEntries) }))
	}
	if (notice.knowledgeUnavailable) {
		say(ui('The knowledge base did not answer, so this was written without it.'))
	}
	if (notice.cutOff) {
		say(ui('This answer reached the length limit and was cut off. Ask it to continue.'))
	}
	if (notice.toolsDidNotFit?.length) {
		say(
			ui(
				'There was no room to offer these tools with this message: {names}. Turning off others under Connectors makes room.',
				{ names: join(notice.toolsDidNotFit) },
			),
		)
	}
	if (notice.neverRead?.length) {
		say(
			ui('{names} is too long to read to the end, so its last part was not searched at all.', {
				names: join(notice.neverRead),
			}),
		)
	}
	if (notice.partlyRead?.length) {
		say(
			ui(
				'Read only part of {names}, the part closest to your request. If something seems missing, ask about it directly.',
				{ names: join(notice.partlyRead) },
			),
		)
	}
	if (notice.fromScan?.length) {
		say(
			ui('Read from a scan, so check names and figures against the original: {names}.', {
				names: join(notice.fromScan),
			}),
		)
	}
	if (notice.pagesLeftOut?.length) {
		say(
			ui(
				'Some pages of {names} could not be read, so what is on them is missing from this answer.',
				{ names: join(notice.pagesLeftOut) },
			),
		)
	}
	if (notice.earlierLeftOut) {
		say(
			ui(
				'This conversation is too long for the model to hold, so it did not see the earliest part.',
			),
		)
	}
	if (notice.figureProblems?.length) {
		lines.push({
			text: ui('Check these figures against your material:'),
			items: notice.figureProblems.map((item) => ({
				name: item.figure,
				text:
					item.problem === 'different'
						? ui(': your material says {values}', { values: join(item.material ?? []) })
						: ui(': not found in your material'),
			})),
		})
	}
	if (notice.checkFigures) {
		say(
			notice.figureProblems?.length
				? ui('Also check every name and figure against your material. The model can mix them up.')
				: ui('Check every name and figure against your material. The model can mix them up.'),
		)
	}
	if (notice.unsourcedDates.length) {
		say(
			ui("Not found in your material or in any tool's result, so check them: {names}", {
				names: join(notice.unsourcedDates),
			}),
		)
	}
	if (notice.unsourcedLinks.length) {
		say(
			ui('These links did not come from your material or any tool, and may not exist: {names}', {
				names: join(notice.unsourcedLinks),
			}),
		)
	}
	return lines
}

/** Whether the checks found anything to say about an answer: an empty notice is not drawn at all. */
export function noticeSaysSomething(notice: AnswerNotice): boolean {
	return noticeLines(notice).length > 0
}
