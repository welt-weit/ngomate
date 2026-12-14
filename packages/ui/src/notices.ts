import type { AnswerNotice } from './host.js'
import { keptHereText, policyNoticeText } from './policyCheck.js'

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
export function noticeLines(notice: AnswerNotice): NoticeLine[] {
	const lines: NoticeLine[] = []
	const say = (text: string) => lines.push({ text })
	if (notice.policy) lines.push({ text: policyNoticeText(notice.policy), policy: true })
	if (notice.keptHere) lines.push({ text: keptHereText(notice.keptHere), policy: true })
	if ((notice.tookOut ?? 0) > 0) {
		lines.push({
			text:
				notice.tookOut === 1
					? 'One detail that says who someone is went out as a stand-in, and is shown here again.'
					: `${notice.tookOut} details that say who someone is went out as stand-ins, and are shown here again.`,
			policy: true,
		})
	}
	if (notice.stopped) say(notice.stopped)
	if (notice.knowledgeEntries?.length) {
		say(`Looked up in the knowledge base: ${notice.knowledgeEntries.join(', ')}.`)
	}
	if (notice.knowledgeUnavailable) {
		say('The knowledge base did not answer, so this was written without it.')
	}
	if (notice.cutOff) {
		say('This answer reached the length limit and was cut off. Ask it to continue.')
	}
	if (notice.toolsDidNotFit?.length) {
		say(
			`There was no room to offer these tools with this message: ${notice.toolsDidNotFit.join(', ')}. Turning off others under Connectors makes room.`,
		)
	}
	if (notice.neverRead?.length) {
		say(
			`${notice.neverRead.join(', ')} is too long to read to the end, so its last part was not searched at all.`,
		)
	}
	if (notice.partlyRead?.length) {
		say(
			`Read only part of ${notice.partlyRead.join(', ')}, the part closest to your request. If something seems missing, ask about it directly.`,
		)
	}
	if (notice.fromScan?.length) {
		say(
			`Read from a scan, so check names and figures against the original: ${notice.fromScan.join(', ')}.`,
		)
	}
	if (notice.pagesLeftOut?.length) {
		say(
			`Some pages of ${notice.pagesLeftOut.join(', ')} could not be read, so what is on them is missing from this answer.`,
		)
	}
	if (notice.earlierLeftOut) {
		say('This conversation is too long for the model to hold, so it did not see the earliest part.')
	}
	if (notice.figureProblems?.length) {
		lines.push({
			text: 'Check these figures against your material:',
			items: notice.figureProblems.map((item) => ({
				name: item.figure,
				text:
					item.problem === 'different'
						? `: your material says ${item.material?.join(', ')}`
						: ': not found in your material',
			})),
		})
	}
	if (notice.checkFigures) {
		say(
			`${notice.figureProblems?.length ? 'Also check' : 'Check'} every name and figure against your material. The model can mix them up.`,
		)
	}
	if (notice.unsourcedDates.length) {
		say(
			`Not found in your material or in any tool's result, so check them: ${notice.unsourcedDates.join(', ')}`,
		)
	}
	if (notice.unsourcedLinks.length) {
		say(
			`These links did not come from your material or any tool, and may not exist: ${notice.unsourcedLinks.join(', ')}`,
		)
	}
	return lines
}

/** Whether the checks found anything to say about an answer: an empty notice is not drawn at all. */
export function noticeSaysSomething(notice: AnswerNotice): boolean {
	return noticeLines(notice).length > 0
}
