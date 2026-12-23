import {
	type JobFile,
	type JobOutcome,
	type JobRun,
	describeChange,
	describeSchedule,
} from '@ngomate/core'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { RowActions } from './ActionMenu.js'
import { startConversationDrag } from './TabBar.js'
import type { ExportFormat } from './export.js'
import { ICONS, Icon } from './icons.js'
import { usePrimitives } from './primitives.js'
import { sayReason } from './runJob.js'
import type { ListedJob } from './useJobs.js'
import { useUi } from './words/context.js'
import { type Translate, english } from './words/index.js'

export type WorkGroup = 'chats' | 'tasks' | 'jobs'

/** What Find turned up in the full text: conversations by id, and notes by name. */
export type FoundText = { chats: string[]; notes: { name: string; team: boolean }[] }

/** One ready-made task as the panel lists it. */
export type WorkTask = {
	key: string
	label: ReactNode
	text: string
	title?: string
	run: () => void
	/** Change, copy, delete and the like, beside the task. */
	actions?: { label: string; onClick: () => void; ai?: boolean }[]
}

/** A chat making a task or job that is not saved yet, listed with them so it can be found again. */
export type WorkDraft = { id: string; title: string; kind: 'task' | 'job' }

type Conversation = { id: string; title: string; updatedAt: string }

/** What the Jobs list needs, and what it can ask for. */
export type WorkJobs = {
	list: ListedJob[]
	/** The jobs have been read once: before that, no run can be told from a chat. */
	loaded: boolean
	running: string | null
	/** Why the last thing asked of the jobs did not happen. */
	problem: string | null
	onNew: () => void
	onRun: (id: string) => void
	onPause: (id: string, paused: boolean) => void
	/** Changes the job in the form. */
	onEdit: (id: string) => void
	/** Changes the job in words, in the chat it was made in. */
	onChangeInWords: (id: string) => void
	onDelete: (id: string) => void
	onOpenRun: (id: string, conversationId: string) => void
	/** A held run whose team task changed: the person reads the task before it runs again. */
	onReadTask: (id: string) => void
	/** Makes or declines a change a run asked for. */
	onDecide: (id: string, ranAt: string, index: number, allow: boolean) => void
}

/** What a run came to, in words: one waiting on another member says whose decision it is. */
function outcomeLabel(run: JobRun, decidable: boolean, ui: Translate = english): string {
	const outcome = outcomeOf(run)
	return outcome === 'waiting' && !decidable
		? ui('Waiting for {name}', { name: run.by ?? ui('another member') })
		: outcomeWords(outcome, ui)
}

/** What a run came to, now: a run whose changes were all decided no longer waits. */
function outcomeOf(run: JobRun): JobOutcome {
	if (run.outcome === 'waiting' && !run.changes?.some((change) => change.decision === 'waiting'))
		return 'done'
	return run.outcome
}

const outcomeWords = (outcome: JobOutcome, ui: Translate): string =>
	({
		done: ui('Done'),
		warnings: ui('Check it'),
		waiting: ui('Needs you'),
		held: ui('On hold'),
		failed: ui('Failed'),
	})[outcome]

const shortTime = (iso: string) =>
	new Date(iso).toLocaleString(undefined, {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
	})

/** A team job made in another time zone says so; in this computer's own zone it says nothing. */
const zoneNote = (zone: string | undefined, ui: Translate = english) =>
	zone && zone !== Intl.DateTimeFormat().resolvedOptions().timeZone
		? ` ${ui('({zone} time)', { zone })}`
		: ''

/** A run's time, short enough for the panel's width. */
const runTime = (iso: string) =>
	new Date(iso).toLocaleString(undefined, {
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit',
	})

/** A job's run is kept as the conversation `job-<id>-run-<time>-<random>`: the id, or null for a chat. */
export function jobOfRun(conversationId: string): string | null {
	return conversationId.match(/^job-(.+)-run-[a-z0-9]+-[a-z0-9]+$/)?.[1] ?? null
}

/** Where a run's result went, for the run's tooltip. */
function writtenTo(job: JobFile, name: string, team: boolean, ui: Translate = english): string {
	const kind = job.destination.kind
	return kind === 'file'
		? ui('Written to the file {name}', { name })
		: kind === 'tool'
			? ui('Sent to {name}', { name: job.destination.name })
			: team || kind === 'team-note'
				? ui('Written to the team note {name}', { name })
				: ui('Written to the note {name}', { name })
}

/**
 * Where a job's result goes and what it sends on its own, when that is more than a note: said under the
 * job, so nobody has to open it to know a job sends to people.
 */
function whereItGoes(job: JobFile, ui: Translate = english): string {
	const destination = job.destination
	const goes =
		destination.kind === 'file'
			? ui('Writes a new file each run to {folder}.', { folder: destination.folder })
			: destination.kind === 'tool'
				? ui('Writes its result with {name}.', { name: destination.name })
				: ''
	const sends = job.send
		? ` ${ui('Sends on its own with {tool} to {to}.', { tool: job.send.tool, to: Object.values(job.send.to).join(', ') })}`
		: ''
	return `${goes}${sends}`.trim()
}

/** A sentence that ends in a full stop, whatever it was given. */
const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)

/** Runs shown under a job. Older ones stay in its file and in Find. */
const RUNS_SHOWN = 5

const GROUPS: { id: WorkGroup; label: string }[] = [
	{ id: 'chats', label: 'Chats' },
	{ id: 'tasks', label: 'Tasks' },
	{ id: 'jobs', label: 'Jobs' },
]

/** The group tabs and day headings are English keys in `byDay` and GROUPS, said here as literals so each is found. */
const groupWords = (id: WorkGroup, ui: Translate) =>
	id === 'chats' ? ui('Chats') : id === 'tasks' ? ui('Tasks') : ui('Jobs')
const dayWords = (label: string, ui: Translate) =>
	label === 'Today'
		? ui('Today')
		: label === 'Yesterday'
			? ui('Yesterday')
			: label === 'Last 7 days'
				? ui('Last 7 days')
				: ui('Earlier')

/** Today, Yesterday, the last seven days, then everything before. */
export function byDay(
	conversations: Conversation[],
	now = new Date(),
): { label: string; items: Conversation[] }[] {
	const startOf = (days: number) => {
		const day = new Date(now)
		day.setHours(0, 0, 0, 0)
		day.setDate(day.getDate() - days)
		return day.getTime()
	}
	const bounds = [
		{ label: 'Today', from: startOf(0) },
		{ label: 'Yesterday', from: startOf(1) },
		{ label: 'Last 7 days', from: startOf(7) },
		{ label: 'Earlier', from: Number.NEGATIVE_INFINITY },
	]
	const groups = bounds.map((bound) => ({ label: bound.label, items: [] as Conversation[] }))
	for (const conversation of conversations) {
		const at = Date.parse(conversation.updatedAt)
		const index = bounds.findIndex((bound) => (Number.isNaN(at) ? false : at >= bound.from))
		groups[index === -1 ? groups.length - 1 : index]?.items.push(conversation)
	}
	return groups.filter((group) => group.items.length)
}

/** Every word of the query somewhere in the texts, in any case. */
export function matches(query: string, ...texts: string[]): boolean {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean)
	const haystack = texts.join(' ').toLowerCase()
	return words.every((word) => haystack.includes(word))
}

/**
 * The work: every conversation, the ready-made tasks and, later, jobs that run on a schedule, with one
 * field to find any of them. Beside the conversation, on the right, apart from what is set up once.
 */
export function WorkPanel({
	conversations,
	shownId,
	pinned,
	taskGroups,
	group,
	onGroup,
	collapsed,
	onToggle,
	canSplit,
	onOpen,
	onTogglePin,
	onDelete,
	onExport,
	exportWord,
	onFind,
	findIn,
	onOpenNotes,
	findRequest,
	jobs,
	drafts = [],
	onNewTask,
}: {
	conversations: Conversation[]
	shownId: string | null
	pinned: string[]
	taskGroups: { title: string; tasks: WorkTask[] }[]
	group: WorkGroup
	onGroup: (group: WorkGroup) => void
	collapsed: boolean
	onToggle: () => void
	canSplit: boolean
	onOpen: (id: string, beside?: boolean) => void
	onTogglePin: (id: string) => void
	onDelete: (id: string) => void
	onExport: (id: string, format: ExportFormat) => void
	/** Whether the host can save a Word file, beside Markdown. */
	exportWord: boolean
	/** Opens the panel if folded and puts the typing in its field, as ⌘K does. */
	onFind: () => void
	/** Searches what the conversations and notes say, beyond their titles. */
	findIn: (query: string) => Promise<FoundText>
	onOpenNotes: () => void
	/** Counts up each time the person asks to find something, from anywhere. */
	findRequest: number
	/** Left out when the host keeps no jobs. */
	jobs?: WorkJobs
	drafts?: WorkDraft[]
	/** Left out when the host keeps no tasks of the person's own. */
	onNewTask?: () => void
}) {
	const ui = useUi()
	const { Button, Input } = usePrimitives()
	const [query, setQuery] = useState('')
	const [found, setFound] = useState<{ query: string; text: FoundText } | null>(null)
	const finding = query.trim()
	// Typing settles first: each search reads the conversations and notes it has not read yet.
	useEffect(() => {
		if (!finding) return
		let current = true
		const timer = setTimeout(() => {
			findIn(finding).then(
				(text) => {
					if (current) setFound({ query: finding, text })
				},
				() => {},
			)
		}, 200)
		return () => {
			current = false
			clearTimeout(timer)
		}
	}, [finding, findIn])
	const field = useRef<HTMLDivElement>(null)
	// Each request once: opening the panel again later must not take the typing.
	const handled = useRef(0)
	useEffect(() => {
		if (findRequest > handled.current && !collapsed) {
			handled.current = findRequest
			field.current?.querySelector('input')?.focus()
		}
	}, [findRequest, collapsed])

	const iconButton = (label: string, path: string, onClick: () => void) => (
		<Button
			variant="quiet"
			className="ngm-icon-button"
			aria-label={label}
			title={label}
			onClick={onClick}
		>
			<Icon path={path} />
		</Button>
	)

	if (collapsed) {
		return (
			<aside className="ngm-work ngm-work-collapsed" aria-label={ui('Your work')}>
				{iconButton(ui('Show your work'), ICONS.panelRight, onToggle)}
				{iconButton(ui('Find (⌘K)'), ICONS.search, onFind)}
			</aside>
		)
	}

	const chatRow = (conversation: Conversation) => {
		const isPinned = pinned.includes(conversation.id)
		return (
			<div
				className="ngm-side-item"
				key={conversation.id}
				draggable
				title={ui('Drag onto a tab bar to open it there')}
				onDragStart={(event) => startConversationDrag(event, conversation.id)}
			>
				<Button
					variant="nav"
					active={conversation.id === shownId}
					onClick={() => onOpen(conversation.id)}
				>
					{conversation.title}
				</Button>
				<RowActions
					label={ui('Actions for {name}', { name: conversation.title })}
					items={[
						{
							label: isPinned ? ui('Unpin') : ui('Pin'),
							onSelect: () => onTogglePin(conversation.id),
						},
						{
							label: ui('Open side by side'),
							disabled: !canSplit,
							onSelect: () => onOpen(conversation.id, true),
						},
						...(exportWord
							? [{ label: ui('Save as Word'), onSelect: () => onExport(conversation.id, 'word') }]
							: []),
						{
							label: ui('Save as Markdown'),
							onSelect: () => onExport(conversation.id, 'markdown'),
						},
						{ label: ui('Delete'), onSelect: () => onDelete(conversation.id) },
					]}
				/>
			</div>
		)
	}

	const taskRow = (task: WorkTask) =>
		task.actions?.length ? (
			<div className="ngm-side-item" key={task.key}>
				<Button variant="nav" title={task.title} onClick={task.run}>
					{task.label}
				</Button>
				<RowActions
					label={ui('Actions for {name}', { name: task.text })}
					items={task.actions.map((action) => ({
						label: action.label,
						onSelect: action.onClick,
						ai: action.ai,
					}))}
				/>
			</div>
		) : (
			<Button variant="nav" key={task.key} title={task.title} onClick={task.run}>
				{task.label}
			</Button>
		)

	/** Chats making something not saved yet, at the top of its list, so they are not lost. */
	const draftRows = (kind: WorkDraft['kind']) => {
		const mine = drafts.filter((draft) => draft.kind === kind)
		return mine.length
			? section(
					ui('Being made'),
					mine.map((draft) => (
						<Button
							variant="nav"
							key={draft.id}
							active={draft.id === shownId}
							title={ui('Open the chat where it is being made')}
							onClick={() => onOpen(draft.id)}
						>
							{draft.title}
							<span className="ngm-muted"> · {ui('draft')}</span>
						</Button>
					)),
					`drafts-${kind}`,
				)
			: null
	}

	const section = (title: string, children: ReactNode, key = title) => (
		<section className="ngm-side-section" key={key}>
			<h3 className="ngm-side-title">{title}</h3>
			{children}
		</section>
	)

	const jobSection = (item: ListedJob, jobs: WorkJobs) => {
		const { job, state } = item
		const title = job?.title ?? item.id
		// A team job's run is kept as a conversation only on the computer that ran it; elsewhere its
		// result is the team note it wrote.
		const here = (run: JobRun) =>
			Boolean(run.conversationId) &&
			conversations.some((conversation) => conversation.id === run.conversationId)
		const latest = state?.runs.find(here)
		const latestNote = state?.runs.find((run) => run.note)
		// The rule the runner itself goes by, so the list never says one is running that would be taken over.
		const claimedBy = item.claimedBy
		// This person's own runs are decided anywhere; a team run's change only where it ran, through that
		// computer's connectors.
		const decidable = (run: JobRun) => !item.team || here(run)
		const name = item.team ? ui('{title} (team)', { title }) : title
		const status = !job
			? ui("This job's file cannot be used: {problem} Delete it to remove it.", {
					problem: sentence(item.problem ?? ''),
				})
			: jobs.running === item.key
				? ui('Running now…')
				: claimedBy
					? ui("Running on {name}'s computer…", { name: claimedBy })
					: state?.paused
						? ui('Paused. {schedule}.', { schedule: describeSchedule(job.schedule, ui) })
						: state?.problem
							? ui('Could not run: {problem} Tries again {time}.', {
									problem: sentence(state.problem),
									time: shortTime(state.nextDue),
								})
							: ui('{schedule}. Next: {time}.', {
									schedule: `${describeSchedule(job.schedule, ui)}${zoneNote(job.zone, ui)}`,
									time: state ? shortTime(state.nextDue) : ui('not known'),
								})
		const held = state?.runs[0]?.outcome === 'held' ? state.runs[0] : null
		const by = (run: JobRun) => (item.team && run.by ? ` · ${run.by}` : '')
		return (
			<section className="ngm-side-section" key={item.key} aria-label={name}>
				<div className="ngm-side-item">
					<Button
						variant="nav"
						// Opens what it made. Starting a run is Run now's alone, so a click on a name never asks
						// the model anything.
						title={
							latest
								? ui('Open its latest result')
								: latestNote
									? ui('Open the notes it writes')
									: ui('No result yet')
						}
						disabled={!latest && !latestNote}
						onClick={() =>
							latest?.conversationId
								? jobs.onOpenRun(item.key, latest.conversationId)
								: onOpenNotes()
						}
					>
						<strong>{title}</strong>
						{item.team && <span className="ngm-muted"> · {ui('team')}</span>}
					</Button>
					<RowActions
						label={ui('Actions for {name}', { name })}
						items={[
							// The assistant's route first: in NGOmate it is always the preferred one.
							...(job
								? [
										{
											label: ui('Change in chat'),
											ai: true,
											onSelect: () => jobs.onChangeInWords(item.key),
										},
									]
								: []),
							...(job && !state?.paused
								? [
										{
											// Why it cannot run now is said in its place.
											label:
												jobs.running !== null && jobs.running !== item.key
													? ui('Run now (another job is running)')
													: jobs.running === item.key
														? ui('Running now')
														: claimedBy
															? ui("Running on {name}'s computer", { name: claimedBy })
															: ui('Run now'),
											disabled: jobs.running !== null || claimedBy !== null,
											onSelect: () => jobs.onRun(item.key),
										},
									]
								: []),
							...(job && state
								? [
										{
											label: state.paused ? ui('Resume') : ui('Pause'),
											onSelect: () => jobs.onPause(item.key, !state.paused),
										},
									]
								: []),
							...(job ? [{ label: ui('Edit'), onSelect: () => jobs.onEdit(item.key) }] : []),
							{
								label: item.team ? ui('Delete for the whole team…') : ui('Delete'),
								onSelect: () => jobs.onDelete(item.key),
							},
						]}
					/>
				</div>
				<p className="ngm-side-note">{status}</p>
				{job && whereItGoes(job, ui) && <p className="ngm-side-note">{whereItGoes(job, ui)}</p>}
				{held?.reason && <p className="ngm-side-note">{sayReason(held.reason, ui)}</p>}
				{held?.waitsFor === 'task' && (
					<Button variant="nav" onClick={() => jobs.onReadTask(item.key)}>
						{ui('Read the changed task')}
					</Button>
				)}
				{state?.runs.slice(0, RUNS_SHOWN).flatMap((run) =>
					(run.changes ?? []).map((change, index) =>
						change.decision !== 'waiting' ? null : decidable(run) ? (
							<div className="ngm-job-change" key={`${run.ranAt}/${index}`}>
								{/* In full: what is allowed here is made exactly as asked. */}
								<p className="ngm-side-note">
									{change.auto
										? ui('Wanted to send: {change}', {
												change: describeChange(change, Number.POSITIVE_INFINITY),
											})
										: ui('Asked to change: {change}', {
												change: describeChange(change, Number.POSITIVE_INFINITY),
											})}
								</p>
								{change.held && <p className="ngm-side-note">{sayReason(change.held, ui)}</p>}
								{change.error && (
									<p className="ngm-error" role="alert">
										{change.error}
									</p>
								)}
								<div className="ngm-row">
									<Button
										variant="primary"
										aria-label={ui('Allow {tool}', { tool: change.tool })}
										onClick={() => jobs.onDecide(item.key, run.ranAt, index, true)}
									>
										{ui('Allow')}
									</Button>
									<Button
										aria-label={ui("Don't allow {tool}", { tool: change.tool })}
										onClick={() => jobs.onDecide(item.key, run.ranAt, index, false)}
									>
										{ui("Don't allow")}
									</Button>
								</div>
							</div>
						) : (
							// Made through the connectors of the computer that ran it, so decided there.
							<p className="ngm-side-note" key={`${run.ranAt}/${index}`}>
								{ui('Asked to change: {change}. Waiting for {name}.', {
									change: describeChange(change),
									name: run.by ?? ui('the member who ran it'),
								})}
							</p>
						),
					),
				)}
				{state?.runs
					.filter((run) => run.outcome !== 'held')
					.slice(0, RUNS_SHOWN)
					.map((run) =>
						here(run) ? (
							<Button
								variant="nav"
								key={run.ranAt}
								title={
									(run.reason ? sayReason(run.reason, ui) : undefined) ??
									(run.note && job ? writtenTo(job, run.note, item.team, ui) : undefined)
								}
								onClick={() => run.conversationId && jobs.onOpenRun(item.key, run.conversationId)}
							>
								{runTime(run.ranAt)} · {outcomeLabel(run, decidable(run), ui)}
								{by(run)}
								{!item.team && !run.seen && <span className="ngm-muted"> · {ui('new')}</span>}
							</Button>
						) : run.note ? (
							<Button
								variant="nav"
								key={run.ranAt}
								title={
									job
										? writtenTo(job, run.note, item.team, ui)
										: ui('Written to {name}', { name: run.note })
								}
								onClick={onOpenNotes}
							>
								{runTime(run.ranAt)} · {outcomeLabel(run, decidable(run), ui)}
								{by(run)}
							</Button>
						) : (
							<p className="ngm-side-note" key={run.ranAt}>
								{runTime(run.ranAt)} · {outcomeLabel(run, decidable(run), ui)}
								{by(run)}
								{run.reason ? `: ${sayReason(run.reason, ui)}` : ''}
							</p>
						),
					)}
			</section>
		)
	}

	let list: ReactNode
	if (finding) {
		const text = found?.query === finding ? found.text : null
		const chats = conversations.filter(
			(conversation) =>
				matches(finding, conversation.title) || text?.chats.includes(conversation.id),
		)
		const tasks = taskGroups.flatMap((taskGroup) =>
			taskGroup.tasks.filter((task) => matches(finding, task.text, task.title ?? '')),
		)
		const notes = text?.notes ?? []
		list =
			chats.length || tasks.length || notes.length ? (
				<>
					{chats.length > 0 && section(ui('Chats'), chats.map(chatRow))}
					{tasks.length > 0 && section(ui('Tasks'), tasks.map(taskRow))}
					{notes.length > 0 &&
						section(
							ui('Notes'),
							notes.map((note) => (
								<Button
									variant="nav"
									key={`${note.team ? 'team' : 'own'}/${note.name}`}
									onClick={onOpenNotes}
								>
									{note.name}
									{note.team && <span className="ngm-muted"> · {ui('team')}</span>}
								</Button>
							)),
						)}
				</>
			) : !text ? (
				<p className="ngm-work-empty">{ui('Looking…')}</p>
			) : (
				<p className="ngm-work-empty">{ui('Nothing found for “{words}”.', { words: finding })}</p>
			)
	} else if (group === 'chats') {
		// A job's runs are listed under it; once the job is deleted they are chats like any other. Until
		// the jobs are read, a run is left out rather than shown for a moment and taken away again.
		const jobIds = new Set(jobs?.list.map((item) => item.id))
		const chats = conversations.filter((conversation) => {
			const job = jobOfRun(conversation.id)
			return job === null || (jobs?.loaded === true && !jobIds.has(job))
		})
		list = chats.length ? (
			byDay(chats).map((day) => section(dayWords(day.label, ui), day.items.map(chatRow)))
		) : (
			<p className="ngm-work-empty">{ui('Your conversations will be listed here.')}</p>
		)
	} else if (group === 'tasks') {
		list = (
			<>
				{onNewTask && <Button onClick={onNewTask}>{ui('New task…')}</Button>}
				{draftRows('task')}
				{taskGroups
					.filter((taskGroup) => taskGroup.tasks.length)
					.map((taskGroup) => section(taskGroup.title, taskGroup.tasks.map(taskRow)))}
			</>
		)
	} else if (!jobs) {
		list = (
			<p className="ngm-work-empty">
				{ui(
					'Jobs are tasks that run on their own, such as a weekly status every Monday. This app cannot run jobs.',
				)}
			</p>
		)
	} else {
		list = (
			<>
				<Button onClick={jobs.onNew}>{ui('New job…')}</Button>
				{draftRows('job')}
				{jobs.problem && (
					<p className="ngm-error" role="alert">
						{ui(jobs.problem)}
					</p>
				)}
				{jobs.list.length === 0 && (
					<p className="ngm-work-empty">
						{ui(
							'A job runs a ready-made task on a schedule, such as new funding every Monday, while this app is open, and writes the result to a note, a file or a connector you choose.',
						)}
					</p>
				)}
				{jobs.list.map((item) => jobSection(item, jobs))}
			</>
		)
	}

	return (
		<aside className="ngm-work" aria-label={ui('Your work')}>
			<div className="ngm-work-head">
				<div className="ngm-work-find" ref={field}>
					<Input
						type="search"
						placeholder={ui('Find…  ⌘K')}
						aria-label={ui('Find chats, tasks and notes')}
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => {
							if (event.key === 'Escape') setQuery('')
						}}
					/>
				</div>
				{iconButton(ui('Hide your work'), ICONS.panelRight, onToggle)}
			</div>
			{!finding && (
				<div className="ngm-work-groups">
					{GROUPS.map((each) => (
						<Button
							variant="nav"
							key={each.id}
							active={each.id === group}
							aria-pressed={each.id === group}
							onClick={() => onGroup(each.id)}
						>
							{groupWords(each.id, ui)}
						</Button>
					))}
				</div>
			)}
			<div className="ngm-side-scroll ngm-work-list">{list}</div>
		</aside>
	)
}
