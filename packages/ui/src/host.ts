import type {
	ChatMessage,
	DataClass,
	FigureProblem,
	JobStore,
	MemoryStore,
	ModelClient,
	ModelTiming,
	PolicyAction,
	PolicyFile,
	SkillFile,
	TaskFile,
	TeamFile,
	TeamNoteCopies,
	TeamStore,
	ToolSource,
	ToolTiming,
} from '@ngomate/core'
import type { Draft } from './drafts.js'
import type { StoredLayout } from './layout.js'
import type { StandIn } from './standIns.js'

/** One model the app offers. Sizes in bytes. */
export type ModelEntry = {
	id: string
	name: string
	vendor: string
	license: string
	sizeBytes: number
	minRamGb: number
	installed: boolean
	/** Bytes already downloaded when a download stopped partway. */
	partialBytes: number
	/** A download running now, also when this window did not start it. */
	download: DownloadProgress | null
}

export type ModelInfo = {
	models: ModelEntry[]
	ramGb: number
	/** Memory free right now. */
	freeRamGb: number
	freeDiskBytes: number
	runningId: string | null
	/** Where models are kept. */
	folder: string
	/** False when the chosen folder is on a drive that is not connected. */
	folderAvailable: boolean
	folderIsDefault: boolean
}

export type DownloadProgress = {
	id: string
	receivedBytes: number
	totalBytes: number
	phase: 'downloading' | 'verifying'
}

/**
 * One time a day, a week or a month at which this computer starts NGOmate without a window to run jobs:
 * hours and minutes on this computer's own clock. `weekday` 0 is Sunday; `day` is of the month.
 */
export type WakeTime = { hour: number; minute: number; weekday?: number; day?: number }

/** Starts NGOmate at set times when it is closed: launchd, Task Scheduler or a systemd timer. */
export interface WakeHost {
	/** Replaces every time set before: an empty list removes the helper. */
	set(times: WakeTime[]): Promise<void>
	/** This run was started for jobs, without a window: it closes once they are done. */
	startedForJobs(): Promise<boolean>
	/** Closes the app, unless a window was opened meanwhile. */
	doneWithJobs(): Promise<void>
}

export interface FilesHost {
	/** Asks the person for a folder. Null if they cancel. */
	chooseFolder(): Promise<string | null>
	/** Writes a new file, never over one there: a taken name gets a number. Resolves to the name it got. */
	writeNew(folder: string, name: string, text: string): Promise<string>
	/** Writes a new folder of text files at their relative paths, never into one that is there. Resolves to its name. */
	writeFolder?(
		folder: string,
		name: string,
		files: { path: string; text: string }[],
	): Promise<string>
}

export type VoiceInfo = {
	models: ModelEntry[]
	/** The size that suits this computer: fetched on the first press of the microphone. */
	recommended: string
	freeDiskBytes: number
}

/**
 * Voice input: speech turned into text on this computer. The recording is 16 kHz mono samples; it is
 * turned into text and not kept. A host without it leaves this out, and there is no microphone button.
 */
export interface VoiceHost {
	info(): Promise<VoiceInfo>
	download(id: string, onProgress: (progress: DownloadProgress) => void): Promise<void>
	cancelDownload(id: string): Promise<void>
	remove(id: string): Promise<void>
	/** Listens for `language` when one is given; otherwise for whichever it hears. */
	transcribe(id: string, samples: Float32Array, language?: string): Promise<string>
	/**
	 * Lets the person add a speech model from their own files, such as one trained for their language.
	 * Resolves to its id, or null if they picked nothing. Left out, only the listed ones can be used.
	 */
	add?(): Promise<string | null>
	/** Loads a model ahead of use, while the person speaks. Optional: transcribing loads it anyway. */
	prepare?(id: string): Promise<void>
	/** Records from the microphone. Left out, the window records itself, as a browser does. */
	record?(): Promise<Recording>
}

/**
 * A recording under way: stopped, it gives its 16 kHz mono samples; cancelled, nothing. `level` is how
 * loud it is right now, from 0 (silence) to 1, so the window can show it is hearing something.
 */
export type Recording = { stop(): Promise<Float32Array>; cancel(): void; level?(): number }

/** The local model runtime. A host without one, such as a browser preview, leaves this out. */
export interface ModelHost {
	info(): Promise<ModelInfo>
	download(id: string, onProgress: (progress: DownloadProgress) => void): Promise<void>
	cancelDownload(id: string): Promise<void>
	remove(id: string): Promise<void>
	/** Installs a model file the person picks, for example from a USB stick. False if they cancel. */
	importFile(id: string): Promise<boolean>
	/** Reuses a model already running. `contextTokens` is how much that model can hold at once. */
	/** Asks for a folder and offers to move the models there. False if the person cancels. */
	chooseFolder(): Promise<boolean>
	/** Back to the usual folder, with the same offer. */
	resetFolder(): Promise<void>
	/**
	 * `searchKnowledgeFirst`: in chat, search a connected knowledge base before every message rather than
	 * when the model asks, for a model that seldom asks.
	 */
	start(id: string): Promise<{
		baseUrl: string
		apiKey: string
		contextTokens: number
		searchKnowledgeFirst?: boolean
	}>
	stop(): Promise<void>
}

/** The connectors that come with the app, and run in it. */
export type BuiltinConnectorId =
	| 'web-read'
	| 'web-browse'
	| 'tables'
	| 'web-search'
	| 'kobo'
	| 'feeds'
	| 'sheets'

export type AddonConnection =
	| {
			kind: 'builtin'
			id: BuiltinConnectorId /** The service's address, for one that can be self-hosted. */
			server?: string
	  }
	| { kind: 'http'; url: string }
	| { kind: 'command'; command: string; args: string[] }

export type Addon = {
	id: string
	name: string
	connection: AddonConnection
	enabled: boolean
	/** Tools that delete or archive stay hidden unless the person turns this on. */
	allowDestructive: boolean
	/** Tools the person turned off. Each tool left on costs tokens when it is relevant. */
	disabledTools?: string[]
	/** The person's own note on it, such as that the service bills per use. */
	note?: string
}

export type ModelChoice =
	| { kind: 'local'; id: string }
	/** A model server the person runs themselves. Its key, if any, is the secret `model-server`. */
	| { kind: 'server'; baseUrl: string; model: string }

export type Settings = {
	model: ModelChoice | null
	addons: Addon[]
	/** Show an answer once it is complete, rather than as it is written. Off unless chosen. */
	wholeAnswers?: boolean
	/** The tabs and panes open when the app was last used, opened again on the next launch. */
	layout?: StoredLayout
	/** The name this person goes by in a team, shown to the others as information only. */
	yourName?: string
	/** The sidebar is folded to a strip of icons. */
	sidebarCollapsed?: boolean
	/** Conversations kept at the top of the sidebar, by id, in the order pinned. */
	pinned?: string[]
	/** The panel of chats, tasks and jobs on the right is folded to a strip. */
	workCollapsed?: boolean
	/** Which list that panel shows. */
	workGroup?: 'chats' | 'tasks' | 'jobs'
	/** The version of each team task this person last ran, by team and task, so a change is shown. */
	teamTasksSeen?: Record<string, string>
	/** Chats where a task or job is being made in words and is not saved yet, by conversation id. */
	drafts?: Record<string, 'task' | 'job'>
	/** The chat each task or job was made in, by its key, so it can be changed in words there again. */
	madeIn?: Record<string, string>
	/**
	 * The person's language, as a code such as `sw` or a regional one such as `pt-BR`. Speech is heard as
	 * its language and answers are written in it. Without one, both follow what the person says or writes.
	 */
	language?: string
	/** The person said not now to telling about their work. */
	aboutDismissed?: boolean
	/** The welcome cards are read out loud, for someone who does not read. */
	readAloud?: boolean
	/** The voice model chosen under Built-in tools; without one, the size that suits the computer. */
	voiceModel?: string
	/** Jobs this computer starts NGOmate for at their time when the app is closed, by key. */
	jobWake?: Record<string, true>
	/** The AI-use policy this person keeps to on this computer. Without one, nothing is held back. */
	policy?: PolicyFile
	/** How sensitive what is in each place is, for the policy. Unlabelled is internal. */
	labels?: PolicyLabels
	/** This computer's random id for its counts in a team's storage (`teamCounts.ts`); never a name. */
	countsId?: string
	/** The person turned the AI-use policy off; without this, Standard applies (`DEFAULT_POLICY`). */
	policyOff?: boolean
	/** The questions about what each place holds were answered or put off, so they are not asked again. */
	labelsAsked?: boolean
}

/** Labels sit on a few places, set once, never on single items. */
export type PolicyLabels = {
	/** This person's own notes. */
	notes?: DataClass
	/** A newly attached document, until it is labelled otherwise. */
	documents?: DataClass
	/** Each team's notes and tasks, by the team's id on this computer. */
	teams?: Record<string, DataClass>
	/** What each connector's results count as, by the connector's id. */
	connectors?: Record<string, DataClass>
}

/** Where a person's own tasks are kept: one Markdown file each, named by the task's id. */
export interface TextFileStore {
	list(): Promise<{ id: string; text: string }[]>
	write(id: string, text: string): Promise<void>
	remove(id: string): Promise<void>
}
export type OwnTaskStore = TextFileStore

export const DEFAULT_SETTINGS: Settings = { model: null, addons: [] }

/**
 * What a first start begins with: the web page reader, because pasted links are followed without asking
 * for anything. It needs no account and only reads. A person who removes it keeps it removed, since
 * these are used only when nothing has been saved yet.
 */
export const FIRST_SETTINGS: Settings = {
	...DEFAULT_SETTINGS,
	addons: [
		{
			id: 'addon-web-read',
			name: 'Read a web page',
			connection: { kind: 'builtin', id: 'web-read' },
			enabled: true,
			allowDestructive: false,
		},
	],
}

export type Conversation = {
	id: string
	title: string
	updatedAt: string
	messages: ChatMessage[]
	/** Attached documents, in full. Each message reads again what it needs from them. */
	documents?: PickedDocument[]
	/** What to show beside an answer, keyed by the answer's position in `messages`. */
	notices: Record<number, AnswerNotice>
	/**
	 * What a question's run changed outside the chat, by tool name, keyed by the question's position.
	 * Removing those messages does not undo it, and the person is told so.
	 */
	changes?: Record<number, string[]>
	/** When each message was sent or answered, keyed by position. Missing on messages kept before this. */
	times?: Record<number, string>
	/** The ready-made task a question was asked through, by its id, keyed by position. So Retry can use it. */
	tasks?: Record<number, string>
	/** A task or job being made in this chat, shown as a card above it until it is saved or discarded. */
	draft?: Draft
	/** Every class of data the conversation has held, for the policy: once in it, it stays in it. */
	classes?: DataClass[]
	/**
	 * What the person confirmed, as the AI-use policy asked: data up to this class may leave, to the model
	 * server too when `model`. A later message holding more, or going further, is asked about again.
	 */
	reviewedFor?: ReviewedFor
	/** The person chose to keep this conversation on this computer, policy or not. */
	keepHere?: true
	/** What the person said this conversation counts as; they can take it back. */
	countsAs?: DataClass
	/** Who the conversation is about and the stand-ins sent instead. Never leaves this computer. */
	standIns?: StandIn[]
	/** What the person chose to send as it is when asked, so it is not offered again. */
	sentAsIs?: string[]
}

/** What a yes before leaving covered. */
export type ReviewedFor = { dataClass: DataClass; model: boolean }

/** What the AI-use policy did, or would have done, about an answer. */
export type PolicyNotice = {
	/** What leaving gets under the policy: kept on the local model, confirmed first, or refused. */
	action: PolicyAction
	/** The most sensitive class in the conversation, which decided it. */
	dataClass: DataClass
	/** What would have left the computer: the conversation to a model server, a call to a connector. */
	where: ('model' | 'connector')[]
	/** The policy only watches: nothing was held back. */
	observed: boolean
	/** The template the policy was made from when this was decided. */
	template?: string
	/** The model on this computer that answered instead of the model server. */
	localModel?: string
}

export type AnswerNotice = {
	/** What the AI-use policy did, or would have done, about this answer. */
	policy?: PolicyNotice
	/** Kept on this computer because the person chose so, answered by this model when it was not theirs. */
	keptHere?: { model?: string }
	/** Documents this answer drew on that were read from a scan. */
	fromScan?: string[]
	/** Documents with pages that could not be read, so this answer lacks what is on them. */
	pagesLeftOut?: string[]
	/** How many details that say who someone is went out as stand-ins. */
	tookOut?: number
	unsourcedDates: string[]
	unsourcedLinks: string[]
	checkFigures: boolean
	/** Figures the material does not back. Missing on answers saved before this check existed. */
	figureProblems?: FigureProblem[]
	stopped: string | null
	/** The conversation had grown too long, so the model did not see its beginning. */
	earlierLeftOut?: boolean
	/** Documents only partly read for this answer. */
	partlyRead?: string[]
	/** Files too long to read to the end, so part of them was not even searched. */
	neverRead?: string[]
	/** The answer reached the length limit. */
	cutOff?: boolean
	/** Tools relevant to the request that there was no room to offer. */
	toolsDidNotFit?: string[]
	/** Entries of a connected knowledge base the model was given passages from. */
	knowledgeEntries?: string[]
	/** A connected knowledge base did not answer, so this answer was written without it. */
	knowledgeUnavailable?: boolean
	/** Where the wait for this answer went. Missing on answers kept before this was measured. */
	timing?: AnswerTiming
}

export type AnswerTiming = {
	/** From pressing Send until the first word showed; null when none did. */
	firstWordMs: number | null
	totalMs: number
	/** Waiting for the model to be ready, which includes loading it when it was not running. */
	startMs: number
	/** The knowledge search made before the model was asked; null when none was. */
	knowledgeMs: number | null
	toolMs: number
	/** Each tool call. Missing on answers kept before this was measured. */
	toolCalls?: ToolTiming[]
	modelCalls: ModelTiming[]
	/**
	 * How long the app was out of sight while answering: a computer may slow a hidden window down.
	 * Missing on answers kept before this was measured.
	 */
	hiddenMs?: number
}

export type PickedDocument = {
	name: string
	text: string
	/** The file had more than could be read. */
	truncated: boolean
	/** Read by text recognition from pictures of pages, where mistakes look like facts. */
	scanned?: boolean
	/** PDF pages that are pictures or blank to the reader, and are missing from the text. */
	unreadPages?: number
	/** How sensitive it is, for the policy. Without one, the label for documents, else internal. */
	dataClass?: DataClass
}

/** A newer version of the app that the host can install. */
export type AvailableUpdate = {
	version: string
	/** What changed, as the release describes it. */
	notes: string | null
	/** Downloads and installs it, then restarts the app. Progress from 0 to 1, or null when unknown. */
	install(onProgress: (fraction: number | null) => void): Promise<void>
}

/** Where a team keeps its notes and tasks. Addresses and names only: secrets stay with the host. */
export type TeamLocation =
	| { type: 'folder'; path: string }
	/** A connector offering the team memory tools, by its id under Connectors. */
	| { type: 'connector'; addonId: string }
	| { type: 's3'; endpoint: string; region: string; bucket: string; accessKeyId: string }
	| { type: 'webdav'; url: string; user: string }

/** A team this person is in, as the host keeps it. */
export type TeamMembership = {
	id: string
	/** The team's name as last read, so the switcher can name a team it cannot reach right now. */
	name: string | null
	location: TeamLocation
	/** False when the storage did not refuse a write over a changed note when it was tested. */
	refusesOverwrites: boolean
}

/**
 * The teams this person is in, one of them active. A host without it leaves this out, and the app is
 * for one person. The host keeps the locations itself: the interface asks it to choose one, never
 * hands it a path. Adding a team makes it the active one; everything else acts on the active one.
 */
export interface TeamHost {
	teams(): Promise<{ active: string | null; teams: TeamMembership[] }>
	switchTo(id: string): Promise<void>
	/** Remembers the active team's name for the switcher. */
	label(name: string): Promise<void>
	location(): Promise<TeamLocation | null>
	/** Asks for a team's shared folder and adds that team. Null when the person cancels. */
	chooseFolder(): Promise<string | null>
	/**
	 * Uses storage reached over the network or a connector. With a secret, the host checks it can list
	 * the notes before keeping anything, and keeps the secret in the keychain.
	 */
	use(location: Exclude<TeamLocation, { type: 'folder' }>, secret?: string): Promise<void>
	/**
	 * Leaves the active team on this computer and forgets its secret, going back to the team active
	 * before. The team's files stay where they are.
	 */
	forget(): Promise<void>
	/** The host's own storage: a folder, S3 or WebDAV. A connector is reached by the app instead. */
	store: TeamStore
	/** The team file with the version it was read at, for changing it. */
	readTeamFile(): Promise<{ team: TeamFile; version: string } | null>
	/** Throws `TeamConflict` when the file is no longer the version read. */
	writeTeamFile(team: TeamFile, expected: string | null): Promise<void>
	/**
	 * Copies of one team's notes kept on this computer between starts, by version, so a new start fetches
	 * only the notes that changed. Removed when the team is forgotten. Without it, every start reads all.
	 */
	noteCopies?(teamId: string): TeamNoteCopies
	/**
	 * Nextcloud's own sign-in, in the person's browser: `start` gives the page to open, `wait` returns
	 * once they have signed in, with a password Nextcloud made for this app. A host without it leaves
	 * them out, and a WebDAV password is typed instead.
	 */
	nextcloudLogin?: {
		start(server: string): Promise<{ loginUrl: string; pollUrl: string; token: string }>
		wait(
			pollUrl: string,
			token: string,
		): Promise<{ server: string; loginName: string; appPassword: string }>
	}
	/**
	 * For a host that opens `ngomate://join` links: calls back with each link, including one the app
	 * was started with. Returns a function that stops listening. Without it, invites are pasted.
	 */
	onInvite?(listener: (link: string) => void): () => void
}

/** A command from the host's own menus, such as the macOS menu bar. */
export type MenuCommand =
	| { type: 'new-conversation'; beside: boolean }
	| { type: 'close-tab' }
	| { type: 'attach' }
	| { type: 'show'; page: 'chat' | 'model' | 'addons' | 'memory' | 'team' }
	| { type: 'switch-team'; id: string }
	| { type: 'add-team' }
	| { type: 'copy-invite' }
	| { type: 'check-updates' }
	| { type: 'toggle-sidebar' }
	| { type: 'toggle-work' }
	| { type: 'find' }

/** What the host's menus show that only the interface knows. */
export type MenuState = {
	teams: { id: string; name: string | null }[]
	activeId: string | null
	canInvite: boolean
	/** So the View menu can say Show Sidebar or Hide Sidebar. */
	sidebarCollapsed: boolean
	/** And Show Your Work or Hide Your Work. */
	workCollapsed: boolean
}

/**
 * What a host app provides. The interface knows nothing about Tauri or any backend, so the same
 * components can sit in any window that fills this in.
 */
export interface NgomateHost {
	appName: string
	/** Image addresses of the app's mark for a light and a dark background, shown beside its name. */
	logo?: { light: string; dark: string }
	tasks: TaskFile[]
	/** Guided skills: step by step, one question at a time. A host without any leaves them out. */
	skills?: SkillFile[]
	memory: MemoryStore
	loadSettings(): Promise<Settings>
	saveSettings(settings: Settings): Promise<void>
	/** Reads a public page as text, past the window's limits on where it may fetch from. */
	fetchText?(url: string, headers?: Record<string, string>): Promise<string>
	/**
	 * The text of a PDF at a web address, read on this computer. Throws when it is not a PDF, is too big, or
	 * has no text a reader can get.
	 */
	fetchPdfText?(url: string): Promise<string>
	/**
	 * Opens a public page in a hidden browser window, waits for its scripts, and returns the page's HTML as it
	 * stands then. Read only: nothing on the page is clicked or typed into.
	 */
	browsePage?(url: string): Promise<string>
	/**
	 * The AI-use policy an organisation set for this computer in a system folder, as text; null when there
	 * is none. It is a ceiling like a team's, and nothing in the app can change it.
	 */
	managedPolicy?(): Promise<string | null>
	/** The local record of what the AI-use policy held back, as text; kept on this computer only. */
	policyRecord?: { read(): Promise<string | null>; write(text: string): Promise<void> }
	listConversations(): Promise<{ id: string; title: string; updatedAt: string }[]>
	readConversation(id: string): Promise<Conversation | null>
	writeConversation(conversation: Conversation): Promise<void>
	removeConversation(id: string): Promise<void>
	/**
	 * Null when the person cancels. `onReading` is told the name once a file is chosen and is being
	 * read.
	 */
	pickDocument(onReading?: (name: string) => void): Promise<PickedDocument | null>
	/**
	 * Reads a file the person dropped on the chat. A host without it leaves this out, and there is no
	 * drop target.
	 */
	readDroppedDocument?(file: File): Promise<PickedDocument>
	/**
	 * Saves a file that is not plain text, such as a Word file. False when the person cancels. A host
	 * without it offers Markdown only.
	 */
	saveFile?(suggestedName: string, bytes: Uint8Array): Promise<boolean>
	/** False when the person cancels. */
	saveDocument(suggestedName: string, text: string): Promise<boolean>
	/** For a server the person picks by address. */
	createModelClient(baseUrl: string, model: string, apiKey?: string): ModelClient
	connectAddon(addon: Addon): Promise<ToolSource>
	getSecret(name: string): Promise<string | null>
	setSecret(name: string, value: string): Promise<void>
	deleteSecret(name: string): Promise<void>
	models?: ModelHost
	team?: TeamHost
	/**
	 * Tasks that run on a schedule while the app is open. A host without it leaves this out, and there
	 * are no jobs.
	 */
	jobs?: JobStore
	/** Tasks the person made. A host without it leaves this out, and only built-in and team tasks show. */
	ownTasks?: OwnTaskStore
	/** Skills the person made or took in, one SKILL.md each. Left out, only the ones that ship show. */
	ownSkills?: TextFileStore
	/** Skills started and not finished, so they can be picked up again. Left out, a closed skill is gone. */
	skillRuns?: TextFileStore
	/** Languages the person added: a gettext .po file each, named by its language code. Left out, only the built-in ones. */
	languages?: TextFileStore
	voice?: VoiceHost
	/** Files a job writes its results to, in a folder the person chose. Left out, jobs write notes only. */
	files?: FilesHost
	/** Starting NGOmate for a job at its time. Left out, jobs run only while the app is open. */
	wake?: WakeHost
	/** Tells the person something finished while they may be looking elsewhere, as the system does. */
	notify?(title: string, body: string): void
	/** For a host with menus of its own: their commands, and what to show in them. */
	menu?: {
		onCommand(listener: (command: MenuCommand) => void): () => void
		update(state: MenuState): void
	}
	/**
	 * For a host that can update itself: a newer version, or null when there is none. Nothing is
	 * installed until the person chooses to. A host that cannot update leaves this out.
	 */
	checkForUpdate?(): Promise<AvailableUpdate | null>
}
