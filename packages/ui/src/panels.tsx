import {
	type MemoryNote,
	TeamConflict,
	type TeamEntry,
	type TeamNotes,
	isConflictCopy,
	memoryNoteName,
} from '@ngomate/core'
import { useCallback, useEffect, useState } from 'react'
import { formatBytes, recommendedModelId } from './format.js'
import type { DownloadProgress, ModelInfo, NgomateHost, Settings } from './host.js'
import { usePrimitives } from './primitives.js'
import { useUi } from './words/context.js'

type PanelProps = { host: NgomateHost; settings: Settings; onChange: (settings: Settings) => void }

export function ModelPanel({ host, settings, onChange }: PanelProps) {
	const { Button, Checkbox, Chip } = usePrimitives()
	const ui = useUi()
	const [info, setInfo] = useState<ModelInfo | null>(null)
	const [progress, setProgress] = useState<DownloadProgress | null>(null)
	const [problem, setProblem] = useState<string | null>(null)
	const models = host.models

	const refresh = useCallback(async () => {
		if (models) setInfo(await models.info())
	}, [models])

	useEffect(() => {
		refresh().catch((err) => setProblem(String(err)))
	}, [refresh])

	// A download this panel did not start, because it was closed and opened again, still has to show.
	const running = progress ?? info?.models.find((model) => model.download)?.download ?? null
	const following = !progress && Boolean(running)
	useEffect(() => {
		if (!following) return
		const timer = setInterval(() => refresh().catch(() => {}), 1000)
		return () => clearInterval(timer)
	}, [following, refresh])

	const guarded = async (action: () => Promise<unknown>) => {
		setProblem(null)
		try {
			await action()
		} catch (err) {
			setProblem(err instanceof Error ? err.message : String(err))
		}
		await refresh().catch(() => {})
	}

	const server = settings.model?.kind === 'server' ? settings.model : null
	const recommended = info ? recommendedModelId(info.models, info.ramGb, info.freeDiskBytes) : null

	return (
		<section className="ngm-panel">
			<h2>{ui('Model')}</h2>
			{models && info && (
				<>
					<p className="ngm-muted">
						{ui(
							'This computer has {ram} GB of memory and {disk} of free disk. Models run here and nothing you type leaves this computer.',
							{ ram: info.ramGb, disk: formatBytes(info.freeDiskBytes) },
						)}
					</p>
					{!info.folderAvailable && (
						<p className="ngm-notice">
							{ui(
								'The model folder is not available, so its models cannot be used. Connect its drive, or choose another folder.',
							)}
						</p>
					)}
					<div className="ngm-row">
						<span className="ngm-muted ngm-grow">
							{ui('Kept in {folder}', { folder: info.folder })}
						</span>
						<Button
							onClick={() => guarded(() => models.chooseFolder())}
							disabled={Boolean(running)}
						>
							{ui('Change folder')}
						</Button>
						{!info.folderIsDefault && (
							<Button
								onClick={() => guarded(() => models.resetFolder())}
								disabled={Boolean(running)}
							>
								{ui('Use the usual folder')}
							</Button>
						)}
					</div>
					{info.freeRamGb > 0 && info.freeRamGb < 4 && !info.runningId && (
						<p className="ngm-notice">
							{ui(
								'Only {ram} GB of memory is free right now. Close other programs if the model is slow to start.',
								{ ram: info.freeRamGb },
							)}
						</p>
					)}
					{info.models.map((model) => {
						const downloading = running?.id === model.id
						const selected = settings.model?.kind === 'local' && settings.model.id === model.id
						const tooBig = model.minRamGb > info.ramGb
						return (
							<div className="ngm-card" key={model.id}>
								<div className="ngm-row">
									<strong>{model.name}</strong>
									{model.id === recommended && <Chip>{ui('Recommended for this computer')}</Chip>}
									{selected && <Chip>{ui('In use')}</Chip>}
								</div>
								<p className="ngm-muted">
									{ui('{vendor} · {license} · {size} · needs {ram} GB of memory', {
										vendor: model.vendor,
										license: model.license,
										size: formatBytes(model.sizeBytes),
										ram: model.minRamGb,
									})}
								</p>
								{tooBig && (
									<p className="ngm-notice">
										{ui(
											'This computer has less memory than this model needs. It may be very slow.',
										)}
									</p>
								)}
								{downloading && running && (
									<>
										<progress max={running.totalBytes} value={running.receivedBytes} />
										<p className="ngm-muted">
											{running.phase === 'verifying'
												? ui('Checking the file…')
												: ui('{received} of {total}', {
														received: formatBytes(running.receivedBytes),
														total: formatBytes(running.totalBytes),
													})}
										</p>
									</>
								)}
								<div className="ngm-row">
									{model.installed ? (
										<>
											<Button
												variant="primary"
												disabled={selected}
												onClick={() =>
													onChange({ ...settings, model: { kind: 'local', id: model.id } })
												}
											>
												{ui('Use this model')}
											</Button>
											<Button
												onClick={() =>
													guarded(async () => {
														await models.remove(model.id)
														if (selected) onChange({ ...settings, model: null })
													})
												}
											>
												{ui('Remove')}
											</Button>
										</>
									) : downloading ? (
										<Button onClick={() => models.cancelDownload(model.id)}>{ui('Pause')}</Button>
									) : (
										<>
											<Button
												variant="primary"
												disabled={Boolean(running)}
												onClick={() =>
													guarded(async () => {
														try {
															await models.download(model.id, setProgress)
														} finally {
															setProgress(null)
														}
													})
												}
											>
												{model.partialBytes > 0
													? ui('Resume ({size} done)', { size: formatBytes(model.partialBytes) })
													: ui('Download')}
											</Button>
											<Button onClick={() => guarded(() => models.importFile(model.id))}>
												{ui('From a file')}
											</Button>
											{model.partialBytes > 0 && (
												<Button onClick={() => guarded(() => models.remove(model.id))}>
													{ui('Discard download')}
												</Button>
											)}
										</>
									)}
								</div>
							</div>
						)
					})}
				</>
			)}
			{problem && (
				<p className="ngm-error" role="alert">
					{problem}
				</p>
			)}

			<h3>{ui('Or use a model server you run')}</h3>
			<p className="ngm-muted">
				{ui(
					'Anything that speaks the chat completions format, such as Ollama on this computer. If the address is not on this computer, what you type goes there.',
				)}
			</p>
			<ServerForm host={host} settings={settings} onChange={onChange} initial={server} />

			<h3>{ui('Answers')}</h3>
			<label className="ngm-tool-switch">
				<Checkbox
					checked={Boolean(settings.wholeAnswers)}
					onChange={(event) => onChange({ ...settings, wholeAnswers: event.target.checked })}
				/>
				<span>
					{ui('Show each answer when it is complete')}
					<span className="ngm-muted ngm-tool-about">
						{ui('Instead of watching it being written. It takes no longer either way.')}
					</span>
				</span>
			</label>
		</section>
	)
}

function ServerForm({
	host,
	settings,
	onChange,
	initial,
}: PanelProps & { initial: { baseUrl: string; model: string } | null }) {
	const { Button, Input, Chip } = usePrimitives()
	const ui = useUi()
	const [baseUrl, setBaseUrl] = useState(initial?.baseUrl ?? 'http://127.0.0.1:11434/v1')
	const [model, setModel] = useState(initial?.model ?? '')
	const [key, setKey] = useState('')
	return (
		<form
			className="ngm-form"
			onSubmit={async (event) => {
				event.preventDefault()
				if (key) await host.setSecret('model-server', key)
				setKey('')
				onChange({
					...settings,
					model: { kind: 'server', baseUrl: baseUrl.trim(), model: model.trim() },
				})
			}}
		>
			<label>
				{ui('Address')}
				<Input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} required />
			</label>
			<label>
				{ui('Model name')}
				<Input value={model} onChange={(event) => setModel(event.target.value)} required />
			</label>
			<label>
				{ui('Key, if it needs one')}
				<Input
					type="password"
					value={key}
					onChange={(event) => setKey(event.target.value)}
					autoComplete="off"
				/>
			</label>
			<div className="ngm-row">
				<Button type="submit">{initial ? ui('Update') : ui('Use this server')}</Button>
				{initial && <Chip>{ui('In use')}</Chip>}
			</div>
		</form>
	)
}

function TeamNotesGroup({
	notes,
	onMoved,
	moveToMe,
}: {
	notes: TeamNotes
	onMoved: number
	moveToMe: (name: string, text: string) => Promise<void>
}) {
	const { Button, TextArea } = usePrimitives()
	const ui = useUi()
	const [entries, setEntries] = useState<TeamEntry[]>([])
	const [open, setOpen] = useState<{ name: string; text: string } | null>(null)
	const [theirs, setTheirs] = useState<string | null>(null)
	const [problem, setProblem] = useState<string | null>(null)

	const refresh = useCallback(async () => {
		try {
			setEntries(await notes.list())
		} catch (err) {
			setProblem(err instanceof Error ? err.message : String(err))
		}
	}, [notes])
	// biome-ignore lint/correctness/useExhaustiveDependencies: listed again after a note moved here
	useEffect(() => {
		refresh()
	}, [refresh, onMoved])

	const act = async (work: () => Promise<void>) => {
		setProblem(null)
		try {
			await work()
		} catch (err) {
			if (err instanceof TeamConflict && open) {
				// Shown beside the person's own text: they decide, nothing is overwritten unasked.
				setTheirs((await notes.read(open.name)) ?? '')
			} else {
				setProblem(err instanceof Error ? err.message : String(err))
			}
		}
		await refresh()
	}

	return (
		<>
			<h3>{ui('Team notes')}</h3>
			<p className="ngm-muted">
				{ui(
					'Shared with everyone in your team. The assistant reads the ones that fit your question.',
				)}
			</p>
			{entries.length === 0 && <p className="ngm-muted">{ui('No team notes yet.')}</p>}
			{entries.map((entry) => (
				<div className="ngm-row" key={entry.name}>
					<Button
						variant="quiet"
						onClick={async () => {
							setTheirs(null)
							setOpen({ name: entry.name, text: (await notes.read(entry.name)) ?? '' })
						}}
					>
						{entry.name}
					</Button>
					{isConflictCopy(
						entry.name,
						entries.map((other) => other.name),
					) && (
						<span className="ngm-error">
							{ui(
								'a copy your sync app made when two people changed a note at once: compare it, then delete one',
							)}
						</span>
					)}
					<span className="ngm-grow" />
					<Button
						onClick={() =>
							act(async () => {
								await notes.remove(entry.name)
								if (open?.name === entry.name) setOpen(null)
							})
						}
					>
						{ui('Delete')}
					</Button>
				</div>
			))}
			{open && (
				<form
					className="ngm-form"
					onSubmit={(event) => {
						event.preventDefault()
						act(async () => {
							await notes.save(open.name, open.text)
							setTheirs(null)
						})
					}}
				>
					<label>
						{open.name}
						<TextArea
							rows={12}
							value={open.text}
							onChange={(event) => setOpen({ ...open, text: event.target.value })}
						/>
					</label>
					{theirs !== null && (
						<div className="ngm-card">
							<p className="ngm-error">
								{ui('Someone in the team changed this note since you opened it. Their version:')}
							</p>
							<pre className="ngm-pre">{theirs}</pre>
							<div className="ngm-row">
								<Button
									onClick={() => {
										setOpen({ ...open, text: theirs })
										setTheirs(null)
									}}
								>
									{ui('Keep theirs')}
								</Button>
								<Button
									onClick={() =>
										// Read just now, so saving replaces exactly what was shown.
										act(async () => {
											await notes.save(open.name, open.text)
											setTheirs(null)
										})
									}
								>
									{ui('Save mine over it')}
								</Button>
							</div>
						</div>
					)}
					<div className="ngm-row">
						<Button type="submit">{ui('Save')}</Button>
						<Button
							onClick={() =>
								act(async () => {
									await moveToMe(open.name, open.text)
									await notes.remove(open.name)
									setOpen(null)
								})
							}
						>
							{ui('Move to my notes')}
						</Button>
						<Button onClick={() => setOpen(null)}>{ui('Close')}</Button>
					</div>
				</form>
			)}
			{problem && <p className="ngm-error">{problem}</p>}
		</>
	)
}

export function MemoryPanel({
	host,
	teamNotes,
}: { host: NgomateHost; teamNotes?: TeamNotes | null }) {
	const { Button, TextArea } = usePrimitives()
	const ui = useUi()
	const [notes, setNotes] = useState<MemoryNote[]>([])
	const [open, setOpen] = useState<{ name: string; text: string } | null>(null)
	const [moved, setMoved] = useState(0)
	const [problem, setProblem] = useState<string | null>(null)

	const refresh = useCallback(async () => setNotes(await host.memory.list()), [host])
	useEffect(() => {
		refresh()
	}, [refresh])

	return (
		<section className="ngm-panel">
			<h2>{ui('Notes')}</h2>
			<p className="ngm-muted">
				{ui(
					'Notes the assistant reads at the start of a conversation. They are plain Markdown files on this computer, and it asks you before saving one.',
				)}
			</p>
			{teamNotes && <h3>{ui('My notes')}</h3>}
			{notes.length === 0 && <p className="ngm-muted">{ui('No notes yet.')}</p>}
			{notes.map((note) => (
				<div className="ngm-row" key={note.name}>
					<Button
						variant="quiet"
						onClick={async () =>
							setOpen({ name: note.name, text: (await host.memory.read(note.name)) ?? '' })
						}
					>
						{note.name}
					</Button>
					<span className="ngm-grow" />
					<Button
						onClick={async () => {
							await host.memory.remove(note.name)
							if (open?.name === note.name) setOpen(null)
							await refresh()
						}}
					>
						{ui('Delete')}
					</Button>
				</div>
			))}
			{open && (
				<form
					className="ngm-form"
					onSubmit={async (event) => {
						event.preventDefault()
						await host.memory.write(open.name, open.text)
						await refresh()
					}}
				>
					<label>
						{open.name}
						<TextArea
							rows={12}
							value={open.text}
							onChange={(event) => setOpen({ ...open, text: event.target.value })}
						/>
					</label>
					<div className="ngm-row">
						<Button type="submit">{ui('Save')}</Button>
						{teamNotes && (
							<Button
								onClick={async () => {
									setProblem(null)
									try {
										const name = memoryNoteName(open.name)
										if (!name)
											throw new Error(ui('This note needs a name that has letters or digits.'))
										await teamNotes.save(name, open.text)
										await host.memory.remove(open.name)
										setOpen(null)
										setMoved((count) => count + 1)
									} catch (err) {
										setProblem(
											err instanceof TeamConflict
												? ui('The team already has a note with this name. Rename yours first.')
												: err instanceof Error
													? err.message
													: String(err),
										)
									}
									await refresh()
								}}
							>
								{ui('Move to the team')}
							</Button>
						)}
						<Button onClick={() => setOpen(null)}>{ui('Close')}</Button>
					</div>
				</form>
			)}
			{problem && <p className="ngm-error">{problem}</p>}
			{teamNotes && (
				<TeamNotesGroup
					notes={teamNotes}
					onMoved={moved}
					moveToMe={async (name, text) => {
						if ((await host.memory.read(name)) !== null) {
							throw new Error(ui('You already have a note with this name. Rename one first.'))
						}
						await host.memory.write(name, text)
						await refresh()
					}}
				/>
			)}
		</section>
	)
}
