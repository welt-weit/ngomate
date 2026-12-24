import {
	CLASS_WORDS,
	type ChatMessage,
	DATA_CLASSES,
	type DataClass,
	type PromptDefinition,
	type TaskFile,
	actsWhenOpened,
	decide,
	extractLinks,
	findMarkdownTable,
	plainText,
	tableToTsv,
} from '@ngomate/core'
import {
	type FormEvent,
	type KeyboardEvent,
	type ReactNode,
	type UIEvent,
	memo,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { type ActionItem, ActionMenu } from './ActionMenu.js'
import { DraftCard } from './DraftCard.js'
import { GetToKnow, useGetToKnow } from './GetToKnow.js'
import { SkillCard, SkillHome, useSkillRun } from './SkillRun.js'
import type { TableRequest } from './TableView.js'
import { type Draft, type MakingContext, emptyDraft } from './drafts.js'
import { type ExportFormat, answerDocument, saveExport } from './export.js'
import { MAX_DROPPED_BYTES, useFileDrop } from './fileDrop.js'
import { formatBytes, promptLabel } from './format.js'
import type {
	AnswerNotice,
	AnswerTiming,
	NgomateHost,
	PickedDocument,
	PolicyNotice,
} from './host.js'
import { ICONS, Icon } from './icons.js'
import { noticeLines } from './notices.js'
import {
	composerStatus,
	documentClass,
	effectivePolicy,
	labelled,
	looksPersonal,
	modelApproved,
	onThisComputer,
	ownPolicy,
	personalKinds,
	reviewCovers,
} from './policyCheck.js'
import { usePrimitives } from './primitives.js'
import { printPart } from './print.js'
import { type Identifier, type IdentifierKind, addStandIns, standIn } from './standIns.js'
import {
	type ChatDeps,
	type LeaveAnswer,
	type PendingWrite,
	changesFrom,
	heldBefore,
	useChat,
} from './useChat.js'
import { WAVE_BARS, useVoice } from './useVoice.js'
import { useUi } from './words/context.js'
import { type Translate, english, welcomeLanguage, wordsFor } from './words/index.js'
import type { LanguageFileResult } from './words/pack.js'

/** The most words, in characters, that still read as a question about the links beside them. */
const QUESTION_MAX = 300

/** How much was written besides the addresses, so that a long list of them with a short question counts as short. */
const wordsAround = (text: string) => text.replace(/https?:\/\/\S+/gi, '').trim().length

/** The AI-use policy asking once whether this conversation may leave the computer. */
const KIND_WORDS: Record<IdentifierKind, string> = {
	name: 'name',
	email: 'email address',
	phone: 'phone number',
}

/**
 * Asked once in a conversation before it leaves, as the AI-use policy wants: what in it says who
 * someone is, ticked to go out as a stand-in, names the person adds, and the message as it will leave.
 */
function LeaveConfirmation({
	request,
}: {
	request: {
		notice: PolicyNotice
		found: Identifier[]
		message: string
		resolve: (answer: LeaveAnswer) => void
	}
}) {
	const ui = useUi()
	const { Button, Checkbox, Input } = usePrimitives()
	const toModel = request.notice.where.includes('model')
	const redact = request.notice.action === 'redact'
	const [items, setItems] = useState(() => request.found.map((each) => ({ ...each, take: true })))
	const [name, setName] = useState('')
	const takeOut = items.filter((each) => each.take)
	const add = () => {
		const text = name.trim()
		if (text && !items.some((each) => each.text === text))
			setItems((known) => [...known, { text, kind: 'name', take: true }])
		setName('')
	}
	const leaving = standIn(request.message, addStandIns([], takeOut))
	return (
		<div
			className="ngm-confirm"
			role="alertdialog"
			aria-label={ui('Confirm before it leaves this computer')}
		>
			<strong>
				{toModel
					? ui('Send this conversation to the model server?')
					: ui('Send this conversation to a connector?')}
			</strong>
			<p className="ngm-muted">
				{ui('Data class: {class}.', { class: ui(CLASS_WORDS[request.notice.dataClass]) })}{' '}
				{redact
					? ui(
							'Your AI-use policy lets it leave only without names or anything else that says who someone is.',
						)
					: ui('Your AI-use policy lets it leave this computer only once you confirm.')}{' '}
				{ui(
					'What you tick goes out as a stand-in such as [PERSON_1], in the message, its documents and what was said before; the real ones stay here and are shown again in the answer. You are asked once in this conversation.',
				)}
			</p>
			{items.length > 0 && (
				<div className="ngm-stand-ins">
					{items.map((each, index) => (
						<label className="ngm-tool-switch" key={each.text}>
							<Checkbox
								checked={each.take}
								onChange={(event) =>
									setItems((known) =>
										known.map((item, at) =>
											at === index ? { ...item, take: event.target.checked } : item,
										),
									)
								}
							/>
							<span>
								{each.text} <span className="ngm-muted">({ui(KIND_WORDS[each.kind])})</span>
							</span>
						</label>
					))}
				</div>
			)}
			<div className="ngm-row">
				<Input
					aria-label={ui('A name to take out')}
					placeholder={ui('For example: a name it did not find')}
					value={name}
					onChange={(event) => setName(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === 'Enter') {
							event.preventDefault()
							add()
						}
					}}
				/>
				<Button onClick={add} disabled={!name.trim()}>
					{ui('Take out')}
				</Button>
			</div>
			{request.message && (
				<p className="ngm-stand-in-preview">
					<span className="ngm-muted">{ui('Your message leaves as: ')}</span>
					{leaving}
				</p>
			)}
			{redact && (
				<p className="ngm-muted">
					{ui(
						'Names are found only when you add them, and a role and a place can still say who someone is: you are the check.',
					)}
				</p>
			)}
			<div className="ngm-row">
				<Button onClick={() => request.resolve(false)}>{ui("Don't send")}</Button>
				<Button variant="primary" onClick={() => request.resolve({ takeOut })}>
					{ui('Send')}
				</Button>
			</div>
		</div>
	)
}

function WriteConfirmation({ request }: { request: PendingWrite }) {
	const ui = useUi()
	const { Button } = usePrimitives()
	const isMemory = request.tool === 'save_memory'
	return (
		<div className="ngm-confirm" role="alertdialog" aria-label={ui('Confirm this action')}>
			<strong>
				{isMemory ? ui('Save this note?') : ui('Allow {tool}?', { tool: request.tool })}
			</strong>
			{isMemory ? (
				<>
					<p className="ngm-muted">
						{ui('Name: {name}', { name: String(request.args.name ?? '') })}
					</p>
					<pre className="ngm-pre">{String(request.args.text ?? '')}</pre>
				</>
			) : (
				<pre className="ngm-pre">{JSON.stringify(request.args, null, 2)}</pre>
			)}
			<div className="ngm-row">
				{request.choices?.length ? (
					request.choices.map((choice, index) => (
						<Button
							key={choice.id}
							variant={index === 0 ? 'primary' : 'default'}
							onClick={() => request.resolve({ choice: choice.id })}
						>
							{choice.label}
						</Button>
					))
				) : (
					<Button variant="primary" onClick={() => request.resolve(true)}>
						{ui('Allow')}
					</Button>
				)}
				<Button onClick={() => request.resolve(false)}>{ui("Don't allow")}</Button>
			</div>
		</div>
	)
}

function Notice({ notice }: { notice: AnswerNotice }) {
	const ui = useUi()
	const lines = noticeLines(notice, ui)
	if (!lines.length) return null
	return (
		<div className="ngm-notice">
			{lines.map((line) =>
				line.items ? (
					<div key={line.text}>
						<p>{line.text}</p>
						<ul className="ngm-figures">
							{line.items.map((item) => (
								<li key={item.name}>
									<strong>{item.name}</strong>
									{item.text}
								</li>
							))}
						</ul>
					</div>
				) : (
					<p key={line.text} className={line.policy ? 'ngm-policy-line' : undefined}>
						{line.text}
					</p>
				),
			)}
		</div>
	)
}

/**
 * How loud the microphone is, over the last moments: flat while it is quiet, moving while someone speaks.
 * Drawn from the readings alone; nothing of the sound itself is shown or kept.
 */
function VoiceWave({ levels }: { levels: number[] }) {
	const bars = [...Array(Math.max(0, WAVE_BARS - levels.length)).fill(0), ...levels]
	return (
		<svg className="ngm-voice-wave" viewBox={`0 0 ${WAVE_BARS * 3} 16`} aria-hidden="true">
			{bars.map((level, index) => {
				const height = Math.max(1.5, level * 16)
				return (
					<rect
						// biome-ignore lint/suspicious/noArrayIndexKey: a bar is its place in the wave
						key={index}
						x={index * 3}
						y={(16 - height) / 2}
						width={2}
						height={height}
						rx={1}
					/>
				)
			})}
		</svg>
	)
}

/** "0:07", "1:42": how long the microphone has been listening. */
const clock = (ms: number) => {
	const seconds = Math.max(0, Math.floor(ms / 1000))
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** "14:05" today, "12 Nov, 14:05" before. */
export function formatTime(iso: string, now = new Date()): string {
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return ''
	const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
	if (date.toDateString() === now.toDateString()) return time
	return `${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`
const count = (n: number) => n.toLocaleString('en')

/** Where the wait for an answer went, one line per step, shown when pointing at its time. */
export function describeTiming(timing: AnswerTiming, ui: Translate = english): string {
	const lines = [
		timing.firstWordMs === null
			? ui('No words shown, done after {total}', { total: seconds(timing.totalMs) })
			: ui('First words after {first}, done after {total}', {
					first: seconds(timing.firstWordMs),
					total: seconds(timing.totalMs),
				}),
		ui('Model ready after {time}', { time: seconds(timing.startMs) }),
	]
	if (timing.knowledgeMs !== null)
		lines.push(ui('Knowledge search: {time}', { time: seconds(timing.knowledgeMs) }))
	if (timing.hiddenMs)
		lines.push(ui('The app was out of sight for {time}', { time: seconds(timing.hiddenMs) }))
	if (timing.toolMs > 0) lines.push(ui('Tools: {time}', { time: seconds(timing.toolMs) }))
	for (const call of timing.toolCalls ?? []) {
		lines.push(
			`  ${
				call.httpMs === null
					? ui('{tool}: {time}', { tool: call.tool, time: seconds(call.ms) })
					: ui('{tool}: {time}, {network} of it on the network', {
							tool: call.tool,
							time: seconds(call.ms),
							network: seconds(call.httpMs),
						})
			}`,
		)
	}
	timing.modelCalls.forEach((call, index) => {
		const tokens = count(call.promptRead ?? 0)
		const reused = count(call.promptReused ?? 0)
		const time = seconds(call.promptMs ?? 0)
		const read =
			call.promptRead === null
				? null
				: call.promptReused
					? call.promptMs === null
						? ui('read {tokens} tokens ({reused} reused)', { tokens, reused })
						: ui('read {tokens} tokens ({reused} reused) in {time}', { tokens, reused, time })
					: call.promptMs === null
						? ui('read {tokens} tokens', { tokens })
						: ui('read {tokens} tokens in {time}', { tokens, time })
		const wrote =
			call.tokensPerSecond === null
				? null
				: ui('wrote {rate} tokens/s', { rate: call.tokensPerSecond })
		lines.push(
			ui('Model call {n}: {parts}', {
				n: index + 1,
				parts: [seconds(call.totalMs), read, wrote].filter(Boolean).join(', '),
			}),
		)
	})
	return lines.join('\n')
}

function MessageMeta({
	time,
	timeTitle,
	onRetry,
	onEdit,
	items,
	note,
	actions,
}: {
	/** What people reach for most, in view beside the menu that holds the rest. */
	actions?: ReactNode
	time?: string
	/** Shown when pointing at the time. */
	timeTitle?: string
	onRetry?: () => void
	onEdit?: () => void
	items: ActionItem[]
	note?: string | null
}) {
	const ui = useUi()
	const { Button } = usePrimitives()
	return (
		<div className="ngm-row ngm-message-meta">
			{time && (
				<time dateTime={time} title={timeTitle}>
					{formatTime(time)}
				</time>
			)}
			{note && <span>{note}</span>}
			{onRetry && (
				<Button
					variant="quiet"
					className="ngm-chip-remove"
					aria-label={ui('Retry')}
					title={ui('Retry')}
					onClick={onRetry}
				>
					<Icon path={ICONS.retry} size={14} />
				</Button>
			)}
			{onEdit && (
				<Button
					variant="quiet"
					className="ngm-chip-remove"
					aria-label={ui('Edit message')}
					title={ui('Edit message')}
					onClick={onEdit}
				>
					<Icon path={ICONS.edit} size={14} />
				</Button>
			)}
			{actions}
			<ActionMenu label={ui('More actions')} items={items} className="" />
		</div>
	)
}

/** A sent message opened to be changed. It says what sending it again will cost before it does. */
function EditMessage({
	text,
	changed,
	onSend,
	onCancel,
}: {
	text: string
	/** Changes already made after this message, which stay made. */
	changed: string[]
	onSend: (text: string) => void
	onCancel: () => void
}) {
	const ui = useUi()
	const { Button, TextArea } = usePrimitives()
	const [value, setValue] = useState(text)
	const send = () => value.trim() && onSend(value.trim())
	return (
		<div className="ngm-user-turn ngm-editing">
			<TextArea
				aria-label={ui('Edit your message')}
				value={value}
				rows={3}
				autoFocus
				onChange={(event) => setValue(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === 'Escape') onCancel()
					if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
						event.preventDefault()
						send()
					}
				}}
			/>
			<div className="ngm-row ngm-message-meta">
				<span className="ngm-muted">
					{ui('Replaces this message and everything after it.')}
					{changed.length > 0 &&
						` ${ui('Already done, and not undone: {list}.', { list: changed.join(', ') })}`}
				</span>
				<Button
					variant="quiet"
					className="ngm-chip-remove"
					aria-label={ui('Cancel')}
					title={ui('Cancel')}
					onClick={onCancel}
				>
					<Icon path={ICONS.close} size={14} />
				</Button>
				<Button
					variant="quiet"
					className="ngm-chip-remove"
					aria-label={ui('Send again')}
					title={ui('Send again')}
					onClick={send}
				>
					<Icon path={ICONS.send} size={14} />
				</Button>
			</div>
		</div>
	)
}

// Finished messages do not change, so an answer being written must not parse them all again.
const MessageView = memo(function MessageView({
	message,
	notice,
	time,
	unanswered,
	onRetry,
	onEdit,
	changed,
	host,
	onProblem,
	index,
	onOpenTable,
}: {
	message: ChatMessage
	notice?: AnswerNotice
	time?: string
	/** A question whose answer never came. */
	unanswered?: boolean
	/** Only on the latest question and answer, while nothing is running. */
	onRetry?: () => void
	/** On a sent message, while nothing is running: sends it again, changed. */
	onEdit?: (text: string) => void
	/** What has been changed from this message on. */
	changed?: string[]
	host: NgomateHost
	onProblem: (err: unknown) => void
	/** Where this message is in the conversation. */
	index: number
	/** Opens an answer's table in a tab of its own. Left out where a host has no such tab. */
	onOpenTable?: (index: number) => void
}) {
	const ui = useUi()
	const { Button } = usePrimitives()
	const [copied, setCopied] = useState(false)
	const [copiedTable, setCopiedTable] = useState(false)
	const answerRef = useRef<HTMLDivElement>(null)
	const [editing, setEditing] = useState(false)
	const copy = (text: string): ActionItem => ({
		label: copied ? ui('Copied') : ui('Copy'),
		onSelect: () => navigator.clipboard.writeText(text).then(() => setCopied(true), onProblem),
	})
	if (message.role === 'user') {
		if (editing && onEdit) {
			return (
				<EditMessage
					text={message.content}
					changed={changed ?? []}
					onCancel={() => setEditing(false)}
					onSend={(text) => {
						setEditing(false)
						onEdit(text)
					}}
				/>
			)
		}
		return (
			<div className="ngm-user-turn">
				<div className="ngm-message ngm-user">{message.content}</div>
				<MessageMeta
					time={time}
					note={unanswered ? ui('No answer') : null}
					onRetry={onRetry}
					onEdit={onEdit ? () => setEditing(true) : undefined}
					items={[copy(message.content)]}
				/>
			</div>
		)
	}
	if (message.role !== 'assistant') return null
	if (message.toolCalls?.length) {
		return (
			<p className="ngm-tool-line">Used {message.toolCalls.map((call) => call.name).join(', ')}</p>
		)
	}
	const text = message.content
	if (!text) return null
	const save = (label: string, format: ExportFormat) => ({
		label,
		onSelect: () =>
			void saveExport(host, answerDocument(text, notice, ui), 'draft', format).catch(onProblem),
	})
	const table = findMarkdownTable(text)
	const actions = (
		<>
			<Button
				variant="quiet"
				className="ngm-meta-action"
				title={ui('Without formatting marks, ready for a message or an email')}
				onClick={() => void copy(plainText(text)).onSelect()}
			>
				{copied ? ui('Copied') : ui('Copy')}
			</Button>
			{table && table.rows.length > 0 && (
				<>
					{onOpenTable && (
						<Button variant="quiet" className="ngm-meta-action" onClick={() => onOpenTable(index)}>
							{ui('Open as table')}
						</Button>
					)}
					<Button
						variant="quiet"
						className="ngm-meta-action"
						title={ui('Paste it into a spreadsheet or a document')}
						onClick={() =>
							navigator.clipboard
								.writeText(tableToTsv(table))
								.then(() => setCopiedTable(true), onProblem)
						}
					>
						{copiedTable ? ui('Table copied') : ui('Copy table')}
					</Button>
				</>
			)}
		</>
	)
	return (
		<div className="ngm-message ngm-assistant">
			{/* Model text is never rendered as HTML, and its links do not navigate this window. */}
			<div className="ngm-answer-text" ref={answerRef}>
				<Markdown
					remarkPlugins={[remarkGfm]}
					components={{
						a: ({ href, children }) => (
							<a href={href} target="_blank" rel="noreferrer noopener">
								{children}
							</a>
						),
						img: ({ alt }) => <span>{alt}</span>,
					}}
				>
					{text}
				</Markdown>
			</div>
			{notice && <Notice notice={notice} />}
			<MessageMeta
				time={time}
				timeTitle={notice?.timing ? describeTiming(notice.timing, ui) : undefined}
				actions={actions}
				items={[
					{
						label: ui('Print or save as PDF'),
						onSelect: () => {
							const answer = answerRef.current
							if (answer) printPart(answer, host.appName)
						},
					},
					...(host.saveFile ? [save(ui('Save as Word'), 'word')] : []),
					save(ui('Save as Markdown'), 'markdown'),
					...(onRetry ? [{ label: ui('Retry'), onSelect: onRetry }] : []),
				]}
			/>
		</div>
	)
})

/** The message field grows with its text, up to a third of the window, then scrolls. */
function fitToText(field: HTMLTextAreaElement) {
	field.style.height = 'auto'
	field.style.height = `${Math.min(field.scrollHeight, Math.round(window.innerHeight / 3))}px`
}

export type ChatStart = {
	task?: TaskFile
	/** A guided skill to open in this chat, by its id. */
	skill?: string
	prompt?: { definition: PromptDefinition; text: string }
	/**
	 * Something to make in this chat: the draft, given to it once it has been read, and the person's
	 * words, sent at once if there are any. `title` names a chat that has no messages yet.
	 */
	making?: { draft: Draft; text?: string; title?: string }
}

/** What a chat needs to make a task or job with the person. Left out by a host that cannot keep them. */
export type ChatMaking = {
	context: MakingContext
	taskTitle: (id: string) => string | undefined
	/**
	 * Saves what the draft makes. Resolves to its key and name; throws with a reason. A step saved on the
	 * way, such as a job's new task, is handed to `onStep`, so trying again does not make it twice.
	 */
	save: (
		draft: Draft,
		onStep: (draft: Draft) => Promise<void>,
	) => Promise<{ key: string; title: string }>
	/** Opens the form filled in from the draft. Resolves to what was saved there, or null. */
	openForm: (
		draft: Draft,
		onStep: (draft: Draft) => Promise<void>,
	) => Promise<{ key: string; title: string } | null>
	/** A saved item as a draft to change, read anew, so nothing discarded earlier comes back. */
	draftOf: (kind: Draft['kind'], key: string) => Draft | undefined
	/** Shows the saved item in its list. */
	open: (draft: Draft) => void
	/** The name of what a saved draft made. */
	titleOf: (draft: Draft) => string | undefined
	/** This chat is making something not yet saved (`kind`), or no longer is. */
	onDraft: (conversationId: string, kind: Draft['kind'] | null, saved?: string) => void
}

export function Chat({
	deps,
	conversationId,
	start,
	onStarted,
	attachRequest = 0,
	making,
	onChooseModel,
	onDismissAbout,
	onReadAloud,
	onLanguage,
	onAddLanguage,
	onOpenTable,
	tableRequest,
	onTableTaken,
}: {
	deps: ChatDeps
	conversationId: string
	start: ChatStart | null
	onStarted: () => void
	/** Counts up each time the menu asks this conversation to attach a document. */
	attachRequest?: number
	making?: ChatMaking
	/** Opens the Model page, offered while no model is chosen. */
	onChooseModel?: () => void
	/** The person said not now to telling about their work. */
	onDismissAbout?: () => void
	onReadAloud?: (on: boolean) => void
	/** The person pressed their language on the first screen. */
	onLanguage?: (code: string) => void
	/** Takes a .po file the person chose as a new language. Left out, there is no button for it. */
	onAddLanguage?: (file: File) => Promise<LanguageFileResult>
	/** Opens the table in an answer, by the answer's place in this conversation, in a tab of its own. */
	onOpenTable?: (conversationId: string, index: number) => void
	/** Asked for in this chat's table tab, and done here so it is saved with the chat. */
	tableRequest?: TableRequest
	onTableTaken?: () => void
}) {
	const ui = useUi()
	const { Button, Checkbox, TextArea, Chip, Dialog, Select } = usePrimitives()
	const chat = useChat(deps, conversationId)
	const openTable = useMemo(
		() => (onOpenTable ? (index: number) => onOpenTable(conversationId, index) : undefined),
		[onOpenTable, conversationId],
	)
	const [text, setText] = useState('')
	const [documents, setDocuments] = useState<PickedDocument[]>([])
	const [task, setTask] = useState<TaskFile | undefined>()
	const [prompt, setPrompt] = useState<ChatStart['prompt']>()
	const [fileProblem, setFileProblem] = useState<string | null>(null)
	const bottom = useRef<HTMLDivElement>(null)
	const onProblem = useCallback(
		(err: unknown) => setFileProblem(err instanceof Error ? err.message : String(err)),
		[],
	)

	useEffect(() => {
		if (!start || start.making) return
		// A skill is opened further down, once the chat has its skills in hand.
		if (start.skill) return
		setTask(start.task)
		setPrompt(start.prompt)
		onStarted()
	}, [start, onStarted])

	// Something to make, from New task, New job or Change in chat: once the chat has been read, so
	// nothing it holds is saved over.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once per start, when the chat is read
	useEffect(() => {
		const begin = start?.making
		// Not while an answer is written there: it would be saved over, or two would run at once.
		if (!begin || !chat.loaded || chat.busy || !making) return
		onStarted()
		making.onDraft(conversationId, begin.draft.kind)
		if (begin.text)
			void chat.send(
				begin.text,
				{ making: making.context },
				{ ...chat.conversation, draft: begin.draft },
			)
		else
			void chat.updateDraft(
				begin.draft,
				chat.conversation.messages.length ? undefined : begin.title,
			)
	}, [start, chat.loaded, chat.busy, Boolean(making)])

	// Set while a question about their work waits for a spoken answer.
	const hearAnswer = useRef<((heard: string) => void) | null>(null)
	// Speaking instead of typing: what is heard is added to the message, for the person to read first.
	const voice = useVoice(
		deps.host,
		deps.settings.voiceModel,
		(heard) => {
			if (hearAnswer.current) hearAnswer.current(heard)
			else setText((typed) => (typed.trim() ? `${typed.trimEnd()} ${heard}` : heard))
		},
		deps.settings.language,
		ui,
	)
	// The empty screen and what happens on it are in the person's language; the rest is English.
	const language = welcomeLanguage(deps.settings.language)
	const welcome = chat.conversation.messages.length ? english : wordsFor(language)
	const knowing = useGetToKnow(
		deps.host,
		setText,
		{
			notes: labelled(deps.settings.labels?.notes),
			document: (file) => documentClass(file, deps.settings.labels),
		},
		wordsFor(language),
	)
	// A clock while listening, so the person sees it is still on.
	const [, tick] = useState(0)
	useEffect(() => {
		if (voice.status.kind !== 'listening') return
		const timer = setInterval(() => tick((n) => n + 1), 1000)
		return () => clearInterval(timer)
	}, [voice.status.kind])
	const [makeFrom, setMakeFrom] = useState(false)
	// A draft being saved: nothing else is sent meanwhile, or the answer would put it back unsaved.
	const [savingDraft, setSavingDraft] = useState(false)
	const draft = chat.conversation.draft
	const startDraft = (kind: Draft['kind']) => {
		if (!making) return
		setMakeFrom(false)
		making.onDraft(conversationId, kind)
		void chat.send(
			// Said in English whatever the language: it is kept in the conversation and read by the model.
			kind === 'job' ? 'Make a job from this conversation.' : 'Make a task from this conversation.',
			{ making: making.context },
			{ ...chat.conversation, draft: emptyDraft(kind) },
		)
	}
	/** Marks the draft saved, as it is now: a job's new task may have been saved into it meanwhile. */
	const markSaved = async (saved: { key: string; title: string }) => {
		const now = chat.latest().draft
		if (!now) return
		const { editing: _editing, editingVersion: _version, ...rest } = now
		await chat.updateDraft({ ...rest, saved: saved.key }, saved.title)
		making?.onDraft(conversationId, null, saved.key)
	}

	/** Follows the end of the chat, until the person scrolls up to read; sending follows it again. */
	const following = useRef(true)
	const [scrolledUp, setScrolledUp] = useState(false)
	const onScroll = (event: UIEvent<HTMLDivElement>) => {
		const box = event.currentTarget
		following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 48
		setScrolledUp(!following.current)
	}
	const toLatest = () => {
		following.current = true
		setScrolledUp(false)
		bottom.current?.scrollIntoView?.({ block: 'end' })
	}
	const shownCount = useRef(0)
	// biome-ignore lint/correctness/useExhaustiveDependencies: scrolls when any of these change
	useEffect(() => {
		const { messages } = chat.conversation
		if (messages.length > shownCount.current && messages.at(-1)?.role === 'user') {
			following.current = true
		}
		shownCount.current = messages.length
		if (following.current) bottom.current?.scrollIntoView?.({ block: 'end' })
	}, [chat.conversation.messages.length, chat.streaming, chat.pendingWrite])

	// What is shown can still grow after that: an answer laid out late, a font that loads, a wider
	// pane. While following the end, it follows that too.
	const messagesBox = useRef<HTMLDivElement>(null)
	// biome-ignore lint/correctness/useExhaustiveDependencies: watches the messages shown now
	useEffect(() => {
		const box = messagesBox.current
		if (!box || typeof ResizeObserver === 'undefined') return
		const watcher = new ResizeObserver(() => {
			if (following.current) box.scrollTop = box.scrollHeight
		})
		for (const child of box.children) watcher.observe(child)
		watcher.observe(box)
		return () => watcher.disconnect()
	}, [chat.conversation.messages.length, chat.pendingWrite])
	const whole = Boolean(deps.settings.wholeAnswers)

	// Fitted after every change, a cleared one included, so the field shrinks back after sending.
	const composerBox = useRef<HTMLDivElement>(null)
	// biome-ignore lint/correctness/useExhaustiveDependencies: fitted again whenever the text changes
	useEffect(() => {
		const field = composerBox.current?.querySelector('textarea')
		if (field) fitToText(field)
	}, [text])

	// The AI-use policy, before anything is sent: where this conversation will go, and a warning when
	// the typed text looks like it names someone while the conversation does not count as personal.
	const policy = effectivePolicy(ownPolicy(deps.settings), deps.team?.policy, deps.managedPolicy)
	const [hasNotes, setHasNotes] = useState(false)
	// Keyed on whether there is a policy: a combined one is a new object on every render.
	const hasPolicy = Boolean(policy)
	useEffect(() => {
		if (!hasPolicy) return
		let live = true
		deps.host.memory
			.list()
			.then((notes) => live && setHasNotes(notes.length > 0))
			.catch((err) => console.error('Your notes could not be listed for the policy:', err))
		return () => {
			live = false
		}
	}, [hasPolicy, deps.host])
	const modelLocal = onThisComputer(deps.settings.model)
	const countsAs = chat.conversation.countsAs
	const held = policy
		? heldBefore(deps, {
				earlier: [...(chat.conversation.classes ?? []), ...(countsAs ? [countsAs] : [])],
				documents: [...(chat.conversation.documents ?? []), ...documents],
				notesRead: !(draft && !draft.saved && making) && (Boolean(deps.team) || hasNotes),
			})
		: []
	const keepHere = Boolean(chat.conversation.keepHere)
	// Only worth offering when something could leave: a model server, or a connector switched on.
	const canLeave = !modelLocal || deps.settings.addons.some((addon) => addon.enabled)
	const status = composerStatus(
		policy,
		held,
		{
			modelLocal,
			modelApproved: modelApproved(policy, deps.settings.model),
			reviewed: reviewCovers(chat.conversation.reviewedFor, held, !modelLocal),
			keepHere,
		},
		ui,
	)
	const personalFound =
		policy &&
		!held.some((each) => DATA_CLASSES.indexOf(each) >= DATA_CLASSES.indexOf('personal')) &&
		!keepHere &&
		decide(policy, 'personal', 'desktop_remote') !== 'allow'
			? personalKinds(text)
			: []

	// Who reads what was shown: the chosen model, only where the AI-use policy lets that text go.
	const factReader = async (items: { text: string }[]) => {
		if (!deps.settings.model) {
			return {
				why: ui('Choose a model under Model, and I can pick facts out of what you show me.'),
			}
		}
		if (keepHere && !modelLocal) {
			return { why: ui('This one stays on this computer, so the model server was not asked.') }
		}
		if (policy) {
			const classes: DataClass[] = [labelled(deps.settings.labels?.notes)]
			if (items.some((item) => looksPersonal(item.text).length)) classes.push('personal')
			const egress = modelLocal
				? 'desktop_local'
				: modelApproved(policy, deps.settings.model)
					? 'desktop_approved'
					: 'desktop_remote'
			// Nothing here can ask, warn or swap names, so only a plain yes sends it to a server.
			const refused = classes.some((each) => {
				const action = decide(policy, each, egress)
				return modelLocal ? action === 'block' : action !== 'allow'
			})
			if (refused) {
				return { why: ui('Your AI-use policy does not let this go to the chosen model.') }
			}
		}
		const { client } = await deps.getModel()
		return { client }
	}

	const skillRun = useSkillRun(deps.host, factReader, language)

	// A skill chosen from the list of tasks opens here, once.
	const { start: startSkill, skills: skillsInHand } = skillRun
	useEffect(() => {
		if (!start?.skill) return
		const found = skillsInHand.find((each) => each.id === start.skill)
		// The skills in hand are read as the chat opens: wait for them rather than drop the request.
		if (!found && !skillsInHand.length) return
		if (found) startSkill(found)
		onStarted()
	}, [start, skillsInHand, startSkill, onStarted])

	// A question about their work is on screen. A task or a sent message takes the box back.
	const answering =
		(knowing.step.at === 'asking' || knowing.step.at === 'adding') &&
		!task &&
		!prompt &&
		!chat.conversation.messages.length
	// A question's card shows the voice download itself.
	const onCard = answering && knowing.step.at === 'asking'
	// A skill's question that takes words takes what is heard, too.
	const skillAsks =
		!skillRun.done && (skillRun.step?.kind === 'ask' || skillRun.step?.kind === 'read')
	hearAnswer.current = onCard ? knowing.hear : skillAsks ? skillRun.hear : null
	// Files added then are shown to get to know them, not attached to a message.
	const { take } = knowing
	useEffect(() => {
		if (!answering || !documents.length) return
		take(documents)
		setDocuments([])
	}, [answering, documents, take])
	const linksInText = useMemo(() => extractLinks(text), [text])

	// Links with a question are meant to be read: with two or more, sending follows them. One link stays
	// a mention, so that "write an email with our website" does not become a table, and so does a long
	// text with links in it, such as a pasted email to translate.
	const followsOnSend =
		linksInText.length > 1 &&
		wordsAround(text) <= QUESTION_MAX &&
		Boolean(deps.host.fetchText) &&
		Boolean(deps.settings.model) &&
		!task &&
		!prompt &&
		!documents.length &&
		!chat.conversation.documents?.length &&
		!linksInText.some(actsWhenOpened) &&
		!(draft && !draft.saved)

	const submit = async (event?: FormEvent, asText = false) => {
		event?.preventDefault()
		// An answer to a question about their work goes into the note, not to the model.
		if (answering) {
			if (!text.trim()) return
			if (knowing.step.at === 'adding') void knowing.add(text.trim())
			else knowing.answer(text.trim())
			return
		}
		// Not while a draft is being saved: the answer would put the unsaved draft back over it.
		if (chat.busy || savingDraft || reading || (!text.trim() && !documents.length && !prompt))
			return
		const options = {
			task,
			documents,
			prompt: prompt ? { title: promptLabel(prompt.definition), text: prompt.text } : undefined,
			making: draft && !draft.saved ? making?.context : undefined,
		}
		setText('')
		setDocuments([])
		setTask(undefined)
		setPrompt(undefined)
		if (followsOnSend && !asText && navigator.onLine !== false) await chat.followPasted(text.trim())
		else await chat.send(text.trim(), options)
	}

	const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key === 'Escape' && chat.busy && !event.nativeEvent.isComposing) {
			event.preventDefault()
			chat.stop()
		}
		if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
			event.preventDefault()
			submit()
		}
	}

	// A file still being read: sending now would leave it out.
	const [reading, setReading] = useState<string | null>(null)
	const addDocument = (picked: PickedDocument) => {
		// Labelled as it is attached, so changing the label for documents later relabels none.
		const dataClass = policy ? labelled(deps.settings.labels?.documents) : undefined
		setDocuments((known) => [...known, dataClass ? { ...picked, dataClass } : picked])
	}

	const attach = async () => {
		if (reading) return
		setFileProblem(null)
		// The name can arrive after the file itself, and must not put the sign back then.
		let done = false
		try {
			const picked = await deps.host.pickDocument((name) => {
				if (!done) setReading(name)
			})
			if (picked) addDocument(picked)
		} catch (err) {
			onProblem(err)
		} finally {
			done = true
			setReading(null)
		}
	}

	const takeDropped = async (files: File[], folders: string[]) => {
		const read = deps.host.readDroppedDocument
		if (!read) return
		setFileProblem(null)
		const problems = folders.map((name) =>
			ui('{name}: a folder cannot be attached, only files.', { name }),
		)
		for (const file of files) {
			setReading(file.name)
			try {
				if (file.size > MAX_DROPPED_BYTES) throw new Error(ui('This file is too large to read.'))
				addDocument(await read(file))
			} catch (err) {
				// One file that cannot be read is named, and the others are still attached.
				problems.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`)
			}
		}
		setReading(null)
		if (problems.length) setFileProblem(problems.join(' '))
	}
	const drop = useFileDrop(
		deps.host.readDroppedDocument && !chat.busy && !reading
			? (files, folders) => void takeDropped(files, folders)
			: undefined,
	)

	// Only a request made while this conversation is in front; one from before it opened is not its own.
	// What the table tab asked for is done once this chat is read and free.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs for a new request only
	useEffect(() => {
		if (!tableRequest || !chat.loaded || chat.busy) return
		onTableTaken?.()
		const { index, ...what } = tableRequest
		if ('table' in what) void chat.editTable(index, what.table)
		else if ('retry' in what) void chat.retryTableRows(index)
		else
			void chat.addTableColumn(index, what.question).then((added) => {
				if (added !== null) onOpenTable?.(conversationId, added)
			})
	}, [tableRequest, chat.loaded, chat.busy])

	const seenAttach = useRef(attachRequest)
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs for a new request only
	useEffect(() => {
		if (attachRequest > seenAttach.current) attach()
		seenAttach.current = attachRequest
	}, [attachRequest])

	/** The × beside something attached. */
	const remove = (label: string, onClick: () => void, disabled?: boolean) => (
		<Button
			variant="quiet"
			className="ngm-chip-remove"
			aria-label={label}
			title={label}
			disabled={disabled}
			onClick={onClick}
		>
			<Icon path={ICONS.close} size={12} />
		</Button>
	)

	const { messages, notices, times = {} } = chat.conversation
	const lastQuestion = messages.findLastIndex((message) => message.role === 'user')
	const lastAnswer = messages.findLastIndex(
		(message) => message.role === 'assistant' && !message.toolCalls?.length && message.content,
	)
	const makingNow = draft && !draft.saved ? making?.context : undefined
	// Trying again does not undo what the last try changed, so that is said first.
	const [confirmRetry, setConfirmRetry] = useState(false)
	const changedSinceAsked = changesFrom(chat.conversation, lastQuestion)
	const retry = chat.busy
		? undefined
		: () => {
				if (changedSinceAsked.length) setConfirmRetry(true)
				else void chat.retry(makingNow)
			}
	return (
		<div className={drop.over ? 'ngm-chat ngm-chat-dropping' : 'ngm-chat'} {...drop.handlers}>
			{drop.over && <div className="ngm-drop-hint">{ui('Drop to attach')}</div>}
			{draft && making && (
				<DraftCard
					draft={draft}
					taskTitle={making.taskTitle}
					savedTitle={draft.saved ? making.titleOf(draft) : undefined}
					busy={chat.busy || savingDraft}
					onMake={async () => {
						setSavingDraft(true)
						try {
							await markSaved(await making.save(draft, (next) => chat.updateDraft(next)))
						} finally {
							setSavingDraft(false)
						}
					}}
					onForm={() => {
						void making
							.openForm(draft, (next) => chat.updateDraft(next))
							.then((saved) => saved && markSaved(saved))
					}}
					onDiscard={() => {
						// A change is dropped, and what it was changing stays as it was saved: only the link to
						// it is kept, and a later change starts from it anew.
						const { editing } = draft
						void chat.updateDraft(
							editing ? { kind: draft.kind, task: {}, job: {}, saved: editing } : undefined,
						)
						making.onDraft(conversationId, null)
					}}
					onOpen={() => making.open(draft)}
					onChange={() => {
						if (!draft.saved) return
						const fresh = making.draftOf(draft.kind, draft.saved)
						if (!fresh) return
						void chat.updateDraft(fresh)
						making.onDraft(conversationId, draft.kind)
					}}
				/>
			)}
			<div className="ngm-messages" ref={messagesBox} aria-live="polite" onScroll={onScroll}>
				{messages.length === 0 && !chat.busy && skillRun.skill && (
					<div className="ngm-empty">
						<SkillCard
							runner={skillRun}
							host={deps.host}
							onNext={(text) => void chat.send(text, {})}
							voiceInput={voice}
							aloud={Boolean(deps.settings.readAloud)}
							onAloud={(on) => onReadAloud?.(on)}
						/>
					</div>
				)}
				{messages.length === 0 && !chat.busy && !skillRun.skill && (
					<div className={answering ? 'ngm-empty ngm-empty-answering' : 'ngm-empty'}>
						{/* While it asks, its question is the title of the screen. */}
						{knowing.step.at === 'closed' && (
							<>
								<h2>{welcome('What are we working on?')}</h2>
								<p className="ngm-muted">
									{welcome(
										'Everything stays on this computer unless you add a connector. Attach a document or pick a ready-made task to start.',
									)}
								</p>
							</>
						)}
						{knowing.step.at === 'closed' && skillRun.skills.length > 0 && (
							<SkillHome host={deps.host} onStart={skillRun.start} runner={skillRun} />
						)}
						<GetToKnow
							knowing={knowing}
							dismissed={Boolean(deps.settings.aboutDismissed)}
							onDismiss={() => onDismissAbout?.()}
							reader={factReader}
							aloud={Boolean(deps.settings.readAloud)}
							onAloud={(on) => onReadAloud?.(on)}
							voiceInput={voice}
							onStart={(text) => void chat.send(text, {})}
							language={language}
							onLanguage={(code) => onLanguage?.(code)}
							onAddLanguage={onAddLanguage}
						/>
					</div>
				)}
				{messages.map((message, index) => (
					<MessageView
						// biome-ignore lint/suspicious/noArrayIndexKey: messages only ever grow at the end
						key={index}
						message={message}
						notice={notices[index]}
						time={times[index]}
						unanswered={index === lastQuestion && lastAnswer < index && !chat.busy}
						onRetry={
							index === lastQuestion || (index === lastAnswer && lastAnswer > lastQuestion)
								? retry
								: undefined
						}
						onEdit={
							message.role === 'user' && !chat.busy && !savingDraft
								? (text) => void chat.resend(index, text, makingNow)
								: undefined
						}
						changed={message.role === 'user' ? changesFrom(chat.conversation, index) : undefined}
						host={deps.host}
						onProblem={onProblem}
						index={index}
						onOpenTable={openTable}
					/>
				))}
				{chat.streaming && !whole && (
					<div className="ngm-message ngm-assistant">
						<Markdown
							remarkPlugins={[remarkGfm]}
							components={{ img: ({ alt }) => <span>{alt}</span> }}
						>
							{chat.streaming}
						</Markdown>
					</div>
				)}
				{chat.busy && (!chat.streaming || whole) && !chat.pendingWrite && (
					<output className="ngm-tool-line ngm-working">
						{chat.streaming
							? ui('Writing the answer…')
							: chat.startingModel
								? ui('Starting the model. This can take a minute…')
								: chat.readingDocument
									? ui('Reading your document. A long one can take a minute…')
									: chat.activity
										? ui('Using {tool}…', { tool: chat.activity })
										: ui('Thinking…')}
					</output>
				)}
				{making &&
					!draft &&
					!chat.busy &&
					lastAnswer > lastQuestion &&
					(makeFrom ? (
						<div className="ngm-row">
							<Button onClick={() => startDraft('task')}>{ui('As a task you run again')}</Button>
							<Button onClick={() => startDraft('job')}>{ui('As a job on a schedule')}</Button>
							<Button variant="quiet" onClick={() => setMakeFrom(false)}>
								{ui('Cancel')}
							</Button>
						</div>
					) : (
						<div className="ngm-row">
							<Button variant="quiet" className="ngm-ai" onClick={() => setMakeFrom(true)}>
								<Icon path={ICONS.spark} size={14} />
								{ui('Make a task or job from this')}
							</Button>
						</div>
					))}
				{confirmRetry && (
					<Dialog
						title={ui('Try again?')}
						onClose={() => setConfirmRetry(false)}
						actions={
							<>
								<Button onClick={() => setConfirmRetry(false)}>{ui('Cancel')}</Button>
								<Button
									variant="primary"
									onClick={() => {
										setConfirmRetry(false)
										void chat.retry(makingNow)
									}}
								>
									{ui('Try again')}
								</Button>
							</>
						}
					>
						<p>
							{ui('Already done, and not undone: {list}.', { list: changedSinceAsked.join(', ') })}
						</p>
					</Dialog>
				)}
				{chat.pendingWrite && <WriteConfirmation request={chat.pendingWrite} />}
				{chat.pendingLeave && <LeaveConfirmation request={chat.pendingLeave} />}
				{chat.error && (
					<p className="ngm-error" role="alert">
						{chat.error}
					</p>
				)}
				{fileProblem && (
					<p className="ngm-error" role="alert">
						{fileProblem}
					</p>
				)}
				{chat.problems.length > 0 && (
					<p className="ngm-notice">
						Could not reach: {chat.problems.join(', ')}. Carried on without them.
					</p>
				)}
				<div ref={bottom} />
			</div>

			{scrolledUp && chat.conversation.messages.length > 0 && (
				<div className="ngm-jump">
					<Button className="ngm-jump-button" onClick={toLatest}>
						<Icon path={ICONS.down} size={14} /> {ui('Newest message')}
					</Button>
				</div>
			)}
			<form className="ngm-composer" onSubmit={submit}>
				{/* One line for everything attached: each a chip with its own ×. */}
				{(task || prompt || Boolean(chat.conversation.documents?.length)) && (
					<div className="ngm-chip-line">
						{task && (
							<span className="ngm-attached">
								<Chip>{task.title}</Chip>
								{remove(`Remove ${task.title}`, () => setTask(undefined))}
								<span className="ngm-muted">{task.ask}</span>
							</span>
						)}
						{prompt && (
							<span className="ngm-attached">
								<Chip>{promptLabel(prompt.definition)}</Chip>
								{remove(`Remove ${promptLabel(prompt.definition)}`, () => setPrompt(undefined))}
							</span>
						)}
						{chat.conversation.documents?.map((document, index) => (
							<span
								// biome-ignore lint/suspicious/noArrayIndexKey: two files can share a name
								key={index}
								className="ngm-attached"
								title={ui('Read again with each message in this conversation.')}
							>
								<Chip>{document.name}</Chip>
								{remove(
									ui('Stop using {name}', { name: document.name }),
									() => chat.removeDocument(index),
									chat.busy,
								)}
							</span>
						))}
					</div>
				)}
				{reading && (
					<output className="ngm-muted">{ui('Reading {name}…', { name: reading })}</output>
				)}
				{documents.length > 0 && (
					<div className="ngm-chip-line ngm-files">
						{documents.map((document, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: two files can share a name
							<span className="ngm-attached" key={index}>
								<Chip>{document.name}</Chip>
								{remove(ui('Remove {name}', { name: document.name }), () =>
									setDocuments((known) => known.filter((_, at) => at !== index)),
								)}
								{policy && (
									<span className="ngm-inline ngm-counts-as" title={ui('Counts as')}>
										<Icon path={ICONS.shield} size={14} />
										<Select
											aria-label={ui('Counts as')}
											value={documentClass(document, deps.settings.labels)}
											onChange={(event) => {
												const dataClass = event.target.value as DataClass
												setDocuments((known) =>
													known.map((each, at) => (at === index ? { ...each, dataClass } : each)),
												)
											}}
										>
											{DATA_CLASSES.map((each) => (
												<option key={each} value={each}>
													{ui(CLASS_WORDS[each])}
												</option>
											))}
										</Select>
									</span>
								)}
								{document.scanned && (
									<span className="ngm-muted">
										{ui('Read from a scan: check names and figures.')}
									</span>
								)}
								{(document.unreadPages ?? 0) > 0 && (
									<span className="ngm-muted">
										{document.unreadPages === 1
											? ui('1 page could not be read.')
											: ui('{n} pages could not be read.', { n: document.unreadPages ?? 0 })}
									</span>
								)}
								{document.truncated ? (
									<span className="ngm-muted">
										{ui('Very long: only the first part of the file can be read.')}
									</span>
								) : (
									document.text.length > chat.documentLimit && (
										<span className="ngm-muted">
											{ui('Long: it reads the parts closest to each message.')}
										</span>
									)
								)}
							</span>
						))}
					</div>
				)}
				{personalFound.length > 0 && (
					<output className="ngm-chip-line ngm-policy-warning">
						<span>
							{personalFound.length > 1
								? ui(
										'This message holds an email address and a phone number, which may say who someone is.',
									)
								: personalFound[0] === 'email'
									? ui('This message holds an email address, which may say who someone is.')
									: ui('This message holds a phone number, which may say who someone is.')}{' '}
							{ui(
								'Your AI-use policy treats personal data differently, but this conversation does not count as personal.',
							)}
						</span>
						<Button disabled={chat.busy} onClick={() => void chat.setCountsAs('personal')}>
							{ui('Count it as personal')}
						</Button>
					</output>
				)}
				{countsAs && (
					<div className="ngm-chip-line ngm-policy-warning">
						<span className="ngm-muted">
							{ui('You said this conversation counts as: {class}.', {
								class: ui(CLASS_WORDS[countsAs]),
							})}
						</span>
						<Button
							variant="quiet"
							disabled={chat.busy}
							onClick={() => void chat.setCountsAs(undefined)}
						>
							{ui('Undo')}
						</Button>
					</div>
				)}
				{/* Said before anything is typed, with the way there, not only after a failed send. */}
				{!deps.settings.model && onChooseModel && (
					<div className="ngm-chip-line ngm-no-model">
						<span>{ui('No model yet, so nothing can be answered.')}</span>
						<Button variant="primary" onClick={onChooseModel}>
							{ui('Choose a model')}
						</Button>
					</div>
				)}
				{status && <output className="ngm-muted ngm-policy-status">{status}</output>}
				{(canLeave || keepHere) && (
					<div className="ngm-chip-line ngm-policy-warning">
						<label className="ngm-tool-switch">
							<Checkbox
								disabled={chat.busy}
								checked={keepHere}
								onChange={(event) => void chat.setKeepHere(event.target.checked)}
							/>
							<span>{ui('Keep this one on this computer')}</span>
						</label>
					</div>
				)}
				{voice.status.kind !== 'idle' && !(onCard && voice.status.kind === 'getting-ready') && (
					<output className="ngm-voice-line">
						{voice.status.kind === 'listening' && <VoiceWave levels={voice.levels} />}
						{voice.status.kind === 'listening'
							? welcome('Listening… {time}. Press the microphone again to write it down.', {
									time: clock(Date.now() - voice.status.since),
								})
							: voice.status.kind === 'writing'
								? welcome('Writing down what you said…')
								: voice.status.progress
									? welcome('Getting voice ready: {received} of {total}', {
											received: formatBytes(voice.status.progress.receivedBytes),
											total: formatBytes(voice.status.progress.totalBytes),
										})
									: welcome('Getting voice ready…')}
					</output>
				)}
				{voice.problem && (
					<p className="ngm-error" role="alert">
						{voice.problem}
					</p>
				)}
				{voice.needsSetup && !onCard && !skillAsks && (
					<Dialog
						title={ui('Speak instead of typing')}
						onClose={voice.dismissSetup}
						actions={
							<>
								<Button onClick={voice.dismissSetup}>{welcome('Cancel')}</Button>
								<Button
									variant="primary"
									onClick={() => voice.needsSetup && void voice.setUp(voice.needsSetup)}
								>
									{welcome('Download {size}', { size: formatBytes(voice.needsSetup.sizeBytes) })}
								</Button>
							</>
						}
					>
						<p>
							{welcome(
								'To turn what you say into text on this computer, NGOmate needs a voice model: a one-time download of {size}. After that it works without the internet.',
								{ size: formatBytes(voice.needsSetup.sizeBytes) },
							)}
						</p>
						<p className="ngm-muted">
							{welcome(
								'What you say is turned into text here and then dropped. Nothing is recorded or sent anywhere. You can change or remove it under Built-in tools.',
							)}
						</p>
					</Dialog>
				)}
				{!chat.busy && !answering && !task && linksInText.length > 0 && (
					<div className="ngm-chip-line ngm-links-found">
						<span className="ngm-muted">
							{navigator.onLine === false
								? ui('You are offline, so links cannot be read now. Your model still answers.')
								: followsOnSend
									? ui('{n} links found. Sending reads each one and answers in a table.', {
											n: linksInText.length,
										})
									: linksInText.length === 1
										? ui('1 link found.')
										: ui('{n} links found.', { n: linksInText.length })}
						</span>
						<Button
							variant="quiet"
							disabled={navigator.onLine === false && !followsOnSend}
							onClick={() => {
								if (followsOnSend) return void submit(undefined, true)
								const pasted = text.trim()
								setText('')
								void chat.followPasted(pasted)
							}}
						>
							{followsOnSend
								? ui('Send as text only')
								: linksInText.length === 1
									? ui('Follow it and answer')
									: ui('Follow them and answer')}
						</Button>
					</div>
				)}
				{/* One frame for the text and its actions, so no row of buttons sits under it. */}
				<div className="ngm-composer-box" ref={composerBox}>
					<TextArea
						aria-label={ui('Message')}
						value={text}
						rows={1}
						placeholder={
							answering
								? knowing.step.at === 'adding'
									? ui('Paste notes or a link, then press Enter')
									: ui('Answer here, or press the microphone')
								: task
									? task.ask
									: ui('Write a message')
						}
						onChange={(event) => setText(event.target.value)}
						onKeyDown={onKey}
					/>
					<div className="ngm-composer-actions">
						{voice.available && (
							<Button
								variant="quiet"
								className={`ngm-icon-button${voice.status.kind === 'listening' ? ' ngm-listening' : ''}`}
								aria-label={
									voice.status.kind === 'listening' ? ui('Stop and write it down') : ui('Speak')
								}
								aria-pressed={voice.status.kind === 'listening'}
								title={
									voice.status.kind === 'listening'
										? ui('Stop and write it down')
										: ui('Speak instead of typing')
								}
								disabled={voice.status.kind === 'writing' || voice.status.kind === 'getting-ready'}
								onClick={() => void voice.press()}
							>
								<Icon path={voice.status.kind === 'listening' ? ICONS.stop : ICONS.mic} />
							</Button>
						)}
						<Button
							variant="quiet"
							className="ngm-icon-button"
							aria-label={ui('Attach document')}
							title={ui('Attach a document')}
							onClick={attach}
							disabled={chat.busy}
						>
							<Icon path={ICONS.attach} />
						</Button>
						{chat.busy ? (
							<Button
								className="ngm-icon-button"
								aria-label={ui('Stop')}
								title={ui('Stop')}
								onClick={chat.stop}
							>
								<Icon path={ICONS.stop} />
							</Button>
						) : (
							<Button
								type="submit"
								variant="primary"
								className="ngm-icon-button"
								aria-label={ui('Send')}
								title={ui('Send (Enter)')}
							>
								<Icon path={ICONS.send} />
							</Button>
						)}
					</div>
				</div>
			</form>
		</div>
	)
}
