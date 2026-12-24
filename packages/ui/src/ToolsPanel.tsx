import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatBytes } from './format.js'
import type { DownloadProgress, NgomateHost, Settings, VoiceInfo } from './host.js'
import { languages } from './languages.js'
import { usePrimitives } from './primitives.js'
import { useAddLanguage } from './useAddLanguage.js'
import { voiceModel } from './useVoice.js'
import { useUi } from './words/context.js'
import { WELCOME_LANGUAGES } from './words/index.js'
import type { LanguageFileResult } from './words/pack.js'

/** Plain words for each voice model, smallest first in what it asks of the computer. */
const ABOUT: Record<string, string> = {
	'whisper-tiny-q5':
		'Quickest, and fine for short, clear messages. For a computer with little memory.',
	'whisper-base-q5': 'Good for most computers and most voices.',
	'whisper-small-q5': 'Hears accents and noisy rooms better. Slower, for a newer computer.',
	'whisper-large-turbo-q5':
		'The best of these for languages other than English. Slowest, for a newer computer.',
}

/**
 * Built-in tools: what the app adds on this computer, beside the model and the connectors. The
 * person's language, and voice input, whose model is fetched on the first press of the microphone and
 * managed here.
 */
export function ToolsPanel({
	host,
	settings,
	onChange,
	onAddLanguage,
}: {
	host: NgomateHost
	/** Takes a .po file the person chose as a language. Left out, there is no button for it. */
	onAddLanguage?: (file: File) => Promise<LanguageFileResult>
	settings: Settings
	/**
	 * Applied to the settings as they are when it runs: a download or a copy takes minutes, and the
	 * person may change something else meanwhile.
	 */
	onChange: (change: (current: Settings) => Partial<Settings>) => void
}) {
	const { Button, Chip, Select } = usePrimitives()
	const ui = useUi()
	const voice = host.voice
	const addLanguage = useAddLanguage(ui, onAddLanguage)
	const known = useMemo(languages, [])
	// The ones added in the app, and the one chosen, are in the list too: a select with no matching option lies.
	const all = [...known]
	for (const added of [
		...WELCOME_LANGUAGES,
		...(settings.language ? [{ code: settings.language, label: settings.language }] : []),
	])
		if (!all.some((each) => each.code === added.code))
			all.push({ code: added.code, label: added.label })
	const [info, setInfo] = useState<VoiceInfo | null>(null)
	const [progress, setProgress] = useState<Record<string, DownloadProgress>>({})
	const [problem, setProblem] = useState<string | null>(null)
	const [adding, setAdding] = useState(false)

	const refresh = useCallback(async () => {
		if (!voice) return
		try {
			setInfo(await voice.info())
		} catch (err) {
			setProblem(err instanceof Error ? err.message : String(err))
		}
	}, [voice])
	useEffect(() => {
		void refresh()
	}, [refresh])

	const act = async (work: () => Promise<void>) => {
		setProblem(null)
		try {
			await work()
		} catch (err) {
			setProblem(err instanceof Error ? err.message : String(err))
		} finally {
			await refresh()
		}
	}

	const inUse = info ? voiceModel(info, settings.voiceModel) : undefined
	const add = voice?.add?.bind(voice)
	return (
		<section className="ngm-panel">
			<h2>{ui('Built-in tools')}</h2>
			<p className="ngm-muted">
				{ui(
					'What NGOmate adds on this computer. Each works without the internet once it is set up.',
				)}
			</p>
			<section className="ngm-tool-card" aria-label={ui('Your language')}>
				<h3>{ui('Your language')}</h3>
				<p>
					{ui(
						"What you speak is heard as this language, answers are written in it, and the app's own words follow it where they are translated.",
					)}
				</p>
				<label>
					{ui('Language')}
					<Select
						value={settings.language ?? ''}
						onChange={(event) => {
							const language = event.target.value || undefined
							onChange(() => ({ language }))
						}}
					>
						<option value="">{ui('Whichever I use')}</option>
						{all.map((language) => (
							<option key={language.code} value={language.code}>
								{language.label}
							</option>
						))}
					</Select>
				</label>
				{addLanguage.button}
				{addLanguage.message}
				<p className="ngm-muted">
					{ui(
						'How well it works depends on the models. Try it, and pick a speech model below or add one made for your language.',
					)}
				</p>
			</section>
			{voice && (
				<section className="ngm-tool-card" aria-label={ui('Voice')}>
					<h3>{ui('Voice')}</h3>
					<p>
						{ui(
							'Speak instead of typing: press the microphone in the message field, and what you say is written into it for you to read before sending.',
						)}
					</p>
					<p className="ngm-muted">
						{ui(
							'It is turned into text on this computer and then dropped. Nothing is recorded or sent anywhere.',
						)}
					</p>
					{problem && (
						<p className="ngm-error" role="alert">
							{problem}
						</p>
					)}
					{!info ? (
						<p className="ngm-muted">{ui('Looking…')}</p>
					) : (
						<ul className="ngm-tool-options">
							{info.models.map((model) => {
								const running = progress[model.id] ?? model.download
								const used = inUse?.id === model.id && model.installed
								return (
									<li key={model.id}>
										<div className="ngm-tool-option-head">
											<strong>{model.name}</strong>
											<span className="ngm-muted">{formatBytes(model.sizeBytes)}</span>
											{used && <Chip>{ui('In use')}</Chip>}
											{!model.installed && model.id === info.recommended && (
												<Chip>{ui('Suits this computer')}</Chip>
											)}
										</div>
										<p className="ngm-muted">{ui(ABOUT[model.id] ?? 'Added by you.')}</p>
										<div className="ngm-row">
											{running ? (
												<>
													<span className="ngm-muted">
														{running.phase === 'verifying'
															? ui('Checking the download…')
															: ui('{done} of {total}', {
																	done: formatBytes(running.receivedBytes),
																	total: formatBytes(running.totalBytes),
																})}
													</span>
													<Button onClick={() => void act(() => voice?.cancelDownload(model.id))}>
														{ui('Pause')}
													</Button>
												</>
											) : model.installed ? (
												<>
													{!used && (
														<Button
															variant="primary"
															onClick={() => onChange(() => ({ voiceModel: model.id }))}
														>
															{ui('Use this')}
														</Button>
													)}
													<Button
														variant="quiet"
														onClick={() =>
															void act(async () => {
																await voice?.remove(model.id)
																onChange((current) =>
																	current.voiceModel === model.id ? { voiceModel: undefined } : {},
																)
															})
														}
													>
														{ui('Remove')}
													</Button>
												</>
											) : (
												<Button
													onClick={() =>
														void act(async () => {
															try {
																await voice?.download(model.id, (next) =>
																	setProgress((all) => ({ ...all, [model.id]: next })),
																)
															} finally {
																// Finished, paused or failed: the row shows what the computer has now.
																setProgress(({ [model.id]: _done, ...rest }) => rest)
															}
															// Unless the person picked or added another while this was coming down.
															const before = settings.voiceModel
															if (!inUse?.installed)
																onChange((current) =>
																	current.voiceModel === before ? { voiceModel: model.id } : {},
																)
														})
													}
												>
													{model.partialBytes ? ui('Go on downloading') : ui('Download')}
												</Button>
											)}
										</div>
									</li>
								)
							})}
						</ul>
					)}
					{add && (
						<>
							<p className="ngm-muted">
								{ui(
									"Is your language heard badly? Add a speech model made for it: a Whisper model in whisper.cpp's format (a .bin file). It runs on this computer like the others. Only add files from someone you trust.",
								)}
							</p>
							<div className="ngm-row">
								<Button
									disabled={adding}
									onClick={() => {
										setAdding(true)
										void act(async () => {
											try {
												const added = await add()
												if (added) onChange(() => ({ voiceModel: added }))
											} finally {
												setAdding(false)
											}
										})
									}}
								>
									{adding ? ui('Adding the model…') : ui('Add your own speech model')}
								</Button>
							</div>
						</>
					)}
				</section>
			)}
		</section>
	)
}
