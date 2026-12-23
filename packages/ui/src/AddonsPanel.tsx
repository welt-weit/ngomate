import {
	type RecommendedConnector,
	type ToolDefinition,
	isDestructiveTool,
	isKnowledgeTool,
} from '@ngomate/core'
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react'
import { BUILTIN_CONNECTORS, type BuiltinInfo, connectAddonSource } from './builtinConnectors.js'
import { makeId } from './format.js'
import type { Addon, AddonConnection, BuiltinConnectorId, NgomateHost, Settings } from './host.js'
import { usePrimitives } from './primitives.js'
import { useUi } from './words/context.js'
import { type Translate, english } from './words/index.js'

type PanelProps = { host: NgomateHost; settings: Settings; onChange: (settings: Settings) => void }

/** Known to work over the standard. None is required, and each brings its own account. */
const SUGGESTED: { name: string; url: string; about: string; note?: string; tokenHelp: string }[] =
	[
		{
			name: 'Action Network Worldwide',
			url: 'https://api.actionnetwork.world/v1/mcp',
			about: 'Find funding opportunities, and work with your workspaces and wiki.',
			tokenHelp: 'An access token from your Action Network Worldwide account.',
		},
		{
			name: 'Apify',
			url: 'https://mcp.apify.com',
			about: 'Search the web and read pages.',
			note: 'Apify bills your account by use.',
			tokenHelp: 'An API token from your Apify account.',
		},
		{
			name: 'Airtable',
			url: 'https://mcp.airtable.com/mcp',
			about: 'Read and update the bases and tables in your Airtable account.',
			tokenHelp:
				'A personal access token from your Airtable account, with the scopes you want to allow.',
		},
		{
			name: 'GitHub',
			url: 'https://api.githubcopilot.com/mcp/',
			about: 'Read repositories, issues and pull requests, and write to them when you allow it.',
			tokenHelp: 'A personal access token from your GitHub account, with only the scopes you need.',
		},
	]

/** A command line as words, keeping a quoted path with spaces in one piece. No shell ever sees it. */
export function splitCommand(line: string): string[] {
	return (line.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((word) =>
		word.replace(/^(["'])(.*)\1$/, '$2'),
	)
}

/** What went wrong, in words a person can act on. The technical text stays out of the way. */
export function connectionProblem(err: unknown, ui: Translate = english): string {
	const text = err instanceof Error ? err.message : String(err)
	// The protocol library keeps the HTTP status in `code`. Its message can be empty of any detail.
	const status = (err as { code?: unknown } | null)?.code
	if (status === 401 || status === 403 || /\b40[13]\b|unauthori[sz]ed|forbidden/i.test(text)) {
		return ui(
			'The token was not accepted. Check that you copied all of it and that it has not expired.',
		)
	}
	if (status === 404 || /\b404\b/.test(text))
		return ui('Nothing answered at that address. Check that it is right.')
	if (/not to run this program/i.test(text)) return text
	if (/could not start/i.test(text)) return ui('The program could not start. {text}', { text })
	if (/fetch|network|load failed|timed? ?out|dns|connect/i.test(text)) {
		return ui('Could not reach it. Check your internet connection and the address.')
	}
	return ui('It could not connect: {text}', { text })
}

const readable = (name: string) => {
	const words = name.replace(/[_-]+/g, ' ').trim()
	return words.charAt(0).toUpperCase() + words.slice(1)
}

const tools = (n: number, ui: Translate) =>
	ui(n === 1 ? '{count} tool' : '{count} tools', { count: n })

function describeTools(reading: number, changing: number, ui: Translate): string {
	const read = ui(reading === 1 ? '{count} tool to read' : '{count} tools to read', {
		count: reading,
	})
	return changing
		? ui('{read}, {changing} to change things after asking you.', {
				read,
				changing: tools(changing, ui),
			})
		: ui('{read}.', { read })
}

type Status =
	| { state: 'checking' }
	| { state: 'connected'; tools: ToolDefinition[] }
	| { state: 'problem'; message: string }
	| { state: 'unchecked' }

function ToolGroup({
	title,
	help,
	tools,
	addon,
	update,
}: {
	title: string
	help: string
	tools: ToolDefinition[]
	addon: Addon
	update: (change: Partial<Addon>) => void
}) {
	const { Checkbox } = usePrimitives()
	const ui = useUi()
	if (!tools.length) return null
	return (
		<div className="ngm-tool-group">
			<h4>{ui(title)}</h4>
			<p className="ngm-muted">{ui(help)}</p>
			{tools.map((tool) => (
				<label className="ngm-tool-switch" key={tool.name}>
					<Checkbox
						checked={!addon.disabledTools?.includes(tool.name)}
						onChange={(event) =>
							update({
								disabledTools: event.target.checked
									? addon.disabledTools?.filter((name) => name !== tool.name)
									: [...(addon.disabledTools ?? []), tool.name],
							})
						}
					/>
					<span>
						{readable(tool.name)}
						{tool.description && (
							<span className="ngm-muted ngm-tool-about">{tool.description}</span>
						)}
					</span>
				</label>
			))}
		</div>
	)
}

function ConnectedAddon({ addon, host, settings, onChange }: PanelProps & { addon: Addon }) {
	const { Button, Checkbox, Chip, Dialog, Input } = usePrimitives()
	const ui = useUi()
	const isProgram = addon.connection.kind === 'command'
	// A program is not started just because this screen opened.
	const [status, setStatus] = useState<Status>(
		isProgram ? { state: 'unchecked' } : { state: 'checking' },
	)
	const [open, setOpen] = useState(false)
	const [token, setToken] = useState('')
	// A built-in connector has a key only when it reaches a service that needs one.
	const takesToken =
		addon.connection.kind === 'http' ||
		(addon.connection.kind === 'builtin' &&
			Boolean(
				BUILTIN_CONNECTORS.find((item) => item.id === (addon.connection as { id: string }).id)?.key,
			))

	const update = (change: Partial<Addon>) =>
		onChange({
			...settings,
			addons: settings.addons.map((other) =>
				other.id === addon.id ? { ...other, ...change } : other,
			),
		})

	// A slow check must not overwrite the result of a newer one, or a switch made since.
	const latestCheck = useRef(0)
	const check = useCallback(async () => {
		const thisCheck = ++latestCheck.current
		setStatus({ state: 'checking' })
		try {
			const source = await connectAddonSource(host, addon)
			try {
				const tools = await source.listTools()
				if (thisCheck === latestCheck.current) setStatus({ state: 'connected', tools })
			} finally {
				await source.close()
			}
		} catch (err) {
			if (thisCheck === latestCheck.current)
				setStatus({ state: 'problem', message: connectionProblem(err, ui) })
		}
	}, [host, addon, ui])

	const url = addon.connection.kind === 'http' ? addon.connection.url : null
	// biome-ignore lint/correctness/useExhaustiveDependencies: checks once, and again for a new address
	useEffect(() => {
		if (!isProgram && addon.enabled) check()
		else if (!addon.enabled) {
			latestCheck.current++
			setStatus({ state: 'unchecked' })
		}
	}, [url, addon.enabled])

	const tools = status.state === 'connected' ? status.tools : []
	const deleting = tools.filter(isDestructiveTool)
	const others = tools.filter((tool) => !isDestructiveTool(tool))
	const reading = others.filter((tool) => tool.annotations?.readOnly === true)
	const changing = others.filter((tool) => tool.annotations?.readOnly !== true)
	const offered = (list: ToolDefinition[]) =>
		list.filter((tool) => !addon.disabledTools?.includes(tool.name)).length
	const searchesKnowledge = tools.some(
		(tool) => isKnowledgeTool(tool) && !addon.disabledTools?.includes(tool.name),
	)

	const summary =
		status.state === 'checking'
			? ui('Checking the connection…')
			: status.state === 'problem'
				? status.message
				: status.state === 'connected'
					? describeTools(offered(reading), changing.length ? offered(changing) : 0, ui)
					: addon.enabled
						? ui('A program on this computer. It starts when a message needs it.')
						: ui('Turned off.')

	const suggestedAbout = SUGGESTED.find((item) => item.url === url)?.about
	const about = suggestedAbout ? ui(suggestedAbout) : undefined

	return (
		<div className="ngm-card ngm-addon-card">
			<div className="ngm-row">
				<strong>{ui(addon.name)}</strong>
				{status.state === 'connected' && <Chip>{ui('Connected')}</Chip>}
				{status.state === 'problem' && <Chip>{ui('Not connected')}</Chip>}
				{!addon.enabled && <Chip>{ui('Off')}</Chip>}
			</div>
			{status.state === 'problem' ? (
				<p className="ngm-error" role="alert">
					{summary}
				</p>
			) : (
				<p className="ngm-muted">{about ?? (addon.note ? ui(addon.note) : summary)}</p>
			)}
			{about && status.state !== 'problem' && <p className="ngm-muted">{summary}</p>}
			<div className="ngm-addon-card-action">
				<Button
					aria-label={ui('Manage {name}', { name: addon.name })}
					onClick={() => setOpen(true)}
				>
					{ui('Manage')}
				</Button>
			</div>

			{open && (
				<Dialog
					title={ui(addon.name)}
					onClose={() => setOpen(false)}
					alternative={
						<Button
							variant="danger"
							onClick={async () => {
								await host.deleteSecret(`addon:${addon.id}`)
								onChange({
									...settings,
									addons: settings.addons.filter((other) => other.id !== addon.id),
								})
							}}
						>
							{ui('Remove {name}', { name: ui(addon.name) })}
						</Button>
					}
					actions={<Button onClick={() => setOpen(false)}>{ui('Close')}</Button>}
				>
					<div className="ngm-addon-details">
						<label className="ngm-inline">
							<Checkbox
								checked={addon.enabled}
								onChange={(event) => update({ enabled: event.target.checked })}
							/>{' '}
							{ui('Let the assistant use this')}
						</label>
						{status.state === 'problem' ? (
							<div className="ngm-row">
								<p className="ngm-error ngm-grow">{status.message}</p>
								<Button onClick={check}>{ui('Try again')}</Button>
							</div>
						) : (
							<p className="ngm-muted">{summary}</p>
						)}
						{addon.note && <p className="ngm-muted">{ui(addon.note)}</p>}
						{isProgram && status.state !== 'connected' && (
							<div>
								<Button onClick={check}>{ui('See what it can do')}</Button>
							</div>
						)}
						<ToolGroup
							title="It can read"
							help="Used without asking. What it reads goes to your model."
							tools={reading}
							addon={addon}
							update={update}
						/>
						<ToolGroup
							title="It can change, after asking you"
							help="You see exactly what it will do, every time, and can say no."
							tools={changing}
							addon={addon}
							update={update}
						/>
						{deleting.length > 0 && (
							<div className="ngm-tool-group">
								<h4>{ui('It could delete or archive')}</h4>
								<p className="ngm-muted">
									{ui(
										deleting.length === 1
											? '{count} tool kept off, because it cannot be undone.'
											: '{count} tools kept off, because they cannot be undone.',
										{ count: deleting.length },
									)}
								</p>
								<label className="ngm-inline">
									<Checkbox
										checked={addon.allowDestructive}
										onChange={(event) => update({ allowDestructive: event.target.checked })}
									/>{' '}
									{ui('Allow these too, still asking first')}
								</label>
							</div>
						)}
						{addon.enabled && searchesKnowledge && (
							<p className="ngm-muted">
								{ui(
									'When a question in chat needs it, the assistant sends your question to its knowledge search, so the answer can draw on it. With some small models it sends every question. Your documents are not sent. Turn off the knowledge search tool to stop this.',
								)}
							</p>
						)}
						{status.state === 'connected' && (
							<p className="ngm-muted">
								{ui(
									'Turning off what you do not use leaves the assistant fewer tools to choose from, which can make it faster.',
								)}
							</p>
						)}
						<dl className="ngm-addon-facts">
							<dt>{isProgram ? ui('Program') : ui('Address')}</dt>
							<dd>
								{addon.connection.kind === 'http'
									? addon.connection.url
									: addon.connection.kind === 'command'
										? [addon.connection.command, ...addon.connection.args].join(' ')
										: ui('Comes with the app')}
							</dd>
						</dl>
						{takesToken && (
							<form
								className="ngm-row"
								onSubmit={async (event) => {
									event.preventDefault()
									if (!token) return
									await host.setSecret(`addon:${addon.id}`, token)
									setToken('')
									await check()
								}}
							>
								<Input
									aria-label={ui('New token for {name}', { name: addon.name })}
									type="password"
									placeholder={ui('Replace the token')}
									autoComplete="off"
									value={token}
									onChange={(event) => setToken(event.target.value)}
									style={{ flex: 1 }}
								/>
								<Button type="submit" disabled={!token}>
									{ui('Save')}
								</Button>
							</form>
						)}
						<p className="ngm-muted">
							{ui(
								'Removing it deletes its token from this computer. To use it again, connect it again.',
							)}
						</p>
					</div>
				</Dialog>
			)}
		</div>
	)
}

type Draft =
	| {
			kind: 'suggested'
			name: string
			url: string
			note?: string
			tokenHelp: string
			/** Set for a connector that comes with the app, which has no address. */
			builtin?: BuiltinConnectorId
			/** For a built-in that can be self-hosted: where the address starts and what to say about it. */
			server?: { default: string; help: string }
	  }
	/** Prefilled when the person's team suggests it. */
	| { kind: 'own'; name?: string; url?: string }

function ConnectForm({
	title,
	onClose,
	draft,
	host,
	settings,
	onChange,
	onDone,
	onBusy,
}: PanelProps & {
	title: string
	onClose: () => void
	draft: Draft
	onDone: () => void
	onBusy: (busy: boolean) => void
}) {
	const { Button, Input, Select, Dialog } = usePrimitives()
	const ui = useUi()
	const formId = useId()
	const [ownKind, setOwnKind] = useState<'http' | 'command'>('http')
	const [name, setName] = useState(draft.kind === 'own' ? (draft.name ?? '') : '')
	const [url, setUrl] = useState(draft.kind === 'own' ? (draft.url ?? '') : '')
	const [command, setCommand] = useState('')
	const [token, setToken] = useState('')
	const [server, setServer] = useState(
		draft.kind === 'suggested' ? (draft.server?.default ?? '') : '',
	)
	const [connecting, setConnecting] = useState(false)
	const [problem, setProblem] = useState<string | null>(null)

	const suggested = draft.kind === 'suggested' ? draft : null
	const isProgram = !suggested && ownKind === 'command'

	const connect = async (event: FormEvent) => {
		event.preventDefault()
		setConnecting(true)
		onBusy(true)
		setProblem(null)
		const id = makeId('addon')
		const [program = '', ...args] = splitCommand(command)
		const connection: AddonConnection = isProgram
			? { kind: 'command', command: program, args }
			: suggested?.builtin
				? {
						kind: 'builtin',
						id: suggested.builtin,
						...(suggested.server ? { server: server.trim().replace(/\/+$/, '') } : {}),
					}
				: { kind: 'http', url: suggested?.url ?? url.trim() }
		const addon: Addon = {
			id,
			name: suggested?.name ?? name.trim(),
			connection,
			enabled: true,
			allowDestructive: false,
			note: suggested?.note,
		}
		try {
			if (token && !isProgram) await host.setSecret(`addon:${id}`, token)
			// Checked before it is kept, so a wrong token is found here and not on a later message.
			const source = await connectAddonSource(host, addon)
			await source.close()
			onChange({ ...settings, addons: [...settings.addons, addon] })
			onDone()
		} catch (err) {
			await host.deleteSecret(`addon:${id}`).catch(() => {})
			setProblem(connectionProblem(err, ui))
		} finally {
			setConnecting(false)
			onBusy(false)
		}
	}

	return (
		<Dialog
			title={title}
			onClose={onClose}
			problem={problem}
			actions={
				<>
					<Button onClick={onDone} disabled={connecting}>
						{ui('Cancel')}
					</Button>
					<Button type="submit" form={formId} variant="primary" disabled={connecting}>
						{connecting ? ui('Connecting…') : ui('Connect')}
					</Button>
				</>
			}
		>
			<form id={formId} className="ngm-form" onSubmit={connect}>
				{!suggested && (
					<>
						<label>
							{ui('What should it be called?')}
							<Input value={name} onChange={(event) => setName(event.target.value)} required />
						</label>
						<label>
							{ui('Where does it run?')}
							<Select
								value={ownKind}
								onChange={(event) => setOwnKind(event.target.value as 'http' | 'command')}
							>
								<option value="http">{ui('A service on the web')}</option>
								<option value="command">{ui('A program on this computer')}</option>
							</Select>
						</label>
					</>
				)}
				{!suggested && !isProgram && (
					<label>
						{ui('Its MCP address')}
						<Input
							type="url"
							value={url}
							onChange={(event) => setUrl(event.target.value)}
							required
						/>
					</label>
				)}
				{suggested?.server && (
					<label>
						{ui('Where is your KoboToolbox?')}
						<Input
							type="url"
							value={server}
							onChange={(event) => setServer(event.target.value)}
							required
						/>
						<span className="ngm-muted">{ui(suggested.server.help)}</span>
					</label>
				)}
				{isProgram ? (
					<>
						<label>
							{ui('The command that starts it')}
							<Input
								value={command}
								onChange={(event) => setCommand(event.target.value)}
								required
							/>
						</label>
						<p className="ngm-notice">
							{ui(
								'This runs a program on your computer with your permissions, so only add one you trust. You will be asked to confirm the exact command first.',
							)}
						</p>
					</>
				) : (
					<label>
						{suggested ? ui('Paste your token') : ui('Token, if it needs one')}
						<Input
							data-autofocus
							type="password"
							autoComplete="off"
							value={token}
							required={Boolean(suggested)}
							onChange={(event) => setToken(event.target.value)}
						/>
						<span className="ngm-muted">
							{ui(suggested?.tokenHelp ?? 'From the service you are connecting.')}{' '}
							{ui("It is kept in this computer's keychain.")}
						</span>
					</label>
				)}
			</form>
		</Dialog>
	)
}

export function AddonsPanel({
	host,
	settings,
	onChange,
	teamSuggests = [],
}: PanelProps & {
	/** Connectors the person's team suggests. Each still needs this person's own sign-in. */
	teamSuggests?: RecommendedConnector[]
}) {
	const { Button, Dialog } = usePrimitives()
	const ui = useUi()
	const [draft, setDraft] = useState<Draft | null>(null)
	const [busy, setBusy] = useState(false)
	const connected = (url: string) =>
		settings.addons.some(
			(addon) => addon.connection.kind === 'http' && addon.connection.url === url,
		)
	const available = SUGGESTED.filter((item) => !connected(item.url))
	const fromTeam = teamSuggests.filter(
		(item) => !connected(item.url) && !SUGGESTED.some((known) => known.url === item.url),
	)
	const teamUrls = new Set(teamSuggests.map((item) => item.url))
	const hasBuiltin = (id: BuiltinConnectorId) =>
		settings.addons.some(
			(addon) => addon.connection.kind === 'builtin' && addon.connection.id === id,
		)
	const readyToUse = BUILTIN_CONNECTORS.filter(
		(item) => !hasBuiltin(item.id) && (item.id !== 'web-browse' || host.browsePage),
	)
	const addBuiltin = (item: BuiltinInfo) => {
		if (item.key) {
			setDraft({
				kind: 'suggested',
				name: item.name,
				url: '',
				note: item.note,
				tokenHelp: item.key.help,
				builtin: item.id,
				server: item.server,
			})
			return
		}
		const addon: Addon = {
			id: makeId('addon'),
			name: item.name,
			connection: { kind: 'builtin', id: item.id },
			enabled: true,
			allowDestructive: false,
			note: item.note,
		}
		onChange({ ...settings, addons: [...settings.addons, addon] })
	}

	return (
		<section className="ngm-panel">
			<h2>{ui('Connectors')}</h2>
			<p className="ngm-muted">
				{ui(
					"Connect the tools you already use, so the assistant can look things up and do work in them. What it sends to a tool goes to that tool's service, and anything that would change something asks you first.",
				)}
			</p>

			<div className="ngm-addon-grid">
				{settings.addons.map((addon) => (
					<ConnectedAddon
						key={addon.id}
						addon={addon}
						host={host}
						settings={settings}
						onChange={onChange}
					/>
				))}
				{readyToUse.map((item) => (
					<div className="ngm-card ngm-addon-card" key={item.id}>
						<strong>{ui(item.name)}</strong>
						<p className="ngm-muted">{ui(item.about)}</p>
						<p className="ngm-muted">{ui('Comes with the app.')}</p>
						{item.note && <p className="ngm-muted">{ui(item.note)}</p>}
						<div className="ngm-addon-card-action">
							<Button
								variant="primary"
								aria-label={ui('Add {name}', { name: ui(item.name) })}
								onClick={() => addBuiltin(item)}
							>
								{ui('Add')}
							</Button>
						</div>
					</div>
				))}
				{available.map((item) => (
					<div className="ngm-card ngm-addon-card" key={item.name}>
						<strong>{item.name}</strong>
						<p className="ngm-muted">{ui(item.about)}</p>
						{teamUrls.has(item.url) && (
							<p className="ngm-muted">{ui('Your team suggests this.')}</p>
						)}
						{item.note && <p className="ngm-muted">{ui(item.note)}</p>}
						<div className="ngm-addon-card-action">
							<Button
								variant="primary"
								aria-label={ui('Connect {name}', { name: item.name })}
								onClick={() => setDraft({ kind: 'suggested', ...item })}
							>
								{ui('Connect')}
							</Button>
						</div>
					</div>
				))}
				{fromTeam.map((item) => (
					<div className="ngm-card ngm-addon-card" key={item.url}>
						<strong>{item.name}</strong>
						<p className="ngm-muted">
							{ui('Your team suggests this.')} {item.url}
						</p>
						<div className="ngm-addon-card-action">
							<Button
								variant="primary"
								aria-label={ui('Connect {name}', { name: item.name })}
								onClick={() => setDraft({ kind: 'own', name: item.name, url: item.url })}
							>
								{ui('Connect')}
							</Button>
						</div>
					</div>
				))}
				<div className="ngm-card ngm-addon-card">
					<strong>{ui('Something else')}</strong>
					<p className="ngm-muted">
						{ui('Any tool that speaks the Model Context Protocol, on the web or on this computer.')}
					</p>
					<div className="ngm-addon-card-action">
						<Button aria-label={ui('Connect your own')} onClick={() => setDraft({ kind: 'own' })}>
							{ui('Connect')}
						</Button>
					</div>
				</div>
			</div>

			{draft && (
				<ConnectForm
					title={
						draft.kind === 'suggested'
							? ui('Connect {name}', { name: ui(draft.name) })
							: ui('Connect your own')
					}
					onClose={() => !busy && setDraft(null)}
					draft={draft}
					host={host}
					settings={settings}
					onChange={onChange}
					onDone={() => setDraft(null)}
					onBusy={setBusy}
				/>
			)}
		</section>
	)
}
