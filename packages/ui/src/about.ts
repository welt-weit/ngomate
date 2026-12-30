import { PROFILE_NOTE } from '@ngomate/core'
import { type Translate, english, everyWay } from './words/index.js'

export { PROFILE_NOTE }

export type AboutQuestion = {
	id: string
	/** Heading of its section in the note. */
	heading: string
	ask: string
	/** One line on what the answer is used for, so nobody answers into the dark. */
	why: string
	/** Asked once when a spoken answer was very short. */
	more: string
}

/** What a team is asked about itself, the things most used first: a small model may read only those. */
export const QUESTIONS: AboutQuestion[] = [
	{
		id: 'work',
		heading: 'Our work',
		ask: 'Tell me about your work. What do you do, and where?',
		why: 'Everything written for you starts from this.',
		more: 'Tell me a little more. Where is it, and since when?',
	},
	{
		id: 'needs',
		heading: 'What we need',
		ask: 'What do you need most right now?',
		why: 'Money, things, skills or partners: it decides what is worth looking for.',
		more: 'Tell me a little more. How much, or how many?',
	},
	{
		id: 'community',
		heading: 'Our community',
		ask: 'Who is your community, and what is life like for them? Numbers help, names are not needed.',
		why: 'Funders ask who benefits and how many.',
		more: 'About how many people are they?',
	},
	{
		id: 'projects',
		heading: 'Our projects',
		ask: 'What are you working on, and what have you already done?',
		why: 'What you have done is your best evidence.',
		more: 'What has come of it so far?',
	},
	{
		id: 'challenges',
		heading: 'What is hard',
		ask: 'What gets in your way? What takes too long, or what are you stuck on?',
		why: 'So I can help where it hurts.',
		more: 'Can you give me one example?',
	},
	{
		id: 'people',
		heading: 'Who does what',
		ask: 'Who does the work, and what can they do? It may be just you.',
		why: 'Plans and budgets depend on who can do the work.',
		more: 'How many of you are there?',
	},
	{
		id: 'partners',
		heading: 'Funders and partners',
		ask: 'Who supports you or works with you, and who have you asked?',
		why: 'So you are not sent to ask the same people twice.',
		more: 'Did they say yes, no, or not yet?',
	},
]

export type About = {
	answers: Record<string, string>
	/** What the person added to the note that no question covers. Kept as it is. */
	rest: string
}

const TITLE = 'About our work'
const TOLD = 'Told by us, last on {date}'

/** A note is read back in whichever language it was written. */
const titles = () => everyWay(TITLE).map((title) => `# ${title}`)
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const toldLines = () =>
	everyWay(TOLD).map(
		(told) => new RegExp(`^_${literal(told).replace('\\{date\\}', '(.*)')}_$`, 'm'),
	)

export function aboutText({ answers, rest }: About, today: string, t: Translate = english): string {
	const sections = QUESTIONS.flatMap((question) => {
		const answer = answers[question.id]?.trim()
		return answer ? [`## ${t(question.heading)}\n${answer}`] : []
	})
	return [`# ${t(TITLE)}\n_${t(TOLD, { date: today })}_`, ...sections, rest.trim()]
		.filter(Boolean)
		.join('\n\n')
}

/** Reads the note back, edited by hand or not, so asking again starts from what is there. */
export function readAbout(text: string): About {
	const answers: Record<string, string> = {}
	const rest: string[] = []
	const title = titles()
	const told = toldLines()
	for (const part of text.split(/^(?=## )/m)) {
		const [first = '', ...lines] = part.split('\n')
		const question = QUESTIONS.find((each) =>
			everyWay(each.heading).some((heading) => first.trim() === `## ${heading}`),
		)
		if (question && !answers[question.id]) answers[question.id] = lines.join('\n').trim()
		else {
			const kept = [first, ...lines].filter(
				(line) => !title.includes(line.trim()) && !told.some((each) => each.test(line)),
			)
			const own = kept.join('\n').trim()
			if (own) rest.push(own)
		}
	}
	return { answers, rest: rest.join('\n\n') }
}

/** The part of the note no question covers, as a part that can be left out of a file. */
export const REST = 'rest'

/** When the note says it was told, so a file never claims its facts are newer than they are. */
export function toldOn(text: string): string | null {
	for (const line of toldLines()) {
		const date = line.exec(text)?.[1]
		if (date) return date
	}
	return null
}

/** The note as a file to give to someone else, person or assistant: it says what it is and how to use it. */
export function fileText(
	{ answers, rest }: About,
	told: string | null,
	leftOut: readonly string[],
	t: Translate = english,
): string {
	const parts = QUESTIONS.flatMap((question) => {
		const answer = answers[question.id]?.trim()
		return answer && !leftOut.includes(question.id) ? [`## ${t(question.heading)}\n${answer}`] : []
	})
	const own = leftOut.includes(REST) ? '' : rest.trim()
	const header = [
		t(
			'This file is what we have said about our work, kept by us. If you are a person or an assistant helping us:',
		),
		`- ${t('Use what is here, so we do not have to explain it again.')}`,
		told
			? `- ${t('It was last told on {date}. Ask us before relying on a figure or a date that may have changed.', { date: told })}`
			: `- ${t('Ask us before relying on a figure or a date that may have changed.')}`,
		`- ${t('Do not fill in what is missing. Ask us.')}`,
		`- ${t('Some parts may have been left out on purpose.')}`,
	].join('\n')
	return `${[`# ${t(TITLE)}`, header, ...parts, own].filter(Boolean).join('\n\n')}\n`
}

/** What the page says about who they are, and what it says they need, in the order a reader wants. */
const PAGE: { heading: string; ids: string[] }[] = [
	{ heading: 'Who we are', ids: ['work', 'community', 'projects', 'people'] },
	{ heading: 'What we need', ids: ['needs', 'challenges', 'partners'] },
]

/** The two groups of the page that have something in them, each with their answers. */
export function pageParts({ answers }: About, t: Translate = english) {
	return PAGE.flatMap(({ heading, ids }) => {
		const items = QUESTIONS.filter((each) => ids.includes(each.id)).flatMap((each) => {
			const answer = answers[each.id]?.trim()
			// An item named like its group (what we need, under What we need) needs no name of its own.
			return answer
				? [{ heading: t(each.heading) === t(heading) ? '' : t(each.heading), answer }]
				: []
		})
		return items.length ? [{ heading: t(heading), items }] : []
	})
}

/**
 * One page about the work in the person's own words: who they are, then what they need. Nothing is
 * added, so nothing on it is a claim they did not make.
 */
export function onePageText(about: About, t: Translate = english): string {
	const groups = pageParts(about, t).map(
		(group) =>
			`## ${group.heading}\n\n${group.items
				.map((item) => (item.heading ? `### ${item.heading}\n${item.answer}` : item.answer))
				.join('\n\n')}`,
	)
	return `${[`# ${t('Who we are and what we need')}`, ...groups].join('\n\n')}\n`
}

const NOTHING =
	/^(no|none|nothing|nobody|nein|keine?|nichts|niemand|non|aucune?|rien|personne|ninguno|nada|nadie|não|nenhum|ninguém)(?![\p{L}])/iu

/** Too short to be of use, unless it says there is nothing to tell. */
export function isThin(answer: string): boolean {
	const words = answer.trim().split(/\s+/)
	return words.length < 6 && !NOTHING.test(answer.trim())
}

/** Things to try first, from what was told, so the person is not left facing an empty box. */
export function firstThings({ answers }: About, t: Translate = english): string[] {
	const things: [string, string][] = [
		['needs', 'Who could help us with what we need, and how do we ask them?'],
		['challenges', 'Help me think through what is hardest for us, one step at a time.'],
		['projects', 'Write a short update about what we have done.'],
		['work', 'Write a one-page description of our work.'],
	]
	return things.flatMap(([id, thing]) => (answers[id]?.trim() ? [t(thing)] : [])).slice(0, 3)
}

const DAY = 86_400_000
const FACT_DATE = /,\s*(\d{4}-\d{2}-\d{2})\)\s*$/
/** A fact taken from a document is worth looking at again after a year, the whole note after half of one. */
export const OLD_FACT_DAYS = 365
export const OLD_NOTE_DAYS = 180

export type Upkeep = {
	/** Questions nothing was told for. */
	missing: string[]
	/** Questions holding a fact from a document that is over a year old. */
	old: string[]
	/** Days since the note was last told, when that is long ago. */
	staleDays: number | null
}

const daysBetween = (from: string, to: string) => {
	const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY
	return Number.isFinite(span) ? Math.floor(span) : 0
}

/**
 * What needs a look in the note: what was never told, facts whose date is old, and a note nobody has told
 * anything for a long time. Worked out by code from the note, never guessed by the model.
 */
export function upkeepOf(text: string, today: string): Upkeep {
	const { answers } = readAbout(text)
	const missing = QUESTIONS.filter((each) => !answers[each.id]?.trim()).map((each) => each.id)
	const old = QUESTIONS.filter((each) =>
		(answers[each.id] ?? '').split('\n').some((line) => {
			const date = FACT_DATE.exec(line)?.[1]
			return date ? daysBetween(date, today) > OLD_FACT_DAYS : false
		}),
	).map((each) => each.id)
	const told = toldOn(text)
	const days = told ? daysBetween(told, today) : 0
	return { missing, old, staleDays: days > OLD_NOTE_DAYS ? days : null }
}
