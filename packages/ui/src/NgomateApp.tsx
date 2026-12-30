import {
	DEFAULT_TEAM_LIMITS,
	type PolicyFile,
	type PromptDefinition,
	type TaskFile,
	TeamConflict,
	ceilingPolicy,
	createTeamJobStore,
	destinationNote,
	isDue,
	isTimeZone,
	jobId,
	saveTeamTask,
	serializeTaskFile,
} from '@ngomate/core'
import {
	type CSSProperties,
	Fragment,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import { RowActions } from './ActionMenu.js'
import { AddonsPanel } from './AddonsPanel.js'
import { Chat, type ChatMaking, type ChatStart } from './Chat.js'
import { MakeChooser } from './DraftCard.js'
import { JobDialog, noteNameProblem, toolOptions } from './JobDialog.js'
import { PolicyPanel } from './PolicyPanel.js'
import { ProfileMenu } from './ProfileMenu.js'
import { SettingsPage, type SettingsSection } from './Settings.js'
import { TabBar, startConversationDrag } from './TabBar.js'
import { type TableRequest, TableTab } from './TableView.js'
import { TaskDialog, type TaskForm } from './TaskDialog.js'
import { TeamPanel } from './TeamPanel.js'
import { ToolsPanel } from './ToolsPanel.js'
import { UpdateNotice } from './UpdateNotice.js'
import { type FoundText, type WorkDraft, WorkPanel, type WorkTask, matches } from './WorkPanel.js'
import {
	type Draft,
	type JobDraft,
	NEW_TASK,
	type TaskDraft,
	draftFromJob,
	draftFromTask,
	emptyDraft,
	jobFromDraft,
	keepFormSettings,
	taskFromDraft,
} from './drafts.js'
import { type ExportFormat, chatDocument, saveExport } from './export.js'
import { useNoStrayFileDrop } from './fileDrop.js'
import { makeId, promptLabel } from './format.js'
import { DEFAULT_SETTINGS, type MenuCommand, type NgomateHost, type Settings } from './host.js'
import { ICONS, Icon } from './icons.js'
import {
	type Layout,
	MAX_PANES,
	activeId,
	closeTab,
	focusTab,
	openBeside,
	openTab,
	placeTab,
	replaceActive,
	restoreLayout,
	singleLayout,
	storeLayout,
} from './layout.js'
import { MemoryPanel, ModelPanel } from './panels.js'
import {
	DEFAULT_PRIMITIVES,
	type NgomatePrimitives,
	type NgomateTheme,
	PrimitivesProvider,
	themeVariables,
	usePrimitives,
} from './primitives.js'
import { selectAllInConversation } from './select-all.js'
import { skillAsTask, useSkillList } from './skillTasks.js'
import { monthOf, teamCounts } from './teamCounts.js'
import { listConnectorTools } from './useChat.js'
import { useIdleUnload } from './useIdleUnload.js'
import { useJobs } from './useJobs.js'
import { OWN_TASK_PREFIX, isOwnTask, useOwnTasks } from './useOwnTasks.js'
import { type TeamTask, useTeam } from './useTeam.js'
import { wakeList, wakeTimeOf } from './wakeTimes.js'
import { UiWords, useUi } from './words/context.js'
import { addLanguage, directionOf, welcomeLanguage, wordsFor } from './words/index.js'
import {
	LANGUAGE_FILE_MAX_BYTES,
	type LanguageFileResult,
	codeOfLanguageFile,
	readLanguagePack,
} from './words/pack.js'

/** The conversations, the notes, or the settings. */
/** A page of what is set up once, open in a tab like a conversation. */
type Page = SettingsSection | 'memory'
const PAGE_PREFIX = 'page:'
/** Below this, both panels open leave the conversation too little room. */
const NARROW_WINDOW = '(max-width: 1000px)'
/** Below this a pane's text and tables are no longer readable. */
const MIN_PANE_WIDTH = 280

/**
 * How many panes can stand side by side in the element; 0 until it is known. Counted rather than the
 * width kept, so dragging the window redraws the app only when the answer changes.
 */
function usePanesThatFit(element: HTMLElement | null) {
	const [fit, setFit] = useState(0)
	useEffect(() => {
		if (!element || typeof ResizeObserver !== 'function') return
		const observer = new ResizeObserver(([entry]) => {
			const width = entry?.contentRect.width ?? 0
			// Hidden behind a settings page it has no width: what was known stands.
			if (width) setFit(Math.max(1, Math.floor(width / MIN_PANE_WIDTH)))
		})
		observer.observe(element)
		return () => observer.disconnect()
	}, [element])
	return fit
}
const PAGE_TITLES: Record<Page, string> = {
	you: 'You',
	model: 'Model',
	addons: 'Connectors',
	tools: 'Built-in tools',
	policy: 'AI-use policy',
	memory: 'Notes',
	team: 'Teams',
	about: 'About',
}
const pageTab = (page: Page) => `${PAGE_PREFIX}${page}`
/** A table from an answer, open in a tab of its own: the conversation and the answer's place in it. */
const TABLE_PREFIX = 'table:'
const tableTab = (conversationId: string, index: number) =>
	`${TABLE_PREFIX}${conversationId}:${index}`
function tableOf(id: string | undefined): { conversationId: string; index: number } | null {
	if (!id?.startsWith(TABLE_PREFIX)) return null
	const rest = id.slice(TABLE_PREFIX.length)
	const split = rest.lastIndexOf(':')
	const index = Number(rest.slice(split + 1))
	return split > 0 && Number.isInteger(index) && index >= 0
		? { conversationId: rest.slice(0, split), index }
		: null
}
function pageOf(id: string | undefined): Page | null {
	const page = id?.startsWith(PAGE_PREFIX) ? id.slice(PAGE_PREFIX.length) : null
	return page && page in PAGE_TITLES ? (page as Page) : null
}

const newestFirst = <T extends { updatedAt: string }>(listed: T[]) =>
	[...listed].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

type ConnectorPrompt = PromptDefinition & {
	/** The connector it comes from, as named under Connectors. */
	source: string
	run: (args: Record<string, string>) => Promise<string>
}

function PromptForm({
	prompt,
	onCancel,
	onReady,
}: { prompt: ConnectorPrompt; onCancel: () => void; onReady: (text: string) => void }) {
	const { Button, Input } = usePrimitives()
	const ui = useUi()
	const [values, setValues] = useState<Record<string, string>>({})
	const [problem, setProblem] = useState<string | null>(null)
	return (
		<form
			className="ngm-form ngm-card"
			onSubmit={async (event) => {
				event.preventDefault()
				try {
					onReady(await prompt.run(values))
				} catch (err) {
					setProblem(err instanceof Error ? err.message : String(err))
				}
			}}
		>
			<strong>{promptLabel(prompt)}</strong>
			{prompt.arguments.map((argument) => (
				<label key={argument.name}>
					{argument.description || argument.name}
					<Input
						required={argument.required}
						value={values[argument.name] ?? ''}
						onChange={(event) => setValues({ ...values, [argument.name]: event.target.value })}
					/>
				</label>
			))}
			{problem && (
				<p className="ngm-error" role="alert">
					{problem}
				</p>
			)}
			<div className="ngm-row">
				<Button type="submit" variant="primary">
					{ui('Use')}
				</Button>
				<Button onClick={onCancel}>{ui('Cancel')}</Button>
			</div>
		</form>
	)
}

export type NgomateAppProps = {
	host: NgomateHost
	/** Inside another app, which already shows its own name. */
	embedded?: boolean
	/** Colors and fonts. Anything left out comes from a parent element. */
	theme?: NgomateTheme
	/** The host's own controls, for any it wants to replace. */
	primitives?: Partial<NgomatePrimitives>
}

export function NgomateApp({ theme, primitives, ...props }: NgomateAppProps) {
	const merged = useMemo(() => ({ ...DEFAULT_PRIMITIVES, ...primitives }), [primitives])
	const root = useRef<HTMLDivElement>(null)
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (root.current) selectAllInConversation(event, root.current)
		}
		document.addEventListener('keydown', onKey)
		return () => document.removeEventListener('keydown', onKey)
	}, [])
	return (
		<PrimitivesProvider value={merged}>
			<div ref={root} className="ngm-app" style={themeVariables(theme) as CSSProperties}>
				<AppContent {...props} root={root} />
			</div>
		</PrimitivesProvider>
	)
}

function AppContent({
	host,
	embedded = false,
	root,
}: Pick<NgomateAppProps, 'host' | 'embedded'> & { root: RefObject<HTMLDivElement | null> }) {
	const { Button, Dialog } = usePrimitives()
	useNoStrayFileDrop(Boolean(host.readDroppedDocument))
	const [exportProblem, setExportProblem] = useState<string | null>(null)
	const [settings, setSettings] = useState<Settings | null>(null)
	const [layout, setLayout] = useState<Layout>(() => singleLayout(makeId('chat')))
	const [conversations, setConversations] = useState<
		{ id: string; title: string; updatedAt: string }[]
	>([])
	// For the conversation it was meant for only: other tabs stay as they are.
	const [start, setStart] = useState<{ id: string; begin: ChatStart } | null>(null)
	const [prompts, setPrompts] = useState<ConnectorPrompt[]>([])
	const [openPrompt, setOpenPrompt] = useState<ConnectorPrompt | null>(null)
	// A team task anyone in the team can change is shown before it runs for the first time after a change.
	const [checkTask, setCheckTask] = useState<TeamTask | null>(null)
	// An invite link opened from outside, waiting for the person on the Team page.
	const [incomingInvite, setIncomingInvite] = useState<string | null>(null)
	const openPageRef = useRef<(page: Page) => void>(() => {})
	useEffect(
		() =>
			host.team?.onInvite?.((link) => {
				setIncomingInvite(link)
				openPageRef.current('team')
			}),
		[host],
	)

	// The kept layout is saved again only once it has been read, or the fresh one would replace it.
	const [restored, setRestored] = useState(false)

	const refreshConversations = useCallback(async () => {
		setConversations(newestFirst(await host.listConversations()))
	}, [host])

	useEffect(() => {
		let current = true
		Promise.all([host.loadSettings(), host.listConversations()]).then(([loaded, listed]) => {
			if (!current) return
			setSettings(loaded)
			setConversations(newestFirst(listed))
			const kept = restoreLayout(loaded.layout, (id) => {
				const table = tableOf(id)
				return (
					pageOf(id) !== null ||
					listed.some((saved) => saved.id === (table ? table.conversationId : id))
				)
			})
			if (kept) setLayout(kept)
			setRestored(true)
		})
		return () => {
			current = false
		}
	}, [host])

	const updateSettings = useCallback(
		(next: Settings) => {
			setSettings(next)
			host.saveSettings(next)
		},
		[host],
	)

	// Saved when the person changes it, not for what was just opened.
	const settingsRef = useRef(settings)
	settingsRef.current = settings
	const keptLayout = useRef<string | null>(null)
	useEffect(() => {
		const current = settingsRef.current
		if (!restored || !current) return
		const layoutNow = storeLayout(layout)
		const json = JSON.stringify(layoutNow)
		const before = keptLayout.current
		keptLayout.current = json
		if (before !== null && before !== json) updateSettings({ ...current, layout: layoutNow })
	}, [layout, restored, updateSettings])

	// Languages the person added as .po files: read once, then the screens are said again in them.
	const [addedLanguages, setAddedLanguages] = useState(0)
	const chosen = useRef(new Set<string>())
	// What is saved is read before the first screen, so a saved language is not shown in English first.
	const [languagesRead, setLanguagesRead] = useState(!host.languages)
	useEffect(() => {
		let current = true
		host.languages
			?.list()
			.then((entries) => {
				let added = 0
				// Many files are no language list: the first few are read.
				const found = entries.slice(0, 40).map((entry) => ({
					entry,
					code: codeOfLanguageFile(`${entry.id}.po`, entry.text),
				}))
				// The file the app wrote (sw.po) is read last, so it wins over a copy such as "sw (1).po"
				// whatever order the disk lists them in.
				found.sort(
					(a, b) =>
						Number(a.entry.id === a.code) - Number(b.entry.id === b.code) ||
						a.entry.id.localeCompare(b.entry.id),
				)
				for (const { entry, code } of found) {
					// A file chosen while this was reading is the newer one.
					if (!code || chosen.current.has(code)) continue
					const pack = readLanguagePack(code, entry.text)
					if (!pack) continue
					addLanguage(pack.language, pack.words)
					added++
				}
				if (current && added) setAddedLanguages((count) => count + 1)
			})
			.catch(() => {})
			.finally(() => setLanguagesRead(true))
		// A slow disk does not keep the app waiting for long.
		const waited = setTimeout(() => setLanguagesRead(true), 1500)
		return () => {
			current = false
			clearTimeout(waited)
		}
	}, [host])
	// biome-ignore lint/correctness/useExhaustiveDependencies: a language added while the app starts changes the words
	const ui = useMemo(
		() => wordsFor(welcomeLanguage(settings?.language)),
		[settings?.language, addedLanguages],
	)
	const direction = directionOf(welcomeLanguage(settings?.language))
	useEffect(() => {
		// Only a right-to-left language sets it: otherwise the page or app around this one decides.
		if (direction === 'rtl') root.current?.setAttribute('dir', 'rtl')
		else root.current?.removeAttribute('dir')
	}, [root, direction])
	const addons = settings?.addons
	// biome-ignore lint/correctness/useExhaustiveDependencies: asks again when connectors change
	useEffect(() => {
		const enabled =
			addons?.filter((addon) => addon.enabled && addon.connection.kind !== 'builtin') ?? []
		if (!enabled.length) {
			setPrompts([])
			return
		}
		let current = true
		;(async () => {
			const found: ConnectorPrompt[] = []
			for (const addon of enabled) {
				try {
					const source = await host.connectAddon(addon)
					try {
						for (const prompt of (await source.listPrompts?.()) ?? []) {
							found.push({
								...prompt,
								source: addon.name,
								run: async (args) => {
									const connected = await host.connectAddon(addon)
									try {
										return (await connected.getPrompt?.(prompt.name, args)) ?? ''
									} finally {
										await connected.close()
									}
								},
							})
						}
					} finally {
						await source.close()
					}
				} catch {
					// A connector that is down is reported when a message uses it.
				}
			}
			if (current) setPrompts(found)
		})()
		return () => {
			current = false
		}
	}, [host, JSON.stringify(addons)])

	const models = host.models
	// Whatever is chosen now: a local model used earlier still has to go.
	const idleBusy = useIdleUnload(models ? () => models.stop() : undefined)
	// Conversations being answered now: a job waits until none is.
	const chatsBusy = useRef(0)
	const onBusyChange = useCallback(
		(busy: boolean) => {
			chatsBusy.current = Math.max(0, chatsBusy.current + (busy ? 1 : -1))
			idleBusy(busy)
		},
		[idleBusy],
	)

	const getModel = useCallback(async () => {
		const choice = settings?.model
		if (!choice) throw new Error(ui('Choose a model first, under Model.'))
		if (choice.kind === 'server') {
			const key = await host.getSecret('model-server')
			return { client: host.createModelClient(choice.baseUrl, choice.model, key ?? undefined) }
		}
		if (!host.models)
			throw new Error(ui('This app cannot run a local model. Choose a model server under Model.'))
		// Asked every time: the host reuses a running model, and restarts one that has died.
		const { baseUrl, apiKey, contextTokens, searchKnowledgeFirst } = await host.models.start(
			choice.id,
		)
		return {
			client: host.createModelClient(baseUrl, choice.id, apiKey),
			contextTokens,
			searchKnowledgeFirst,
		}
	}, [host, settings?.model, ui])

	// For a conversation the AI-use policy keeps here while a model server is chosen: the largest
	// downloaded model the computer has memory for, or none.
	const getLocalModel = useCallback(async () => {
		if (!host.models) return null
		const info = await host.models.info()
		const fits = info.models
			.filter((model) => model.installed)
			.sort((a, b) => b.sizeBytes - a.sizeBytes)
		const pick = fits.find((model) => model.minRamGb <= info.ramGb) ?? fits.at(-1)
		if (!pick) return null
		const { baseUrl, apiKey, contextTokens, searchKnowledgeFirst } = await host.models.start(
			pick.id,
		)
		return {
			client: host.createModelClient(baseUrl, pick.id, apiKey),
			contextTokens,
			searchKnowledgeFirst,
			name: pick.name,
		}
	}, [host])

	const team = useTeam(host, settings?.addons)
	const teamNotes = team.notes

	// What each conversation and note says, read for Find the first time it searches and again only
	// once it changed. Kept in this window only.
	const readForFind = useRef(new Map<string, { version: string; text: string }>())
	const findIn = useCallback(
		async (query: string): Promise<FoundText> => {
			const cache = readForFind.current
			const textOf = async (key: string, version: string, read: () => Promise<string>) => {
				const kept = cache.get(key)
				if (kept?.version === version) return kept.text
				const text = await read().catch(() => '')
				cache.set(key, { version, text })
				return text
			}
			const chats: string[] = []
			for (const conversation of conversations) {
				const text = await textOf(`chat:${conversation.id}`, conversation.updatedAt, async () => {
					const full = await host.readConversation(conversation.id)
					return (full?.messages ?? [])
						.filter((message) => message.role === 'user' || message.role === 'assistant')
						.map((message) => message.content ?? '')
						.join('\n')
				})
				if (matches(query, conversation.title, text)) chats.push(conversation.id)
			}
			const notes: FoundText['notes'] = []
			for (const note of await host.memory.list().catch(() => [])) {
				const text = await textOf(
					`note:${note.name}`,
					`${note.updatedAt}/${note.chars}`,
					async () => (await host.memory.read(note.name)) ?? '',
				)
				if (matches(query, note.name, text)) notes.push({ name: note.name, team: false })
			}
			// Team notes through the read a conversation uses: kept copies, only changed notes fetched.
			for (const note of (await teamNotes?.readAll().catch(() => [])) ?? []) {
				if (matches(query, note.name, note.text)) notes.push({ name: note.name, team: true })
			}
			return { chats, notes }
		},
		[host, conversations, teamNotes],
	)
	// Two teams can each have a task file of the same name.
	const seenKey = (item: TeamTask) => `${team.activeId}/${item.task.id}`
	const teamAddonId = team.location?.type === 'connector' ? team.location.addonId : undefined
	const teamTasks = useMemo(() => team.tasks.map((item) => item.task), [team.tasks])
	// This computer's random id for its counts in a team, made the first time one is written; never a name.
	// Kept in a ref as well, so two answers before the next render share one id rather than make two.
	const madeCountsId = useRef<string | null>(null)
	const countsId = useCallback(() => {
		const current = settingsRef.current
		if (current?.countsId) return current.countsId
		if (madeCountsId.current) return madeCountsId.current
		const id = crypto.randomUUID()
		madeCountsId.current = id
		if (current) updateSettings({ ...current, countsId: id })
		return id
	}, [updateSettings])
	// This month's AI-use policy counts across the team, for the person accountable for the policy. The
	// store is the active team's, so another team gets its counts read again.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the active team decides what the store holds
	const teamCountsNow = useCallback(async () => {
		if (!host.team) return { computers: 0, counts: { kept: 0, asked: 0, stopped: 0, watched: 0 } }
		return teamCounts(host.team.store, monthOf(new Date().toISOString()))
	}, [host, team.activeId])
	// The organisation's policy for this computer, read once: it lives in a system folder.
	const [managedPolicy, setManagedPolicy] = useState<PolicyFile | undefined>()
	// Looked for once at start; no job runs before, or it could run without the organisation's policy.
	const [managedChecked, setManagedChecked] = useState(!host.managedPolicy)
	useEffect(() => {
		host
			.managedPolicy?.()
			.then((text) => text !== null && setManagedPolicy(ceilingPolicy(text)))
			// The host reports a file it cannot read as text that fails to parse, which counts as Strict;
			// a failing call says nothing about a file being there, so it imposes nothing.
			.catch((err) =>
				console.error('The policy set for this computer could not be looked for:', err),
			)
			.finally(() => setManagedChecked(true))
	}, [host])
	const deps = useMemo(
		() => ({
			host,
			settings: settings ?? DEFAULT_SETTINGS,
			getModel,
			getLocalModel,
			onSaved: refreshConversations,
			onBusyChange,
			managedPolicy,
			countsId,
			team: teamNotes
				? {
						notes: teamNotes,
						tasks: teamTasks,
						addonId: teamAddonId,
						id: team.activeId ?? undefined,
						policy: team.file?.policy,
					}
				: undefined,
		}),
		[
			host,
			settings,
			getModel,
			getLocalModel,
			refreshConversations,
			onBusyChange,
			teamNotes,
			teamTasks,
			teamAddonId,
			team.activeId,
			team.file?.policy,
			managedPolicy,
			countsId,
		],
	)

	// A job keeps the model loaded while it runs, without counting as a conversation it would wait for.
	const own = useOwnTasks(host)
	// The built-in tasks and the person's own: what a chat or a job can run, beside the team's.
	// The guided skills too, as the reminders a job can make: they are not listed as ready-made tasks.
	const skillList = useSkillList(host, settings?.workGroup)
	const skillTasks = useMemo(() => skillList.map(skillAsTask), [skillList])
	const allTasks = useMemo(
		() => [...host.tasks, ...own.tasks, ...skillTasks],
		[host.tasks, own.tasks, skillTasks],
	)
	// Set once the conversation list's own delete is defined, further down.
	const removeRunRef = useRef<(id: string) => Promise<void>>(async () => {})
	const teamConnectors = useMemo(
		() => (team.file?.connectors ?? []).map((item) => item.url),
		[team.file?.connectors],
	)
	// A job runs only once every policy it is held to is known: the organisation's and the team's.
	const policiesKnown = managedChecked && (!team.activeId || team.fileRead)
	const jobDeps = useMemo(
		() =>
			settings && policiesKnown
				? {
						chat: { ...deps, onBusyChange: idleBusy },
						tasks: allTasks,
						teamTasks: team.tasks,
						teamId: team.activeId ?? undefined,
						teamConnectors,
					}
				: null,
		[settings, policiesKnown, deps, idleBusy, allTasks, team.tasks, team.activeId, teamConnectors],
	)
	// A team shares jobs only on S3 or WebDAV, where a write over a changed file is refused at the
	// storage itself: that is what lets one member's computer claim a run. A synced folder only refuses
	// on this computer's copy, which the others' sync apps see minutes later, and a connector's team tools
	// hold notes and tasks only.
	const teamLimits = useRef(DEFAULT_TEAM_LIMITS)
	teamLimits.current = team.file?.limits ?? DEFAULT_TEAM_LIMITS
	const sharedStorage = team.location?.type === 's3' || team.location?.type === 'webdav'
	// biome-ignore lint/correctness/useExhaustiveDependencies: the active team decides which jobs these are
	const teamJobStore = useMemo(
		() =>
			team.store && team.refusesOverwrites && sharedStorage
				? createTeamJobStore(team.store, () => teamLimits.current)
				: null,
		// Made again only for another team: the host's store is one object for every team, and the team
		// file, read anew on every refresh, must not restart a run.
		[team.store, team.refusesOverwrites, sharedStorage, team.activeId],
	)
	const jobs = useJobs(
		host,
		jobDeps,
		() => chatsBusy.current > 0,
		teamJobStore,
		// Written into shared team files, so it stays English.
		settings?.yourName?.trim() || 'Someone',
		(ids) => {
			// Deleted one by one, as from the list, so a tab or pin of one goes with it.
			for (const id of ids) void removeRunRef.current(id).catch(() => {})
		},
	)

	// The times this computer starts NGOmate for its jobs, kept in step with the jobs: worked out again
	// from each job's next date whenever they change, and only once the jobs have been read, so a start
	// with nothing read yet never removes the helper.
	const lastWake = useRef<string | null>(null)
	useEffect(() => {
		const wake = host.wake
		if (!wake || !settings || !jobs.loaded) return
		const times = wakeList(
			jobs.list.flatMap((item) =>
				settings.jobWake?.[item.key] && item.job && item.state && !item.state.paused
					? [wakeTimeOf(item.job.schedule, new Date(item.state.nextDue))]
					: [],
			),
		)
		const said = JSON.stringify(times)
		if (said === lastWake.current) return
		lastWake.current = said
		wake.set(times).catch((err) => {
			lastWake.current = null
			console.error('The times to start NGOmate for jobs could not be set:', err)
		})
	}, [host, settings, jobs.loaded, jobs.list])

	// Started by the helper for jobs, without a window: closes once nothing is due, after a moment for the
	// team's jobs to be read; at most after the longest a run may take.
	const [forJobs, setForJobs] = useState(false)
	useEffect(() => {
		host.wake?.startedForJobs().then(setForJobs, () => {})
	}, [host])
	useEffect(() => {
		if (!forJobs || !jobs.loaded) return
		const now = new Date()
		const due =
			jobs.running !== null ||
			jobs.list.some(
				(item) => item.state && !item.state.paused && !item.claimedBy && isDue(item.state, now),
			)
		if (due) return
		const timer = setTimeout(() => void host.wake?.doneWithJobs(), 15_000)
		return () => clearTimeout(timer)
	}, [host, forJobs, jobs.loaded, jobs.running, jobs.list])
	useEffect(() => {
		if (!forJobs) return
		const timer = setTimeout(() => void host.wake?.doneWithJobs(), 45 * 60_000)
		return () => clearTimeout(timer)
	}, [host, forJobs])

	// New task or New job: say it in words, or fill in the form.
	const [chooser, setChooser] = useState<Draft['kind'] | null>(null)
	// The two forms, filled in or empty, and who waits for what was saved in them.
	type Saved = { key: string; title: string }
	const [taskForm, setTaskForm] = useState<{
		title: string
		initial?: TaskDraft
		forTeam?: boolean
		editing?: string
		editingVersion?: string | null
		done?: (saved: Saved | null) => void
	} | null>(null)
	const [jobForm, setJobForm] = useState<{
		initial?: JobDraft
		editing?: string
		done?: (saved: Saved | null) => void
	} | null>(null)
	const formSaved = useRef<Saved | null>(null)
	// A task of the person's own about to be deleted, and a job that still runs it.
	const [deleteTask, setDeleteTask] = useState<string | null>(null)
	const [deleteProblem, setDeleteProblem] = useState<string | null>(null)
	// A job held because its team task changed, waiting for the person to read the task.
	const [readJobTask, setReadJobTask] = useState<string | null>(null)
	// A team job about to be deleted for everyone, waiting for the person to confirm.
	const [deleteJob, setDeleteJob] = useState<string | null>(null)

	const saved = (id: string) => conversations.some((conversation) => conversation.id === id)
	/** A tab that holds nothing yet makes way, rather than staying open beside what comes next. */
	const showHere = (current: Layout, id: string) => {
		const shown = activeId(current)
		const blank =
			shown &&
			!saved(shown) &&
			!pageOf(shown) &&
			!tableOf(shown) &&
			!current.panes.some((pane) => pane.tabs.includes(id))
		return blank ? replaceActive(current, id) : openTab(current, id)
	}
	/** A page opens once: asked again, its tab comes to the front wherever it is. */
	const openPage = (page: Page) => setLayout((current) => showHere(current, pageTab(page)))
	/** A table opens once, and beside the conversation it came from when there is room. */
	const openTable = useCallback(
		(conversationId: string, index: number) =>
			setLayout((current) => openBeside(current, tableTab(conversationId, index))),
		[],
	)
	const [tableRequest, setTableRequest] = useState<
		(TableRequest & { conversationId: string }) | null
	>(null)
	openPageRef.current = openPage
	const [panes, setPanes] = useState<HTMLDivElement | null>(null)
	const panesThatFit = usePanesThatFit(panes)
	// Too narrow to read side by side: every tab stays on top, and the pane in use fills the width.
	const stacked = panesThatFit > 0 && panesThatFit < layout.panes.length

	const startNew = (begin: ChatStart | null = null, beside = false) => {
		const id = makeId('chat')
		setLayout((current) => (beside ? openBeside(current, id) : showHere(current, id)))
		setStart(begin ? { id, begin } : null)
	}

	const show = (id: string, beside = false) => {
		setLayout((current) => (beside ? openBeside(current, id) : showHere(current, id)))
	}

	const focusPane = (index: number) =>
		setLayout((current) =>
			index === current.focused
				? current
				: focusTab(current, index, current.panes[index]?.active ?? ''),
		)

	const close = (id: string) =>
		setLayout((current) => closeTab(current, id) ?? singleLayout(makeId('chat')))

	const clearStart = useCallback(() => setStart(null), [])
	const titleOf = (id: string) => {
		const page = pageOf(id)
		if (page) return ui(PAGE_TITLES[page])
		const table = tableOf(id)
		if (table)
			return ui('Table: {name}', {
				name: conversations.find((each) => each.id === table.conversationId)?.title ?? ui('answer'),
			})
		return (
			conversations.find((conversation) => conversation.id === id)?.title ?? ui('New conversation')
		)
	}
	const shown = activeId(layout)

	// Menu commands that a page or the conversation in front carries out: each new request counts up.
	const [requests, setRequests] = useState({ attach: 0, update: 0 })
	// On a narrow window the work panel folds by itself; opened there, it stays open until the width
	// changes. What the person chose for a wide window is kept as it was.
	const [narrow, setNarrow] = useState(
		() => typeof window.matchMedia === 'function' && window.matchMedia(NARROW_WINDOW).matches,
	)
	const [openedNarrow, setOpenedNarrow] = useState(false)
	useEffect(() => {
		if (typeof window.matchMedia !== 'function') return
		const query = window.matchMedia(NARROW_WINDOW)
		const onChange = () => {
			setNarrow(query.matches)
			setOpenedNarrow(false)
		}
		query.addEventListener('change', onChange)
		return () => query.removeEventListener('change', onChange)
	}, [])
	const workFolded = settings?.workCollapsed === true || (narrow && !openedNarrow)

	// ⌘K or Ctrl+K from anywhere: the panel opens if folded and its field takes the typing.
	const [findRequest, setFindRequest] = useState(0)
	const requestFind = useCallback(() => {
		const current = settingsRef.current
		if (current?.workCollapsed) updateSettings({ ...current, workCollapsed: false })
		setOpenedNarrow(true)
		setFindRequest((count) => count + 1)
	}, [updateSettings])
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
				event.preventDefault()
				requestFind()
			}
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [requestFind])
	// For the Team page, which may only open because of it: carried out once there, then cleared.
	const [teamAction, setTeamAction] = useState<'add' | 'copy-invite' | null>(null)
	const ask = (what: keyof typeof requests) =>
		setRequests((current) => ({ ...current, [what]: current[what] + 1 }))
	/** Changes a setting on top of the newest ones, so a menu command or a quick second click loses nothing. */
	const patchSettings = useCallback(
		(change: (current: Settings) => Partial<Settings>) => {
			const current = settingsRef.current
			if (current) updateSettings({ ...current, ...change(current) })
		},
		[updateSettings],
	)
	/**
	 * A .po file the person chose: kept in the languages folder so it is there next time, added now, and
	 * chosen. Says what is wrong with a file that is not a language, and keeps nothing of it.
	 */
	const addLanguageFile = useCallback(
		async (file: File): Promise<LanguageFileResult> => {
			if (file.size > LANGUAGE_FILE_MAX_BYTES) return { ok: false, problem: 'big' }
			const text = await file.text().catch(() => null)
			if (text === null) return { ok: false, problem: 'read' }
			const code = codeOfLanguageFile(file.name, text)
			if (!code) return { ok: false, problem: 'code' }
			const pack = readLanguagePack(code, text)
			if (!pack) return { ok: false, problem: 'words' }
			try {
				await host.languages?.write(code, text)
			} catch {
				return { ok: false, problem: 'save' }
			}
			chosen.current.add(code)
			addLanguage(pack.language, pack.words)
			setAddedLanguages((count) => count + 1)
			patchSettings(() => ({ language: code }))
			return { ok: true, name: pack.language.label, credit: pack.credit }
		},
		[host, patchSettings],
	)
	const toggleSidebar = useCallback(
		() => patchSettings((current) => ({ sidebarCollapsed: !current.sidebarCollapsed })),
		[patchSettings],
	)
	const toggleWork = () => {
		if (!narrow) return patchSettings((current) => ({ workCollapsed: !current.workCollapsed }))
		if (!workFolded) return setOpenedNarrow(false)
		setOpenedNarrow(true)
		if (settingsRef.current?.workCollapsed) patchSettings(() => ({ workCollapsed: false }))
	}
	const onMenu = useRef<(command: MenuCommand) => void>(() => {})
	onMenu.current = (command) => {
		switch (command.type) {
			case 'new-conversation':
				return startNew(null, command.beside)
			case 'close-tab':
				return shown ? close(shown) : undefined
			case 'attach':
				return ask('attach')
			case 'show':
				if (command.page === 'chat') {
					// The newest conversation open, or a new one.
					const chat = [...opened.current].reverse().find((id) => !pageOf(id) && !tableOf(id))
					return chat ? show(chat) : startNew()
				}
				return openPage(command.page)
			case 'switch-team':
				return void team.switchTo(command.id)
			case 'add-team':
				openPage('team')
				return setTeamAction('add')
			case 'copy-invite':
				openPage('team')
				return setTeamAction('copy-invite')
			case 'check-updates':
				return ask('update')
			case 'toggle-sidebar':
				return toggleSidebar()
			case 'toggle-work':
				return toggleWork()
			case 'find':
				return requestFind()
		}
	}
	useEffect(() => host.menu?.onCommand((command) => onMenu.current(command)), [host])
	const menuTeams = JSON.stringify(
		team.memberships.map((membership) => ({ id: membership.id, name: membership.name })),
	)
	const canInvite = Boolean(team.file && team.location)
	const sidebarCollapsed = settings?.sidebarCollapsed === true
	useEffect(() => {
		host.menu?.update({
			teams: JSON.parse(menuTeams),
			activeId: team.activeId,
			canInvite,
			sidebarCollapsed,
			workCollapsed: workFolded,
		})
	}, [host, menuTeams, team.activeId, canInvite, sidebarCollapsed, workFolded])
	// Kept in first-opened order, so a tab moving between panes never moves its chat on the page.
	const opened = useRef<string[]>([])
	const openIds = layout.panes.flatMap((pane) => pane.tabs)
	opened.current = [
		...opened.current.filter((id) => openIds.includes(id)),
		...openIds.filter((id) => !opened.current.includes(id)),
	]
	const chatOrder = opened.current

	// Nothing is said while this lasts: the words are not known yet, and it is over in a moment.
	if (!settings || !languagesRead) return <div className="ngm-loading" aria-busy="true" />

	const mark = !embedded && host.logo && (
		<picture>
			<source srcSet={host.logo.dark} media="(prefers-color-scheme: dark)" />
			<img src={host.logo.light} alt="" />
		</picture>
	)
	const profile = (
		<ProfileMenu
			host={host}
			settings={settings}
			team={team}
			onSettings={openPage}
			onAddTeam={() => {
				openPage('team')
				setTeamAction('add')
			}}
			onCheckUpdates={() => ask('update')}
		/>
	)

	/** A button that is only an icon. Its label is what a screen reader says and the tooltip shows. */
	const iconButton = (label: string, path: string, onClick: () => void, active = false) => (
		<Button
			variant="quiet"
			className="ngm-icon-button"
			aria-label={label}
			title={label}
			active={active}
			aria-current={active ? 'page' : undefined}
			onClick={onClick}
		>
			<Icon path={path} />
		</Button>
	)

	const pinned = (settings.pinned ?? []).filter((id) => saved(id))
	const exportChat = async (id: string, format: ExportFormat) => {
		try {
			const conversation = await host.readConversation(id)
			if (!conversation) throw new Error(ui('This chat could not be read.'))
			const content = chatDocument(conversation, host.appName, ui)
			await saveExport(host, content, conversation.title, format)
		} catch (err) {
			setExportProblem(err instanceof Error ? err.message : String(err))
		}
	}

	const togglePin = (id: string) =>
		patchSettings((current) => {
			const now = current.pinned ?? []
			return { pinned: now.includes(id) ? now.filter((each) => each !== id) : [...now, id] }
		})
	const removeConversation = async (id: string) => {
		await host.removeConversation(id)
		// A draft made there goes with it, and nothing is changed in words there again.
		patchSettings((current) => {
			const { [id]: _gone, ...drafts } = current.drafts ?? {}
			return {
				drafts,
				madeIn: Object.fromEntries(
					Object.entries(current.madeIn ?? {}).filter(([, chat]) => chat !== id),
				),
			}
		})
		close(id)
		if (settings.pinned?.includes(id)) togglePin(id)
		await refreshConversations()
	}
	removeRunRef.current = removeConversation

	const runTeamTask = (item: TeamTask) => {
		if (item.version && settings.teamTasksSeen?.[seenKey(item)] === item.version) {
			startNew({ task: item.task })
		} else {
			setCheckTask(item)
		}
	}
	const runPrompt = (prompt: ConnectorPrompt) => {
		if (prompt.arguments.length) setOpenPrompt(prompt)
		else
			prompt
				.run({})
				.then((text) => startNew({ prompt: { definition: prompt, text } }))
				.catch(() => setOpenPrompt(prompt))
	}
	// ---- Making tasks and jobs, by form or in words ----

	const ownZone = Intl.DateTimeFormat().resolvedOptions().timeZone
	const everyTask = [...allTasks, ...team.tasks.map((item) => item.task)]
	const taskTitle = (id: string) => everyTask.find((task) => task.id === id)?.title
	const TEAM_TASK = 'team:'
	/**
	 * Where the chat an item was made in is remembered. A team's items carry the team, so two teams'
	 * tasks or jobs of one name never share a chat.
	 */
	const madeInKey = (kind: Draft['kind'], key: string) =>
		key.startsWith('team:') ? `${kind}:${team.activeId ?? ''}:${key}` : `${kind}:${key}`
	const forgetMadeIn = (kind: Draft['kind'], key: string) =>
		patchSettings((current) => {
			const { [madeInKey(kind, key)]: _gone, ...madeIn } = current.madeIn ?? {}
			return { madeIn }
		})
	const removeJob = (key: string) => {
		forgetMadeIn('job', key)
		setJobWake(key, false)
		return jobs.remove(key)
	}
	/** Whether this computer starts NGOmate for a job at its time: a setting of this computer only. */
	const setJobWake = (key: string, on: boolean) =>
		patchSettings((current) => {
			const { [key]: _was, ...rest } = current.jobWake ?? {}
			return { jobWake: on ? { ...rest, [key]: true } : rest }
		})

	/** Saves a task from the form or a draft: the person's own, or the team's. */
	const saveTask = async (
		form: TaskForm,
		forTeam: boolean,
		editing?: string,
		/** For a team task: its version when the change began, so a newer one is not overwritten. */
		editingVersion?: string | null,
	): Promise<Saved> => {
		const toTeam = editing ? editing.startsWith(TEAM_TASK) : forTeam
		if (toTeam) {
			const store = team.store
			if (!store) throw new Error(ui('No team is open now, so the task cannot be saved for it.'))
			const existing = editing ? team.tasks.find((item) => item.task.id === editing) : undefined
			if (editing && !existing)
				throw new Error(
					ui(
						'This task is not in the open team any more. Open that team, or make it again as a new task.',
					),
				)
			const name = existing
				? existing.task.id.slice(TEAM_TASK.length)
				: jobId(
						form.title,
						team.tasks.map((item) => item.task.id.slice(TEAM_TASK.length)),
					)
			const task = taskFromDraft(form, name)
			try {
				await saveTeamTask(
					store,
					team.file?.limits ?? DEFAULT_TEAM_LIMITS,
					name,
					serializeTaskFile(task),
					editingVersion !== undefined ? editingVersion : (existing?.version ?? null),
				)
			} catch (err) {
				if (err instanceof TeamConflict)
					throw new Error(
						existing
							? ui(
									'Someone in the team changed this task meanwhile. Open it again and redo the change.',
								)
							: ui(
									'Someone in the team has just made a task of that name. Give this one another name.',
								),
					)
				throw err
			}
			await team.refresh()
			return { key: `${TEAM_TASK}${name}`, title: task.title }
		}
		// Read anew, broken files included: a new task never takes the name of a file already there.
		const taken = await own.takenIds()
		const id =
			editing && isOwnTask(editing)
				? editing.slice(OWN_TASK_PREFIX.length)
				: jobId(form.title, taken)
		// Deleted meanwhile, from the list: a change must not quietly make it again.
		if (editing && !taken.includes(id)) throw new Error(ui('This task is not there any more.'))
		await own.save(taskFromDraft(form, id))
		return { key: `${OWN_TASK_PREFIX}${id}`, title: form.title }
	}

	/** Saves a job from a draft or the form: a new one, or a change to one there is. */
	const saveJob = async (draft: JobDraft, taskId: string, editing?: string): Promise<Saved> => {
		const item = editing ? jobs.list.find((each) => each.key === editing) : undefined
		if (editing && !item) throw new Error(ui('This job is not there any more.'))
		const forTeam = item ? item.team : Boolean(draft.forTeam) && jobs.teamAvailable
		if (!draft.inputs?.trim()) throw new Error(ui('Say what the task needs.'))
		jobTaskProblem(taskId, forTeam)
		const drafted = jobFromDraft(
			{ ...draft, forTeam },
			{
				taskId,
				taken: jobs.list.filter((each) => each.team === forTeam).map((each) => each.id),
				keepId: item?.id,
				zone: item?.job?.zone ?? (isTimeZone(ownZone) ? ownZone : 'UTC'),
				// A change keeps the team the job was made for, whichever team is open now.
				teamId: item?.job?.team ?? team.activeId,
				fromTeamTask: taskId.startsWith(TEAM_TASK),
			},
		)
		const job = keepFormSettings(drafted, item?.job ?? undefined, draft.note)
		if (job.destination.kind !== 'tool') {
			const noteProblem = noteNameProblem(destinationNote(job.destination, new Date()))
			if (noteProblem) throw new Error(noteProblem)
		}
		if (item) {
			await jobs.edit(item.key, job, teamTaskVersion(taskId))
			return { key: item.key, title: job.title }
		}
		await jobs.create(job, { team: forTeam, taskVersion: teamTaskVersion(taskId) })
		return { key: `${forTeam ? 'team' : 'own'}:${job.id}`, title: job.title }
	}

	const teamTaskVersion = (taskId: string) =>
		team.tasks.find((each) => each.task.id === taskId)?.version ?? undefined

	/**
	 * Throws when a job cannot run this task: one that is not there, or, for a team job, one of this
	 * person's own, which the other members' computers do not have.
	 */
	const jobTaskProblem = (taskId: string, forTeam: boolean) => {
		if (!everyTask.some((task) => task.id === taskId))
			throw new Error(ui('The task this job runs is not there. Pick another.'))
		if (forTeam && isOwnTask(taskId))
			throw new Error(
				ui(
					"A job for the team cannot run one of your own tasks: the others' computers do not have it. Save the task for the team first.",
				),
			)
	}

	const completeTask = (draft: TaskDraft): TaskForm => ({
		title: draft.title ?? '',
		description: draft.description ?? '',
		ask: draft.ask ?? '',
		instructions: draft.instructions ?? '',
		tools: draft.tools ?? 'none',
	})

	const making: ChatMaking | undefined =
		jobs.available || own.available
			? {
					context: {
						tasks: everyTask.map((task) => ({ id: task.id, title: task.title, ask: task.ask })),
						teamNotes: Boolean(team.notes),
						teamJobs: jobs.teamAvailable && Boolean(team.notes),
					},
					taskTitle,
					save: async (draft, onStep) => {
						if (draft.kind === 'task')
							return saveTask(completeTask(draft.task), false, draft.editing, draft.editingVersion)
						let taskId = draft.job.task ?? ''
						if (taskId === NEW_TASK) {
							// Kept in the draft at once, so trying the job again does not make the task twice.
							taskId = (await saveTask(completeTask(draft.task), false)).key
							await onStep({ ...draft, task: {}, job: { ...draft.job, task: taskId } })
						}
						return saveJob(draft.job, taskId, draft.editing)
					},
					openForm: (draft, onStep) =>
						new Promise((resolve) => {
							if (draft.kind === 'task')
								setTaskForm({
									title: draft.editing
										? ui('Change {title}', { title: taskTitle(draft.editing) ?? ui('the task') })
										: ui('New task'),
									initial: draft.task,
									editing: draft.editing,
									editingVersion: draft.editingVersion,
									forTeam: draft.editing ? draft.editing.startsWith(TEAM_TASK) : undefined,
									done: resolve,
								})
							else if (draft.job.task === NEW_TASK)
								// The job's new task first, then the job that runs it.
								setTaskForm({
									title: ui('The task for this job'),
									initial: draft.task,
									done: (task) => {
										if (!task) return resolve(null)
										// Kept in the draft at once: cancelling the job form must not leave a second
										// copy of the task to be made by Make it later.
										const next = { ...draft, task: {}, job: { ...draft.job, task: task.key } }
										void onStep(next).finally(() =>
											setJobForm({ initial: next.job, editing: draft.editing, done: resolve }),
										)
									},
								})
							else setJobForm({ initial: draft.job, editing: draft.editing, done: resolve })
						}),
					draftOf: (kind, key) => {
						if (kind === 'task') {
							const task = everyTask.find((each) => each.id === key)
							return task ? draftFromTask(task, { key, version: teamVersionOf(key) }) : undefined
						}
						const item = jobs.list.find((each) => each.key === key)
						return item?.job ? draftFromJob(item.job, item.team, key) : undefined
					},
					open: (draft) =>
						patchSettings(() => ({
							workGroup: draft.kind === 'job' ? 'jobs' : 'tasks',
							workCollapsed: false,
						})),
					titleOf: (draft) =>
						!draft.saved
							? undefined
							: draft.kind === 'task'
								? taskTitle(draft.saved)
								: jobs.list.find((each) => each.key === draft.saved)?.job?.title,
					onDraft: (conversationId, kind, saved) =>
						patchSettings((current) => {
							const { [conversationId]: was, ...rest } = current.drafts ?? {}
							return {
								drafts: kind ? { ...rest, [conversationId]: kind } : rest,
								...(saved && was
									? { madeIn: { ...current.madeIn, [madeInKey(was, saved)]: conversationId } }
									: {}),
							}
						}),
				}
			: undefined

	/** Opens a chat to make something: a new one, or the one it was made in when it is changed. */
	const makeInChat = (begin: NonNullable<ChatStart['making']>, conversationId?: string) => {
		const id = conversationId ?? makeId('chat')
		setLayout((current) => showHere(current, id))
		setStart({ id, begin: { making: begin } })
	}
	const changeInWords = (kind: Draft['kind'], key: string, draft: Draft, title: string) => {
		const madeIn = settings.madeIn?.[madeInKey(kind, key)]
		const kept = madeIn && conversations.some((conversation) => conversation.id === madeIn)
		makeInChat({ draft, title: ui('Changing {title}', { title }) }, kept ? madeIn : undefined)
	}
	/** A team task's version now, or undefined for a task of another kind. */
	const teamVersionOf = (id: string) =>
		id.startsWith(TEAM_TASK)
			? (team.tasks.find((item) => item.task.id === id)?.version ?? null)
			: undefined
	const changeTaskInWords = (task: TaskFile) =>
		changeInWords(
			'task',
			task.id,
			draftFromTask(task, { key: task.id, version: teamVersionOf(task.id) }),
			task.title,
		)
	const changeJobInWords = (key: string) => {
		const item = jobs.list.find((each) => each.key === key)
		if (item?.job) changeInWords('job', key, draftFromJob(item.job, item.team, key), item.job.title)
	}

	const copyTask = (task: TaskFile) =>
		setTaskForm({
			title: ui('Copy of {title}', { title: task.title }),
			initial: { ...draftFromTask(task).task, title: ui('{title} (copy)', { title: task.title }) },
		})
	const editTask = (task: TaskFile) =>
		setTaskForm({
			title: ui('Change {title}', { title: task.title }),
			initial: draftFromTask(task).task,
			editing: task.id,
			editingVersion: teamVersionOf(task.id),
			forTeam: task.id.startsWith(TEAM_TASK),
		})
	const taskActions = (task: TaskFile, mine: boolean, ofTeam: boolean) => [
		...(mine || ofTeam
			? [
					{
						label: ui('Change in chat'),
						ai: true,
						onClick: () => changeTaskInWords(task),
					},
					{
						label: ui('Edit'),
						onClick: () => editTask(task),
					},
				]
			: []),
		...(own.available
			? [
					{
						label: ui('Copy and change'),
						onClick: () => copyTask(task),
					},
				]
			: []),
		...(mine
			? [
					{
						label: ui('Delete'),
						onClick: () => setDeleteTask(task.id),
					},
				]
			: []),
	]

	const draftRows: WorkDraft[] = Object.entries(settings.drafts ?? {}).flatMap(([id, kind]) => {
		const conversation = conversations.find((each) => each.id === id)
		// Read from a settings file anyone can edit: only what this app writes is listed.
		return conversation && (kind === 'task' || kind === 'job')
			? [{ id, kind, title: conversation.title }]
			: []
	})

	const taskGroups: { title: string; tasks: WorkTask[] }[] = [
		{
			title: ui('Skills, step by step'),
			tasks: skillList.map((skill) => ({
				key: `skill:${skill.id}`,
				label: skill.title,
				text: skill.title,
				title: skill.description,
				run: () => startNew({ skill: skill.id }),
				actions: jobs.available
					? [
							{
								label: ui('Remind me to do this…'),
								onClick: () => setJobForm({ initial: { task: `skill:${skill.id}` } }),
							},
						]
					: undefined,
			})),
		},
		{
			title: ui('Yours'),
			tasks: own.tasks.map((task) => ({
				key: task.id,
				label: task.title,
				text: task.title,
				title: task.description,
				run: () => startNew({ task }),
				actions: taskActions(task, true, false),
			})),
		},
		{
			title: ui('Ready-made'),
			tasks: host.tasks.map((task: TaskFile) => ({
				key: task.id,
				label: task.title,
				text: task.title,
				title: task.description,
				run: () => startNew({ task }),
				actions: taskActions(task, false, false),
			})),
		},
		{
			title: ui('From your team'),
			tasks: team.tasks.map((item) => ({
				key: item.task.id,
				label: item.task.title,
				text: item.task.title,
				title: item.task.description,
				run: () => runTeamTask(item),
				actions: taskActions(item.task, false, Boolean(team.store)),
			})),
		},
		...[...new Set(prompts.map((prompt) => prompt.source))].map((source) => ({
			title: ui('From {name}', { name: source }),
			tasks: prompts
				.filter((prompt) => prompt.source === source)
				.map((prompt) => ({
					key: `${source}/${prompt.name}`,
					label: promptLabel(prompt),
					text: `${promptLabel(prompt)} ${source}`,
					title: prompt.description,
					run: () => runPrompt(prompt),
				})),
		})),
	]

	/** What is set up once: each opens in the middle, beside the work. */
	const places = [
		{
			key: 'model',
			label: ui('Model'),
			icon: ICONS.model,
			open: () => openPage('model'),
			active: shown === pageTab('model'),
		},
		{
			key: 'addons',
			label: ui('Connectors'),
			icon: ICONS.plug,
			open: () => openPage('addons'),
			active: shown === pageTab('addons'),
		},
		...(host.voice
			? [
					{
						key: 'tools',
						label: ui('Built-in tools'),
						icon: ICONS.mic,
						open: () => openPage('tools'),
						active: shown === pageTab('tools'),
					},
				]
			: []),
		{
			key: 'policy',
			label: ui('AI-use policy'),
			icon: ICONS.shield,
			open: () => openPage('policy'),
			active: shown === pageTab('policy'),
		},
		{
			key: 'memory',
			label: ui('Notes'),
			icon: ICONS.memory,
			open: () => openPage('memory'),
			active: shown === pageTab('memory'),
		},
		...(host.team
			? [
					{
						key: 'team',
						label: ui('Teams'),
						icon: ICONS.team,
						open: () => openPage('team'),
						active: shown === pageTab('team'),
					},
				]
			: []),
		{
			key: 'about',
			label: ui('About'),
			icon: ICONS.info,
			open: () => openPage('about'),
			active: shown === pageTab('about'),
		},
	]

	/** A page of what is set up once, in its tab. */
	const pageContent = (page: Page) =>
		page === 'memory' ? (
			<div className="ngm-settings-content">
				<MemoryPanel host={host} teamNotes={team.notes} />
			</div>
		) : (
			<SettingsPage
				host={host}
				settings={settings}
				onChange={updateSettings}
				section={page}
				onCheckUpdates={() => ask('update')}
				sections={{
					model: <ModelPanel host={host} settings={settings} onChange={updateSettings} />,
					tools: (
						<ToolsPanel
							host={host}
							settings={settings}
							onChange={patchSettings}
							onAddLanguage={host.languages ? addLanguageFile : undefined}
						/>
					),
					policy: (
						<PolicyPanel
							host={host}
							settings={settings}
							onChange={updateSettings}
							teams={team.memberships}
							managed={managedPolicy}
							team={
								team.file && host.team
									? {
											name: team.file.name,
											policy: team.file.policy,
											...(team.location?.type === 'connector' || !host.team
												? {}
												: { counts: teamCountsNow }),
											editable: team.settingsEditable,
											share: async (policy) => {
												if (!team.file || !host.team) return
												const { policy: _old, ...rest } = team.file
												try {
													await host.team.writeTeamFile(
														policy ? { ...rest, policy } : rest,
														team.version,
													)
												} catch (err) {
													if (err instanceof TeamConflict)
														throw new Error(
															ui(
																'Someone in the team changed the team settings meanwhile. Try again.',
															),
														)
													throw err
												} finally {
													await team.refresh()
												}
											},
										}
									: undefined
							}
						/>
					),
					addons: (
						<AddonsPanel
							host={host}
							settings={settings}
							onChange={updateSettings}
							teamSuggests={team.file?.connectors}
						/>
					),
					team: host.team && (
						<TeamPanel
							host={{ ...host, team: host.team }}
							settings={settings}
							onChange={updateSettings}
							team={team}
							onOpenConnectors={() => openPage('addons')}
							incomingInvite={incomingInvite}
							onInviteSeen={() => setIncomingInvite(null)}
							action={teamAction}
							onActionDone={() => setTeamAction(null)}
						/>
					),
				}}
			/>
		)

	return (
		<UiWords.Provider value={ui}>
			{/* One element either way, so the update notice at its end stays as it is when it collapses. */}
			<aside
				className={`ngm-sidebar${sidebarCollapsed ? ' ngm-sidebar-collapsed' : ''}`}
				aria-label={ui('Sidebar')}
			>
				{sidebarCollapsed ? (
					<>
						{iconButton(ui('Show the sidebar'), ICONS.sidebar, toggleSidebar)}
						{iconButton(ui('New conversation'), ICONS.plus, () => startNew())}
						{places.map((place) => (
							<Fragment key={place.key}>
								{iconButton(place.label, place.icon, place.open, place.active)}
							</Fragment>
						))}
						{profile}
					</>
				) : (
					<>
						<div className="ngm-side-head">
							{!embedded && (
								<h1 className="ngm-brand">
									{mark}
									{host.appName}
								</h1>
							)}
							{iconButton(ui('New conversation'), ICONS.plus, () => startNew())}
							{profile}
							{iconButton(ui('Hide the sidebar'), ICONS.sidebar, toggleSidebar)}
						</div>
						<div className="ngm-side-scroll">
							<section className="ngm-side-section">
								<h2 className="ngm-side-title">{ui('Pinned')}</h2>
								{pinned.length ? (
									<div className="ngm-side-list">
										{pinned.map((id) => (
											<div className="ngm-side-item" key={id}>
												<Button variant="nav" active={id === shown} onClick={() => show(id)}>
													{titleOf(id)}
												</Button>
												<RowActions
													label={ui('Actions for {name}', { name: titleOf(id) })}
													items={[{ label: ui('Unpin'), onSelect: () => togglePin(id) }]}
												/>
											</div>
										))}
									</div>
								) : (
									<p className="ngm-side-note">{ui('Pin a chat to keep it here.')}</p>
								)}
							</section>
							<nav className="ngm-side-section ngm-places" aria-label={ui('Set up')}>
								<h2 className="ngm-side-title">{ui('Set up')}</h2>
								{places.map((place) => (
									<Button
										variant="nav"
										key={place.key}
										active={place.active}
										aria-current={place.active ? 'page' : undefined}
										onClick={place.open}
									>
										<Icon path={place.icon} size={14} />
										{place.label}
									</Button>
								))}
							</nav>
						</div>
					</>
				)}
				<UpdateNotice host={host} checkRequest={requests.update} />
			</aside>

			<main className="ngm-main">
				{openPrompt && (
					<PromptForm
						prompt={openPrompt}
						onCancel={() => setOpenPrompt(null)}
						onReady={(text) => {
							startNew({ prompt: { definition: openPrompt, text } })
							setOpenPrompt(null)
						}}
					/>
				)}
				{/*
				 * Every open tab stays on the page, hidden when not shown, and so do they all behind the
				 * settings: switching away never stops an answer being written.
				 */}
				<div
					ref={setPanes}
					className={`ngm-panes${stacked ? ' ngm-panes-stacked' : ''}`}
					style={{ gridTemplateColumns: `repeat(${layout.panes.length}, minmax(0, 1fr))` }}
				>
					{layout.panes.map((pane, paneIndex) => (
						<section
							key={pane.id}
							className={`ngm-pane${paneIndex === layout.focused ? ' ngm-pane-focused' : ''}${paneIndex ? ' ngm-pane-follows' : ''}`}
							style={{ gridColumn: paneIndex + 1 }}
							aria-label={ui('Pane {n}', { n: paneIndex + 1 })}
							onFocusCapture={() => focusPane(paneIndex)}
							onMouseDownCapture={() => focusPane(paneIndex)}
						>
							<TabBar
								pane={pane}
								titleOf={titleOf}
								onSelect={(id) => setLayout((current) => focusTab(current, paneIndex, id))}
								onClose={close}
								onNew={() => startNew()}
								onSplit={() => startNew(null, true)}
								canSplit={layout.panes.length < MAX_PANES}
								onDrop={(id, before) => {
									// Only a conversation this window has: an id carried in from elsewhere opens nothing.
									const known =
										conversations.some((conversation) => conversation.id === id) ||
										layout.panes.some((open) => open.tabs.includes(id))
									if (known) setLayout((current) => placeTab(current, pane.id, id, before))
								}}
							/>
						</section>
					))}
					{/*
					 * One list for every pane, in the order tabs were first opened, each placed in its pane's
					 * column: moving a tab to another pane changes only where it is shown, so an answer being
					 * written carries on. Closing a tab still stops it.
					 */}
					{chatOrder.map((id) => {
						const paneIndex = layout.panes.findIndex((pane) => pane.tabs.includes(id))
						const pane = layout.panes[paneIndex]
						if (!pane) return null
						return (
							<div
								className={`ngm-chat-holder${paneIndex && !stacked ? ' ngm-pane-follows' : ''}`}
								style={{ gridColumn: stacked ? '1 / -1' : paneIndex + 1 }}
								hidden={id !== pane.active || (stacked && paneIndex !== layout.focused)}
								key={id}
								role="tabpanel"
								onFocusCapture={() => focusPane(paneIndex)}
								onMouseDownCapture={() => focusPane(paneIndex)}
							>
								{tableOf(id) ? (
									<TableTab
										host={host}
										onRequest={(what) => {
											const table = tableOf(id) as { conversationId: string; index: number }
											setTableRequest({ ...table, ...what })
											// A correction is saved behind the table; a run is shown in its chat.
											setLayout((current) => {
												const beside = openBeside(current, table.conversationId)
												return 'table' in what ? openBeside(beside, id) : beside
											})
										}}
										conversationId={(tableOf(id) as { conversationId: string }).conversationId}
										index={(tableOf(id) as { index: number }).index}
										version={
											conversations.find(
												(each) =>
													each.id === (tableOf(id) as { conversationId: string }).conversationId,
											)?.updatedAt
										}
									/>
								) : pageOf(id) ? (
									pageContent(pageOf(id) as Page)
								) : (
									<Chat
										deps={deps}
										conversationId={id}
										start={start?.id === id ? start.begin : null}
										attachRequest={id === shown ? requests.attach : 0}
										onStarted={clearStart}
										onChooseModel={() => openPage('model')}
										onDismissAbout={() => patchSettings(() => ({ aboutDismissed: true }))}
										onReadAloud={(readAloud) => patchSettings(() => ({ readAloud }))}
										onLanguage={(language) => patchSettings(() => ({ language }))}
										onAddLanguage={host.languages ? addLanguageFile : undefined}
										making={making}
										onOpenTable={openTable}
										tableRequest={tableRequest?.conversationId === id ? tableRequest : undefined}
										onTableTaken={() => setTableRequest(null)}
									/>
								)}
							</div>
						)
					})}
				</div>
				{checkTask && (
					<Dialog
						actions={
							<>
								<Button onClick={() => setCheckTask(null)}>{ui('Cancel')}</Button>
								<Button
									variant="primary"
									onClick={() => {
										if (checkTask.version) {
											updateSettings({
												...settings,
												teamTasksSeen: {
													...settings.teamTasksSeen,
													[seenKey(checkTask)]: checkTask.version,
												},
											})
										}
										startNew({ task: checkTask.task })
										setCheckTask(null)
									}}
								>
									{ui('Run it')}
								</Button>
							</>
						}
						title={checkTask.task.title}
						onClose={() => setCheckTask(null)}
					>
						<p>
							{settings.teamTasksSeen?.[seenKey(checkTask)]
								? ui('Someone in your team changed this task since you last ran it.')
								: ui('This task comes from your team. Anyone in the team can change it.')}{' '}
							{ui('Read what it tells the assistant to do before running it.')}
						</p>
						<pre className="ngm-pre">{checkTask.text}</pre>
					</Dialog>
				)}
				{chooser && (
					<MakeChooser
						kind={chooser}
						onWords={(text) => {
							makeInChat({ draft: emptyDraft(chooser), text })
							setChooser(null)
						}}
						onForm={(text) => {
							if (chooser === 'task')
								setTaskForm({
									title: ui('New task'),
									...(text ? { initial: { description: text } } : {}),
								})
							else setJobForm(text ? { initial: { inputs: text } } : {})
							setChooser(null)
						}}
						onClose={() => setChooser(null)}
					/>
				)}
				{taskForm && (
					<TaskDialog
						title={taskForm.title}
						initial={taskForm.initial}
						canSaveForTeam={Boolean(team.store)}
						forTeam={taskForm.forTeam}
						onSave={async (form, forTeam) => {
							formSaved.current = await saveTask(
								form,
								forTeam,
								taskForm.editing,
								taskForm.editingVersion,
							)
						}}
						onClose={() => {
							const saved = formSaved.current
							formSaved.current = null
							setTaskForm(null)
							taskForm.done?.(saved)
						}}
					/>
				)}
				{jobForm && (
					<JobDialog
						tasks={[
							...allTasks.map((task) => ({ task, fromTeam: false, version: null })),
							...team.tasks
								.filter((item) => !allTasks.some((task) => task.id === item.task.id))
								.map((item) => ({ task: item.task, fromTeam: true, version: item.version })),
						]}
						takenIds={{
							own: jobs.list.filter((item) => !item.team).map((item) => item.id),
							team: jobs.list.filter((item) => item.team).map((item) => item.id),
						}}
						teamId={team.activeId}
						canWriteTeamNotes={Boolean(team.notes)}
						canShareWithTeam={jobs.teamAvailable && Boolean(team.notes)}
						initial={jobForm.initial}
						editing={Boolean(jobForm.editing)}
						zone={jobs.list.find((item) => item.key === jobForm.editing)?.job?.zone}
						existing={jobs.list.find((item) => item.key === jobForm.editing)?.job ?? undefined}
						chooseFolder={
							host.files ? () => host.files?.chooseFolder() ?? Promise.resolve(null) : undefined
						}
						listTools={
							settings.addons.some((addon) => addon.enabled)
								? async () => toolOptions(await listConnectorTools(deps))
								: undefined
						}
						canWake={Boolean(host.wake)}
						wake={Boolean(jobForm.editing && settings.jobWake?.[jobForm.editing])}
						onCreate={async (job, options) => {
							const item = jobs.list.find((each) => each.key === jobForm.editing)
							jobTaskProblem(job.task, item ? item.team : options.team)
							if (jobForm.editing) {
								if (!item?.job) throw new Error(ui('This job is not there any more.'))
								// A change keeps the job's zone and, while it still uses a team, the team it was made
								// for, whichever team is open now.
								const usesTeam =
									!item.team &&
									(job.destination.kind === 'team-note' || job.task.startsWith(TEAM_TASK))
								const { team: _open, ...rest } = job
								const changed = {
									...rest,
									...(item.job.zone ? { zone: item.job.zone } : {}),
									...(usesTeam && (item.job.team ?? job.team)
										? { team: item.job.team ?? job.team }
										: {}),
								}
								await jobs.edit(jobForm.editing, changed, teamTaskVersion(job.task))
								setJobWake(jobForm.editing, options.wake)
								formSaved.current = { key: jobForm.editing, title: job.title }
								return
							}
							await jobs.create(job, {
								team: options.team,
								taskVersion: options.taskVersion ?? undefined,
							})
							const key = `${options.team ? 'team' : 'own'}:${job.id}`
							setJobWake(key, options.wake)
							formSaved.current = { key, title: job.title }
						}}
						onClose={() => {
							const saved = formSaved.current
							formSaved.current = null
							setJobForm(null)
							jobForm.done?.(saved)
						}}
					/>
				)}
				{exportProblem && (
					<Dialog
						title={ui('Not saved')}
						onClose={() => setExportProblem(null)}
						actions={<Button onClick={() => setExportProblem(null)}>{ui('Close')}</Button>}
					>
						<p className="ngm-error" role="alert">
							{exportProblem}
						</p>
					</Dialog>
				)}
				{deleteTask &&
					(() => {
						const task = own.tasks.find((each) => each.id === deleteTask)
						const users = jobs.list.filter((item) => item.job?.task === deleteTask)
						return (
							<Dialog
								actions={
									<>
										<Button onClick={() => setDeleteTask(null)}>{ui('Cancel')}</Button>
										{!users.length && (
											<Button
												variant="danger"
												onClick={async () => {
													try {
														await own.remove(deleteTask.slice(OWN_TASK_PREFIX.length))
														forgetMadeIn('task', deleteTask)
														setDeleteTask(null)
														setDeleteProblem(null)
													} catch (err) {
														setDeleteProblem(err instanceof Error ? err.message : String(err))
													}
												}}
											>
												{ui('Delete it')}
											</Button>
										)}
									</>
								}
								title={ui('Delete {title}?', { title: task?.title ?? ui('this task') })}
								problem={deleteProblem}
								onClose={() => {
									setDeleteTask(null)
									setDeleteProblem(null)
								}}
							>
								{users.length ? (
									<p>
										{users.length === 1
											? ui('{jobs} runs this task. Delete or change that job first.', {
													jobs: users.map((item) => item.job?.title).join(', '),
												})
											: ui('{jobs} run this task. Delete or change those jobs first.', {
													jobs: users.map((item) => item.job?.title).join(', '),
												})}
									</p>
								) : (
									<p>
										{ui(
											'It is deleted from this computer and cannot be brought back. Chats that used it stay.',
										)}
									</p>
								)}
							</Dialog>
						)
					})()}
				{readJobTask &&
					(() => {
						const item = jobs.list.find((each) => each.key === readJobTask)
						const teamTask = team.tasks.find((each) => each.task.id === item?.job?.task)
						return (
							<Dialog
								actions={
									<>
										<Button onClick={() => setReadJobTask(null)}>{ui('Cancel')}</Button>
										<Button
											variant="primary"
											disabled={!teamTask || !item}
											onClick={async () => {
												if (!teamTask || !item) return
												// Read here, so it is not asked again when the task is run as a chat.
												const version = teamTask.version
												if (version) {
													patchSettings((latest) => ({
														teamTasksSeen: {
															...latest.teamTasksSeen,
															[seenKey(teamTask)]: version,
														},
													}))
												}
												// Run only once the new version is recorded, or it would be held again.
												if (await jobs.acceptTask(item.key, version)) jobs.runNow(item.key)
												setReadJobTask(null)
											}}
										>
											{ui('Run the job with it')}
										</Button>
									</>
								}
								title={teamTask?.task.title ?? ui('Task')}
								onClose={() => setReadJobTask(null)}
							>
								<p>
									{item?.job
										? ui(
												'Someone in your team changed the task the job "{job}" runs. Read what it tells the assistant to do before the job runs it.',
												{ job: item.job.title },
											)
										: ui(
												'Someone in your team changed the task this job runs. Read what it tells the assistant to do before the job runs it.',
											)}
								</p>
								{teamTask ? (
									<pre className="ngm-pre">{teamTask.text}</pre>
								) : (
									<p>{ui('The task is not in this team any more.')}</p>
								)}
							</Dialog>
						)
					})()}
				{deleteJob &&
					(() => {
						const item = jobs.list.find((each) => each.key === deleteJob)
						const title = item?.job?.title ?? item?.id ?? ui('this job')
						return (
							<Dialog
								actions={
									<>
										<Button onClick={() => setDeleteJob(null)}>{ui('Cancel')}</Button>
										<Button
											variant="danger"
											onClick={() => {
												void removeJob(deleteJob)
												setDeleteJob(null)
											}}
										>
											{ui('Delete it for the team')}
										</Button>
									</>
								}
								title={ui('Delete {title}?', { title })}
								onClose={() => setDeleteJob(null)}
							>
								<p>
									{ui(
										'It is deleted for everyone in the team, with the list of its runs and the chats of the runs this computer made, and cannot be brought back. The notes it wrote stay.',
									)}
								</p>
							</Dialog>
						)
					})()}
			</main>
			<WorkPanel
				conversations={conversations}
				shownId={shown ?? null}
				pinned={settings.pinned ?? []}
				taskGroups={taskGroups}
				group={settings.workGroup ?? 'chats'}
				onGroup={(group) => patchSettings(() => ({ workGroup: group }))}
				collapsed={workFolded}
				onToggle={toggleWork}
				canSplit={layout.panes.length < MAX_PANES}
				onOpen={show}
				onTogglePin={togglePin}
				onDelete={removeConversation}
				onExport={exportChat}
				exportWord={Boolean(host.saveFile)}
				onFind={requestFind}
				findIn={findIn}
				onOpenNotes={() => openPage('memory')}
				findRequest={findRequest}
				drafts={draftRows}
				onNewTask={own.available ? () => setChooser('task') : undefined}
				jobs={
					jobs.available
						? {
								list: jobs.list,
								loaded: jobs.loaded,
								running: jobs.running,
								problem: jobs.problem,
								onNew: () => setChooser('job'),
								onEdit: (key) => {
									const item = jobs.list.find((each) => each.key === key)
									if (item?.job)
										setJobForm({ initial: draftFromJob(item.job, item.team).job, editing: key })
								},
								onChangeInWords: changeJobInWords,
								onRun: jobs.runNow,
								onPause: (key, paused) => void jobs.setPaused(key, paused),
								onDelete: (key) =>
									jobs.list.find((each) => each.key === key)?.team
										? setDeleteJob(key)
										: void removeJob(key),
								onOpenRun: (key, conversationId) => {
									show(conversationId)
									void jobs.markSeen(key, conversationId)
								},
								onReadTask: setReadJobTask,
								onDecide: (key, ranAt, index, allow) =>
									void jobs.decideChange(key, ranAt, index, allow),
							}
						: undefined
				}
			/>
		</UiWords.Provider>
	)
}
