import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import {
	type JobStore,
	type MemoryStore,
	type SkillFile,
	type TaskFile,
	TeamConflict,
	type TeamStore,
	connectMcpToolSource,
	createOpenAiCompatibleClient,
	fetchPublic,
	parseJobState,
	parseTeamFile,
	serializeTeamFile,
} from '@ngomate/core'
import {
	type Conversation,
	DEFAULT_SETTINGS,
	FIRST_SETTINGS,
	type FilesHost,
	type ModelHost,
	type NgomateHost,
	type OwnTaskStore,
	type PickedDocument,
	type Settings,
	type TeamHost,
	type TextFileStore,
	type VoiceHost,
	type WakeHost,
} from '@ngomate/ui'
import { Channel, invoke } from '@tauri-apps/api/core'
import { fetch as tauriFetch } from '@tauri-apps/plugin-http'

const MAX_PDF_BYTES = 25 * 1024 * 1024
/**
 * A public page, with each redirect checked as the first address was (a page may not send the reader to
 * this computer or its network). Headers, which may hold a key, go only to the address first asked for.
 */
const fetchPage = (url: string, timeoutMs: number, headers?: Record<string, string>) => {
	const first = new URL(url).origin
	return fetchPublic(
		(next) =>
			tauriFetch(next, {
				headers: new URL(next).origin === first ? headers : undefined,
				signal: AbortSignal.timeout(timeoutMs),
				maxRedirections: 0,
			}),
		url,
	)
}
const call = <T>(command: string, args?: Record<string, unknown>) =>
	invoke<T>(`plugin:ngomate|${command}`, args)

type Entry = { name: string; updatedAt: number | null; bytes: number }

const toIso = (millis: number | null) => (millis ? new Date(millis).toISOString() : null)

const memory: MemoryStore = {
	async list() {
		const entries = await call<Entry[]>('store_list', { area: 'memory' })
		return entries.map((entry) => ({
			name: entry.name,
			updatedAt: toIso(entry.updatedAt),
			chars: entry.bytes,
		}))
	},
	read: (name) => call<string | null>('store_read', { area: 'memory', name }),
	write: (name, text) => call('store_write', { area: 'memory', name, text }),
	remove: (name) => call('store_remove', { area: 'memory', name }),
}

/** Changes to one job's state, one after another: a run's result and a click on Pause must not cross. */
const jobQueue = new Map<string, Promise<unknown>>()
function oneAtATime<T>(id: string, work: () => Promise<T>): Promise<T> {
	const before = jobQueue.get(id) ?? Promise.resolve()
	const next = before.then(work, work)
	const settled = next.catch(() => {})
	jobQueue.set(id, settled)
	void settled.then(() => {
		if (jobQueue.get(id) === settled) jobQueue.delete(id)
	})
	return next
}

const jobs: JobStore = {
	async list() {
		const entries = await call<Entry[]>('store_list', { area: 'jobs' })
		return Promise.all(
			entries.map(async (entry) => {
				const [text, state] = await Promise.all([
					call<string | null>('store_read', { area: 'jobs', name: entry.name }),
					call<string | null>('store_read', { area: 'job-states', name: entry.name }),
				])
				return { id: entry.name, text: text ?? '', state: parseJobState(state) }
			}),
		)
	},
	write: (id, text) => call('store_write', { area: 'jobs', name: id, text }),
	replace: (id, text) =>
		oneAtATime(id, async () => {
			if ((await call<string | null>('store_read', { area: 'jobs', name: id })) === null)
				throw new Error('This job is not there any more.')
			await call('store_write', { area: 'jobs', name: id, text })
		}),
	update: (id, change) =>
		oneAtATime(id, async () => {
			// A job deleted meanwhile keeps no state, or a new job of the same name would take it over.
			const file = await call<string | null>('store_read', { area: 'jobs', name: id })
			if (file === null) return null
			const text = await call<string | null>('store_read', { area: 'job-states', name: id })
			const next = change(parseJobState(text))
			if (!next) return null
			await call('store_write', {
				area: 'job-states',
				name: id,
				text: JSON.stringify(next, null, 2),
			})
			return next
		}),
	remove: (id) =>
		oneAtATime(id, async () => {
			// The file first: a state without its file is never written again (see update), and the next job
			// of that name writes its own.
			await call('store_remove', { area: 'jobs', name: id })
			await call('store_remove', { area: 'job-states', name: id })
		}),
}

type TeamEntry = { name: string; version: string; updatedAt: number | null; bytes: number }
type TeamRead = { text: string; version: string }
type Written = { version: string | null; conflict: boolean }

const teamStore: TeamStore = {
	async list(area) {
		const entries = await call<TeamEntry[]>('team_list', { area })
		return entries.map((entry) => ({ ...entry, updatedAt: toIso(entry.updatedAt) }))
	},
	read: (area, name) => call<TeamRead | null>('team_read', { area, name }),
	async write(area, name, text, expected) {
		const written = await call<Written>('team_write', { area, name, text, expected })
		if (written.conflict) throw new TeamConflict(area, name)
		return { version: written.version }
	},
	async remove(area, name, expected) {
		const written = await call<Written>('team_remove', { area, name, expected })
		if (written.conflict) throw new TeamConflict(area, name)
	},
	async readTeamFile() {
		const read = await call<TeamRead | null>('team_file_read')
		return read ? parseTeamFile(read.text) : null
	},
}

/** A team whose notes and tasks sit in a folder the team's own sync app shares. */
const team: TeamHost = {
	teams: () => call('teams'),
	switchTo: (id) => call('team_switch', { id }),
	label: (name) => call('team_label', { name }),
	location: () => call('team_location'),
	chooseFolder: () => call<string | null>('team_folder_choose'),
	use: (location, secret) => call('team_use', { location, secret: secret ?? null }),
	forget: () => call('team_forget'),
	noteCopies: (id) => ({
		load: () => call('team_note_copies_load', { id }),
		save: (notes) => call('team_note_copies_save', { id, notes }),
	}),
	nextcloudLogin: {
		start: (server) => call('nextcloud_login_start', { server }),
		wait: (pollUrl, token) => call('nextcloud_login_wait', { pollUrl, token }),
	},
	store: teamStore,
	async readTeamFile() {
		const read = await call<TeamRead | null>('team_file_read')
		return read ? { team: parseTeamFile(read.text), version: read.version } : null
	},
	async writeTeamFile(file, expected) {
		const written = await call<Written>('team_file_write', {
			text: serializeTeamFile(file),
			expected,
		})
		if (written.conflict) throw new TeamConflict('notes', 'the team settings')
	},
}

const models: ModelHost = {
	info: () => call('model_info'),
	async download(id, onProgress) {
		const channel = new Channel<Parameters<typeof onProgress>[0]>()
		channel.onmessage = onProgress
		await call('model_download', { id, onProgress: channel })
	},
	cancelDownload: (id) => call('model_cancel_download', { id }),
	remove: (id) => call('model_remove', { id }),
	importFile: (id) => call('model_import', { id }),
	chooseFolder: () => call('model_folder_choose'),
	resetFolder: () => call('model_folder_reset'),
	start: (id) => call('runtime_start', { id }),
	stop: () => call('runtime_stop'),
}

/** Where jobs write results as files: a folder the person picks, new files only. */
const files: FilesHost = {
	chooseFolder: () => call('folder_choose'),
	writeNew: (folder, name, text) => call('file_write_new', { folder, name, text }),
	writeFolder: (folder, name, files) =>
		call('file_write_tree', { folder, name, files: files.map((file) => [file.path, file.text]) }),
}

/** Starting NGOmate for jobs at their times while it is closed, through the system's own scheduler. */
const wake: WakeHost = {
	set: (times) => call('wake_set', { times }),
	startedForJobs: () => call('wake_started_for_jobs'),
	doneWithJobs: () => call('wake_done_with_jobs'),
}

/** Voice input with Whisper, built into the plugin. Its models download like the chat models. */
const voice: VoiceHost = {
	info: () => call('voice_info'),
	prepare: (id) => call('voice_prepare', { id }),
	download: models.download,
	cancelDownload: models.cancelDownload,
	remove: models.remove,
	// Sent as raw bytes, the samples as they are: as JSON numbers a minute of speech is megabytes of text.
	transcribe: (id, samples, language) =>
		invoke<string>(
			'plugin:ngomate|voice_transcribe',
			new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength),
			{
				headers: {
					'x-voice-model': encodeURIComponent(id),
					...(language ? { 'x-voice-language': language } : {}),
				},
			},
		),
	add: () => call('voice_add'),
}

/** A connector that is a program on this computer, speaking MCP over its input and output. */
export function programTransport(id: string, command: string, args: string[]): Transport {
	const transport: Transport = {
		async start() {
			const onLine = new Channel<string>()
			onLine.onmessage = (line) => {
				if (!line.trim()) return
				try {
					transport.onmessage?.(JSON.parse(line) as JSONRPCMessage)
				} catch (err) {
					transport.onerror?.(err instanceof Error ? err : new Error(String(err)))
				}
			}
			const onClose = new Channel<null>()
			onClose.onmessage = () => transport.onclose?.()
			await call('addon_start', { id, command, args, onLine, onClose })
		},
		send: (message) => call('addon_send', { id, line: JSON.stringify(message) }),
		close: () => call('addon_stop', { id }),
	}
	return transport
}

/** Far more than any task needs; a bigger file in the tasks folder is not read. */
const TASK_FILE_MAX_BYTES = 200_000

/** Files of one kind in the app's own folder, as text, one per id. */
function textFiles(area: string, maxBytes = TASK_FILE_MAX_BYTES): TextFileStore {
	return {
		async list() {
			const entries = await call<Entry[]>('store_list', { area })
			// One file that cannot be read, or is far too long, is listed as broken rather than hiding all the others.
			const read = await Promise.all(
				entries.map(async (entry) => ({
					id: entry.name,
					text:
						entry.bytes > maxBytes
							? ''
							: await call<string | null>('store_read', { area, name: entry.name }).catch(() => ''),
				})),
			)
			return read.flatMap((entry) =>
				entry.text === null ? [] : [{ id: entry.id, text: entry.text }],
			)
		},
		write: (id, text) => call('store_write', { area, name: id, text }),
		remove: (id) => call('store_remove', { area, name: id }),
	}
}

/** Tasks the person made, as Markdown files beside their notes. */
const ownTasks: OwnTaskStore = textFiles('tasks')
/** Skills the person made or took in, and runs not yet finished. */
const ownSkills = textFiles('skills')
const skillRuns = textFiles('skill-runs')
/** Languages a person added: one .po file each, in the folder the app keeps for them. */
// A whole language is some 170 KB of text, so these may be bigger than a task. Same limit as the ui's LANGUAGE_FILE_MAX_BYTES.
const languages = textFiles('languages', 1_000_000)

/** Everything the interface needs from a Tauri window with the plugin installed. */
export function createTauriHost(options: {
	appName: string
	tasks: TaskFile[]
	skills?: SkillFile[]
}): NgomateHost {
	return {
		...options,
		memory,
		jobs,
		ownTasks,
		ownSkills,
		skillRuns,
		languages,
		voice,
		files,
		wake,
		models,
		team,
		async loadSettings() {
			const stored = await call<string | null>('store_read', { area: 'settings', name: 'settings' })
			return stored
				? { ...DEFAULT_SETTINGS, ...(JSON.parse(stored) as Partial<Settings>) }
				: FIRST_SETTINGS
		},
		saveSettings: (settings) =>
			call('store_write', {
				area: 'settings',
				name: 'settings',
				text: JSON.stringify(settings, null, 2),
			}),
		listConversations: () => call('conversation_list'),
		async readConversation(id) {
			const text = await call<string | null>('store_read', { area: 'conversations', name: id })
			return text ? (JSON.parse(text) as Conversation) : null
		},
		writeConversation: (conversation) =>
			call('store_write', {
				area: 'conversations',
				name: conversation.id,
				text: JSON.stringify(conversation),
			}),
		removeConversation: (id) => call('store_remove', { area: 'conversations', name: id }),
		pickDocument(onReading) {
			const channel = new Channel<string>()
			channel.onmessage = (name) => onReading?.(name)
			return call<PickedDocument | null>('pick_document', { onReading: channel })
		},
		// Raw bytes rather than JSON: a file of tens of megabytes would otherwise become a list of numbers.
		readDroppedDocument: async (file) =>
			invoke<PickedDocument>(
				'plugin:ngomate|read_dropped_document',
				new Uint8Array(await file.arrayBuffer()),
				{ headers: { 'x-file-name': encodeURIComponent(file.name) } },
			),
		saveDocument: (suggestedName, text) => call('save_document', { suggestedName, text }),
		saveFile: (suggestedName, bytes) =>
			invoke<boolean>('plugin:ngomate|save_file', bytes, {
				headers: { 'x-file-name': encodeURIComponent(suggestedName) },
			}),
		// A page that needs its scripts, read in a hidden private window: see rust/reader.rs.
		browsePage: (url) => call<string>('browse_page', { url }),
		async fetchPdfText(url) {
			const response = await fetchPage(url, 30_000)
			if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}.`)
			const size = Number(response.headers.get('content-length') ?? 0)
			if (size > MAX_PDF_BYTES) throw new Error('This PDF is too big to read here.')
			const bytes = new Uint8Array(await response.arrayBuffer())
			if (bytes.length > MAX_PDF_BYTES) throw new Error('This PDF is too big to read here.')
			// %PDF-, checked before anything is handed to the reader.
			if (![0x25, 0x50, 0x44, 0x46].every((byte, at) => bytes[at] === byte))
				throw new Error('This is not a PDF.')
			const document = await invoke<PickedDocument>('plugin:ngomate|read_dropped_document', bytes, {
				headers: { 'x-file-name': encodeURIComponent('page.pdf') },
			})
			return document.text
		},
		async fetchText(url, headers) {
			const response = await fetchPage(url, 20_000, headers)
			if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}.`)
			return response.text()
		},
		managedPolicy: () => call<string | null>('managed_policy'),
		policyRecord: {
			read: () => call<string | null>('store_read', { area: 'settings', name: 'policy-record' }),
			write: (text) => call('store_write', { area: 'settings', name: 'policy-record', text }),
		},
		createModelClient(baseUrl, model, apiKey) {
			return createOpenAiCompatibleClient({
				baseUrl,
				model,
				apiKey,
				temperature: 0.3,
				fetch: tauriFetch as typeof fetch,
				// Asked of servers that think unless told not to. Those that do not know it ignore it.
				extraBody: { reasoning_effort: 'none' },
			})
		},
		async connectAddon(addon) {
			if (addon.connection.kind === 'command') {
				return connectMcpToolSource({
					// A process per connection: a second one must not end a run still using the first.
					transport: programTransport(
						`${addon.id}-${crypto.randomUUID()}`,
						addon.connection.command,
						addon.connection.args,
					),
					clientName: options.appName,
				})
			}
			if (addon.connection.kind === 'builtin')
				throw new Error('A connector that comes with the app is not reached over the network.')
			const token = await call<string | null>('secret_get', { name: `addon:${addon.id}` })
			return connectMcpToolSource({
				url: addon.connection.url,
				fetch: tauriFetch as typeof fetch,
				clientName: options.appName,
				getAccessToken: token ? async () => token : undefined,
			})
		},
		getSecret: (name) => call('secret_get', { name }),
		setSecret: (name, value) => call('secret_set', { name, value }),
		deleteSecret: (name) => call('secret_delete', { name }),
	}
}
