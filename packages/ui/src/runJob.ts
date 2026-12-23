import {
	type JobChange,
	type JobFile,
	type JobRun,
	type JobState,
	type MemoryStore,
	type TaskFile,
	TeamConflict,
	afterFailure,
	afterRun,
	describeChange,
	destinationNote,
	latenessNote,
	runDueAt,
} from '@ngomate/core'
import { makeId } from './format.js'
import type { AnswerNotice } from './host.js'
import { effectivePolicy, mayCallConnector, ownPolicy } from './policyCheck.js'
import { isSkillTask } from './skillTasks.js'
import { type ChatDeps, answerRequest, makeChange, newConversation } from './useChat.js'
import type { TeamTask } from './useTeam.js'
import { type Translate, english } from './words/index.js'

/**
 * Why a run did not go ahead, in English as it is recorded: a run record reads the same in every
 * language. The screen shows each one through `ui(reason)`; the sentences are named here so they are
 * found for translation.
 */
export function runReasons(ui: Translate = english) {
	return {
		teamNotOpen: ui('This job uses a team that is not open now. Open that team for it to run.'),
		skillReminderPlace: ui(
			'A reminder to do a skill goes to a note or a file of your own. Make the job again with one of those.',
		),
		noFiles: ui('This app cannot write files to a folder. Make the job again with a note.'),
		taskChanged: ui(
			'Someone in your team changed the task this job runs. Read it, then run the job again.',
		),
		teamPlace: ui(
			"A team job writes to the team's notes or a team connector. Make it again with one of those.",
		),
		noTeamNotes: ui("This job writes to the team's notes, and no team is open."),
		policyKept: ui('Your AI-use policy kept this run from going ahead.'),
		noAnswer: ui('The model gave no answer.'),
		policyKeptTeamNotes: ui(
			"Your AI-use policy keeps what this run read on this computer, and the team's notes are kept by a connector, so its result was not written there.",
		),
		policyKeptOwnWait: ui(
			'Your AI-use policy keeps what this run read on this computer, so it waits for you instead of going on its own.',
		),
		checksFoundWait: ui(
			'The checks found something in this run, so it waits for you instead of going on its own.',
		),
		tookTooLong: ui('It took longer than 30 minutes and was stopped.'),
	}
}

/** A job's runs are kept as conversations named after it, listed under the job rather than the chats. */
export const jobRunPrefix = (jobId: string) => `job-${jobId}-`

/** What the checks found, in a line each, for the top of what a job writes. Empty when they found nothing. */
export function checkLines(notice: AnswerNotice | null): string[] {
	if (!notice) return []
	const lines: string[] = []
	if (notice.stopped) lines.push(notice.stopped)
	if (notice.cutOff) lines.push('The answer reached the length limit and was cut off.')
	if (notice.knowledgeUnavailable)
		lines.push('The knowledge base did not answer, so this was written without it.')
	for (const item of notice.figureProblems ?? []) {
		lines.push(
			item.problem === 'different'
				? `${item.figure}: the material says ${item.material?.join(', ')}.`
				: `${item.figure}: not found in the material.`,
		)
	}
	if (notice.unsourcedDates.length)
		lines.push(`Dates no tool or material gave: ${notice.unsourcedDates.join(', ')}.`)
	if (notice.unsourcedLinks.length)
		lines.push(
			`Links no tool or material gave, which may not exist: ${notice.unsourcedLinks.join(', ')}.`,
		)
	return lines
}

const dayOf = (date: Date) =>
	date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

/** The note a run writes: who wrote it, what the checks found and what it wanted, then the answer. */
export function jobNote(options: {
	job: JobFile
	ranAt: Date
	answer: string
	checks: string[]
	wants: string[]
	/** Messages going on their own to the recipients fixed for the job. */
	sending?: string[]
	late: string | null
}): string {
	const { job, ranAt, answer, checks, wants, sending = [], late } = options
	return [
		`Written by NGOmate, an AI assistant, for the job "${job.title}" on ${dayOf(ranAt)}. Check it before relying on it.`,
		late ?? '',
		checks.length ? `Check these first:\n${checks.map((line) => `- ${line}`).join('\n')}` : '',
		wants.length
			? `It asked to make these changes, which wait for you in the app:\n${wants.map((line) => `- ${line}`).join('\n')}`
			: '',
		sending.length
			? `Sent on its own to the recipients fixed for this job:\n${sending.map((line) => `- ${line}`).join('\n')}`
			: '',
		'---',
		answer.trim(),
	]
		.filter(Boolean)
		.join('\n\n')
}

/** Keys a tool may name people or places to send to by. Any of them not fixed for the job stops it going alone. */
const RECIPIENT_KEYS =
	/^(to|cc|bcc|recipients?|emails?|addresses?|channels?|channel_id|chat_id|users?|user_id|phones?|numbers?|groups?|lists?|audience)$/i

/** A value as a set of recipients: lower case, split at commas, sorted, so "B, a" equals "a,b". */
const recipients = (value: unknown) =>
	(Array.isArray(value) ? value : [value])
		.flatMap((each) => String(each ?? '').split(','))
		.map((each) => each.trim().toLowerCase())
		.filter(Boolean)
		.sort()
		.join(',')

/**
 * Whether a call goes only to the recipients fixed for the job: the fixed tool, every fixed argument as
 * fixed, and no other argument naming someone to send to. Anything else waits for the person.
 */
export function sendsOnlyTo(
	request: { tool: string; args: Record<string, unknown> },
	send: { tool: string; to: Record<string, string> },
): boolean {
	if (request.tool !== send.tool) return false
	for (const [key, value] of Object.entries(send.to)) {
		if (recipients(request.args[key]) !== recipients(value)) return false
	}
	return Object.entries(request.args).every(
		([key, value]) => key in send.to || !RECIPIENT_KEYS.test(key) || !recipients(value),
	)
}

/** A run with nobody's personal notes, for a team job. */
const NO_NOTES: MemoryStore = {
	list: async () => [],
	read: async () => null,
	write: async () => {
		throw new Error('A team job does not save personal notes.')
	},
	remove: async () => {},
}

/**
 * What a team job runs with on whichever member's computer is on: none of that person's notes, and only
 * the connectors the team file suggests, so its result does not depend on who ran it, and no member's
 * own mail or files reach a note the team reads.
 */
export function forTeamRun(chat: ChatDeps, teamConnectors: string[]): ChatDeps {
	return {
		...chat,
		host: { ...chat.host, memory: NO_NOTES },
		settings: {
			...chat.settings,
			addons: chat.settings.addons.filter(
				(addon) =>
					addon.connection.kind === 'http' && teamConnectors.includes(addon.connection.url),
			),
		},
	}
}

export type JobRunDeps = {
	chat: ChatDeps
	/** The app's ready-made tasks. */
	tasks: TaskFile[]
	/** The active team's tasks, with the version each was read at. */
	teamTasks: TeamTask[]
	/** This computer's id for the active team, if one is open. */
	teamId?: string
	/** The addresses of the connectors the active team suggests: the only ones a team job uses. */
	teamConnectors?: string[]
	/** For a team job: the name of the member whose computer runs it. */
	by?: string
}

/**
 * A job for a skill: when it is due it leaves a note saying so. No model is asked and nothing is read, so
 * the AI-use policy has nothing to hold back. The skill itself is done by the person, with the app open.
 */
async function remindOfSkill(
	deps: JobRunDeps,
	job: JobFile,
	state: JobState,
	run: JobRun,
	ranAt: Date,
	dueAt: Date,
): Promise<JobState> {
	const reasons = runReasons()
	const task = deps.tasks.find((each) => each.id === job.task)
	if (!task)
		return afterFailure(
			state,
			job,
			{
				...run,
				outcome: 'failed',
				reason: `The skill "${job.task}" is not there any more. If it is gone for good, delete this job and make it again.`,
			},
			ranAt,
		)
	const destination = job.destination
	if (deps.by !== undefined || (destination.kind !== 'note' && destination.kind !== 'file'))
		return afterRun(
			state,
			job,
			{
				...run,
				outcome: 'held',
				reason: reasons.skillReminderPlace,
			},
			ranAt,
		)
	if (destination.kind === 'file' && !deps.chat.host.files)
		return afterRun(
			state,
			job,
			{
				...run,
				outcome: 'held',
				reason: reasons.noFiles,
			},
			ranAt,
		)
	const skill = task.title.replace(/^Remind me: /, '')
	const late = latenessNote(dueAt, ranAt)
	const text = [
		`It is time to do the skill "${skill}" (${dayOf(dueAt)}).`,
		job.inputs.trim() ? `Why: ${job.inputs.trim()}` : '',
		late ?? '',
		'Open Tasks, then Skills, and start it. It picks up what your earlier skills left.',
	]
		.filter(Boolean)
		.join('\n\n')
	let note = destinationNote(destination, dueAt, job.zone)
	try {
		if (destination.kind === 'file')
			note = (await deps.chat.host.files?.writeNew(destination.folder, `${note}.md`, text)) ?? note
		else await deps.chat.host.memory.write(note, text)
	} catch (err) {
		return afterFailure(
			state,
			job,
			{
				...run,
				outcome: 'failed',
				reason: `The reminder could not be written to "${note}": ${err instanceof Error ? err.message : String(err)}`,
			},
			ranAt,
		)
	}
	return afterRun(state, job, { ...run, outcome: 'done', note }, ranAt)
}

/**
 * Runs a job once and returns its state after: the next date, and this run at the top of its list.
 * Nothing is ever changed on the model's say-so: a change it asks for is refused and listed in what the
 * run writes. A run that could not write is tried again shortly, then left until the next date.
 */
export async function runJob(
	deps: JobRunDeps,
	job: JobFile,
	state: JobState,
	signal: AbortSignal,
	now: () => Date = () => new Date(),
): Promise<JobState> {
	const ranAt = now()
	const reasons = runReasons()
	// Run now, before its date: the run is for today, so {date} names today rather than the next date.
	const dueAt = runDueAt(state, ranAt)
	const run: JobRun = {
		dueAt: dueAt.toISOString(),
		ranAt: ranAt.toISOString(),
		outcome: 'done',
		seen: false,
		...(deps.by ? { by: deps.by } : {}),
	}
	const held = (reason: string, waitsFor?: JobRun['waitsFor']) =>
		afterRun(
			state,
			job,
			{ ...run, outcome: 'held', reason, ...(waitsFor ? { waitsFor } : {}) },
			ranAt,
		)
	const failed = (reason: string, conversationId?: string) =>
		afterFailure(state, job, { ...run, outcome: 'failed', reason, conversationId }, ranAt)

	// A job of this person's own that uses a team's notes or task, while another team or none is open:
	// it would write to the wrong team, or run another team's task of the same name.
	if (deps.by === undefined && job.team !== undefined && job.team !== deps.teamId)
		return held(reasons.teamNotOpen)
	if (isSkillTask(job.task)) return remindOfSkill(deps, job, state, run, ranAt, dueAt)
	const teamTask = deps.teamTasks.find((item) => item.task.id === job.task)
	const task = deps.tasks.find((each) => each.id === job.task) ?? teamTask?.task
	// Tried again rather than held: a team's tasks are read a moment after the team opens, and a date
	// passed over here would be lost.
	if (!task)
		return failed(
			`The task "${job.task}" is not there. If it is gone for good, delete this job and make it again.`,
		)
	// Anyone in the team can change a team task, so a changed one is read by the person before it runs.
	if (teamTask && !deps.tasks.some((each) => each.id === job.task)) {
		// A task whose storage gives no version cannot be told changed, so it is not held for that.
		if (teamTask.version !== null && teamTask.version !== state.taskVersion)
			return held(reasons.taskChanged, 'task')
	}
	// A team job runs on whichever member's computer is on, so its result goes where every member sees it:
	// the team's notes, or a connector tool the team suggests. Never a note or a folder on one computer.
	if (
		deps.by !== undefined &&
		job.destination.kind !== 'team-note' &&
		job.destination.kind !== 'tool'
	)
		return held(reasons.teamPlace)
	if (job.destination.kind === 'file' && !deps.chat.host.files) return held(reasons.noFiles)
	const notes = deps.chat.team?.notes
	if (job.destination.kind === 'team-note' && !notes) return held(reasons.noTeamNotes)

	const conversation = {
		...newConversation(`${jobRunPrefix(job.id)}${makeId('run')}`),
		title: `${job.title}, ${dayOf(ranAt)}`,
	}
	const changes: JobChange[] = []
	const last = state.runs.find((each) => each.outcome !== 'failed' && each.outcome !== 'held')
	const late = latenessNote(dueAt, ranAt)
	const context = [
		'This is a job that runs on a schedule. Nobody is watching it run, so do not ask questions: do what you can and say what is missing.',
		last
			? `It last ran on ${last.ranAt.slice(0, 10)}. Say what is new since then, and keep what is unchanged short.`
			: '',
	]
		.filter(Boolean)
		.join(' ')

	const chat = deps.by === undefined ? deps.chat : forTeamRun(deps.chat, deps.teamConnectors ?? [])
	const result = await answerRequest(
		chat,
		conversation,
		job.inputs,
		// Its fixed send tool is offered even when the job's words do not name it, or it could never send.
		{ task, context, feature: 'job', ...(job.send ? { offerTools: [job.send.tool] } : {}) },
		{
			signal,
			// Nobody is there to ask, so every change is refused here and waits for the person, save a message
			// to the recipients fixed for this job, which may go on its own once the result is saved.
			confirmWrite: async (request) => {
				const auto = job.send && sendsOnlyTo(request, job.send)
				changes.push({
					tool: request.tool,
					args: request.args,
					decision: 'waiting',
					...(auto ? { auto: true } : {}),
				})
				return false
			},
			// Named for the job and the day, not for the task, so its runs can be told apart.
			save: async (next) => {
				await deps.chat.host.writeConversation({ ...next, title: conversation.title })
				deps.chat.onSaved()
			},
		},
	)
	// Only a conversation that was kept: a run refused before it started has nothing to open.
	const conversationId = result.conversation.messages.length ? result.conversation.id : undefined
	// Stopped because the app closed or the team changed: not a try, so the job runs again as it was.
	if (signal.aborted) return state
	// Not a failure to try again: the AI-use policy kept it, or wanted someone to confirm.
	if (result.refused) return held(result.error ?? reasons.policyKept)
	if (!result.answer) return failed(result.error ?? reasons.noAnswer, conversationId)

	// The AI-use policy: what this run read decides whether its result and messages may leave.
	const policy = effectivePolicy(
		ownPolicy(deps.chat.settings),
		deps.chat.team?.policy,
		deps.chat.managedPolicy,
	)
	const keptHere = !mayCallConnector(policy, result.conversation.classes ?? [])
	// The team's notes kept by a connector leave this computer like any connector call; in a shared
	// folder they are team storage, which the policy does not cover.
	const leaves =
		job.destination.kind === 'tool' ||
		(job.destination.kind === 'team-note' && Boolean(deps.chat.team?.addonId))
	if (keptHere && leaves)
		return afterRun(
			state,
			job,
			{
				...run,
				outcome: 'held',
				reason:
					job.destination.kind === 'tool'
						? `Your AI-use policy keeps what this run read on this computer, so its result was not written to ${job.destination.name}. Make the job write to a note or a file.`
						: reasons.policyKeptTeamNotes,
				conversationId,
			},
			ranAt,
		)

	const checks = checkLines(result.notice)
	// A message for the fixed recipients goes on its own only when the checks found nothing: otherwise
	// the person reads the result first, as for any change.
	for (const change of changes) {
		if (change.auto && keptHere) change.held = reasons.policyKeptOwnWait
		else if (change.auto && checks.length) change.held = reasons.checksFoundWait
	}
	const sending = changes.filter((change) => change.auto && !change.held)
	const wants = changes.filter((change) => !sending.includes(change)).map(describeChange)
	const text = jobNote({
		job,
		ranAt,
		answer: result.answer,
		checks,
		wants,
		sending: sending.map(describeChange),
		late,
	})
	let note = destinationNote(job.destination, dueAt, job.zone)
	const where =
		job.destination.kind === 'file' ? 'file' : job.destination.kind === 'tool' ? 'tool' : 'note'
	try {
		const destination = job.destination
		if (destination.kind === 'note') await deps.chat.host.memory.write(note, text)
		else if (destination.kind === 'file') {
			// A new file every run, never over one there: the host adds a number to a name already taken.
			note = (await deps.chat.host.files?.writeNew(destination.folder, `${note}.md`, text)) ?? note
		} else if (destination.kind === 'tool') {
			// The one write approved when the job was made: the tool, its fixed arguments, the result in one.
			await makeChange(chat, {
				tool: destination.name,
				args: { ...destination.args, [destination.field]: text },
			})
		} else {
			try {
				await notes?.save(note, text)
			} catch (err) {
				// Someone changed the note since this computer last read it: theirs stays, this run gets its own.
				if (!(err instanceof TeamConflict)) throw err
				// No colon: no storage takes one in a name.
				note = `${note} (${ranAt.toISOString().slice(0, 16).replace('T', ' ').replace(':', '.')})`
				await notes?.save(note, text)
			}
		}
	} catch (err) {
		return failed(
			`The result could not be written to the ${where} "${note}": ${err instanceof Error ? err.message : String(err)}`,
			conversationId,
		)
	}
	// Sent only now that the result is saved: a run tried again after a failed save never sends twice.
	for (const change of sending) {
		try {
			await makeChange(chat, change)
			change.decision = 'made'
		} catch (err) {
			change.error = err instanceof Error ? err.message : String(err)
		}
	}
	const waiting = changes.some((change) => change.decision === 'waiting')
	const outcome = waiting ? 'waiting' : checks.length ? 'warnings' : 'done'
	return afterRun(
		state,
		job,
		{ ...run, outcome, conversationId, note, ...(changes.length ? { changes } : {}) },
		ranAt,
	)
}

/**
 * A recorded reason said in the person's language. A record keeps its English, so it reads the same on
 * every computer; the ones with a name or a problem in them are recognised here by their shape.
 */
export function sayReason(reason: string, ui: Translate = english): string {
	const skill =
		/^The skill "(.*)" is not there any more\. If it is gone for good, delete this job and make it again\.$/s.exec(
			reason,
		)
	if (skill)
		return ui(
			'The skill "{name}" is not there any more. If it is gone for good, delete this job and make it again.',
			{ name: skill[1] ?? '' },
		)
	const task =
		/^The task "(.*)" is not there\. If it is gone for good, delete this job and make it again\.$/s.exec(
			reason,
		)
	if (task)
		return ui(
			'The task "{name}" is not there. If it is gone for good, delete this job and make it again.',
			{ name: task[1] ?? '' },
		)
	const reminder = /^The reminder could not be written to "(.*?)": (.*)$/s.exec(reason)
	if (reminder)
		return ui('The reminder could not be written to "{name}": {problem}', {
			name: reminder[1] ?? '',
			problem: reminder[2] ?? '',
		})
	const kept =
		/^Your AI-use policy keeps what this run read on this computer, so its result was not written to (.*)\. Make the job write to a note or a file\.$/s.exec(
			reason,
		)
	if (kept)
		return ui(
			'Your AI-use policy keeps what this run read on this computer, so its result was not written to {name}. Make the job write to a note or a file.',
			{ name: kept[1] ?? '' },
		)
	const written = /^The result could not be written to the (note|file|tool) "(.*?)": (.*)$/s.exec(
		reason,
	)
	if (written)
		return ui('The result could not be written to the {where} "{name}": {problem}', {
			where: written[1] === 'file' ? ui('file') : written[1] === 'tool' ? ui('tool') : ui('note'),
			name: written[2] ?? '',
			problem: written[3] ?? '',
		})
	return ui(reason)
}
