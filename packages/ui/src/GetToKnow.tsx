import { DATA_CLASSES, type DataClass, type ModelClient, memoryNoteName } from '@ngomate/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
	type About,
	PROFILE_NOTE,
	QUESTIONS,
	REST,
	type Upkeep,
	aboutText,
	fileText,
	firstThings,
	isThin,
	onePageText,
	pageParts,
	readAbout,
	toldOn,
	upkeepOf,
} from './about.js'
import { type Fact, proposeFacts, withFacts } from './facts.js'
import { formatBytes } from './format.js'
import type { NgomateHost, PickedDocument } from './host.js'
import { ICONS, Icon } from './icons.js'
import { type Material, linksIn, material, materialNote, pageText } from './material.js'
import { usePrimitives } from './primitives.js'
import { spokenCard, useReadAloud } from './readAloud.js'
import { useAddLanguage } from './useAddLanguage.js'
import type { useVoice } from './useVoice.js'
import { type Translate, languagesToChoose, wordsFor } from './words/index.js'
import type { LanguageFileResult } from './words/pack.js'

type Step =
	| { at: 'closed' }
	| { at: 'asking'; index: number; about: About }
	| { at: 'adding'; about: About }
	| { at: 'proposing'; about: About; done: number }
	| { at: 'review'; about: About; hadRest: boolean }
	| { at: 'done'; about: About; shown: number; saved?: boolean }
	| { at: 'send'; about: About; told: string | null; leftOut: string[]; saved: boolean }

/**
 * Getting to know the person's work: one question at a time, answered in the message box by typing or
 * speaking, and kept as a memory note only once they have read it and said so. No model is needed.
 */
/** The model that may read what was shown, or why none does. */
export type FactReader = (items: Material[]) => Promise<{ client: ModelClient } | { why: string }>

export function useGetToKnow(
	host: NgomateHost,
	fill: (text: string) => void,
	classes: { notes: DataClass; document: (file: PickedDocument) => DataClass },
	ui: Translate,
) {
	const [step, setStep] = useState<Step>({ at: 'closed' })
	// Null until looked, so the invitation never flashes before a note that is there.
	const [known, setKnown] = useState<boolean | null>(null)
	const [upkeep, setUpkeep] = useState<Upkeep | null>(null)
	const [problem, setProblem] = useState<string | null>(null)
	const [items, setItems] = useState<Material[]>([])
	const [reading, setReading] = useState<string | null>(null)
	// A page that arrives after the person stopped belongs to nothing.
	const round = useRef(0)
	const [facts, setFacts] = useState<Fact[]>([])
	const [ticked, setTicked] = useState<Fact[]>([])
	const [note, setNote] = useState<string | null>(null)
	const stopModel = useRef<AbortController | null>(null)
	// What was heard and not yet said to be right, and the first part of an answer asked to say more.
	const [heard, setHeard] = useState<string | null>(null)
	const [first, setFirst] = useState<string | null>(null)

	const clear = () => {
		round.current += 1
		setItems([])
		setReading(null)
		setProblem(null)
		setFacts([])
		setTicked([])
		setNote(null)
		stopModel.current?.abort()
	}

	useEffect(() => {
		let current = true
		host.memory
			.read(PROFILE_NOTE)
			.then((text) => {
				if (!current) return
				setKnown(text !== null)
				setUpkeep(text === null ? null : upkeepOf(text, new Date().toISOString().slice(0, 10)))
			})
			.catch(() => current && setKnown(false))
		return () => {
			current = false
		}
	}, [host])

	const ask = useCallback(
		(index: number, about: About) => {
			setHeard(null)
			setFirst(null)
			const question = QUESTIONS[index]
			if (question) {
				fill(about.answers[question.id] ?? '')
				setStep({ at: 'asking', index, about })
				return
			}
			fill('')
			setStep({ at: 'adding', about })
		},
		[fill],
	)

	/** From what was told and shown to the page that asks whether to keep it. */
	const review = (about: About, shown: number) => {
		fill('')
		const told = Object.values(about.answers).some((answer) => answer.trim()) || about.rest
		setStep(
			told || shown ? { at: 'review', about, hadRest: Boolean(about.rest) } : { at: 'closed' },
		)
	}

	const begin = async (on: (about: About) => void) => {
		clear()
		try {
			const text = await host.memory.read(PROFILE_NOTE)
			on(readAbout(text ?? ''))
		} catch (err) {
			// Going on would end by writing over what could not be read.
			setProblem(err instanceof Error ? err.message : String(err))
		}
	}

	/** A link is read, anything else is kept as it was pasted. */
	const add = async (entry: string) => {
		const links = linksIn(entry)
		setProblem(null)
		fill('')
		if (!links.length) {
			const first = entry.trim().split('\n')[0] ?? ''
			const name = first.length > 40 ? `${first.slice(0, 40).replace(/\s+\S*$/, '')}…` : first
			setItems((known) => [...known, material(name, entry, ui('pasted'))])
			return
		}
		const mine = round.current
		const failed: string[] = []
		for (const link of links) {
			try {
				if (!host.fetchText) throw new Error('Links cannot be opened here. Paste the text instead.')
				setReading(new URL(link).host)
				const page = pageText(await host.fetchText(link))
				if (!page.text) throw new Error('There was no text on this page. Paste it instead.')
				if (mine !== round.current) return
				const name = page.title || new URL(link).host
				setItems((known) => [...known, material(name, page.text, ui('from {link}', { link }))])
			} catch (err) {
				failed.push(`${link}: ${ui(err instanceof Error ? err.message : String(err))}`)
			}
		}
		if (mine !== round.current) return
		setReading(null)
		if (failed.length) setProblem(failed.join(' '))
	}

	/** Files added while it is asking or listening. */
	const take = useCallback(
		(files: PickedDocument[]) => {
			const strictness = (label: DataClass) => DATA_CLASSES.indexOf(label)
			// As a note it would count as notes do, so a more sensitive file is not made into one.
			const allowed = strictness(classes.notes)
			const kept = files.filter((file) => strictness(classes.document(file)) <= allowed)
			const refused = files.filter((file) => !kept.includes(file))
			setProblem(
				refused.length
					? ui(
							'{names}: your AI-use policy treats this as more sensitive than a note, so it is not kept. Attach it to a chat when you need it.',
							{ names: refused.map((file) => file.name).join(', ') },
						)
					: null,
			)
			setItems((known) => [
				...known,
				...kept.map((file) =>
					material(
						file.name.replace(/\.\w+$/, ''),
						file.text,
						ui('from the file {name}', { name: file.name }),
						file.truncated,
					),
				),
			])
		},
		[classes.notes, classes.document, ui],
	)

	/** Asks the model what the shown things say, one at a time, then shows it all for a yes or no. */
	const finish = async (reader: FactReader) => {
		if (step.at !== 'adding') return
		const { about } = step
		if (!items.length) return review(about, 0)
		const mine = round.current
		const abort = new AbortController()
		stopModel.current = abort
		setFacts([])
		setTicked([])
		setNote(null)
		setProblem(null)
		setStep({ at: 'proposing', about, done: 0 })
		const found: Fact[] = []
		try {
			const model = await reader(items)
			if ('why' in model) setNote(model.why)
			else {
				for (const [index, item] of items.entries()) {
					if (mine !== round.current || abort.signal.aborted) break
					setStep({ at: 'proposing', about, done: index })
					found.push(...(await proposeFacts(model.client, item, abort.signal)))
				}
				if (!found.length && !abort.signal.aborted) {
					setNote(ui('I could not pick out facts. What you showed me is still kept as notes.'))
				}
			}
		} catch (err) {
			if (!abort.signal.aborted) {
				setNote(
					ui('I could not read it all: {why}', {
						why: err instanceof Error ? err.message : String(err),
					}),
				)
			}
		}
		if (mine !== round.current) return
		setFacts(found)
		review(about, items.length)
	}

	/** Shows what would go into the file, read now, so it holds what was changed under Notes. */
	const send = async () => {
		setProblem(null)
		try {
			const text = await host.memory.read(PROFILE_NOTE)
			if (text === null) {
				setKnown(false)
				setStep({ at: 'closed' })
				return
			}
			setStep({ at: 'send', about: readAbout(text), told: toldOn(text), leftOut: [], saved: false })
		} catch (err) {
			setProblem(err instanceof Error ? err.message : String(err))
		}
	}

	const save = async () => {
		if (step.at !== 'send') return
		setProblem(null)
		try {
			const text = fileText(step.about, step.told, step.leftOut, ui)
			if (await host.saveDocument(`${ui('About our work')}.md`, text))
				setStep({ ...step, saved: true })
		} catch (err) {
			setProblem(err instanceof Error ? err.message : String(err))
		}
	}

	/** Saves the one page of who they are and what they need, as it is on the card. */
	const savePage = async () => {
		if (step.at !== 'done') return
		setProblem(null)
		try {
			if (
				await host.saveDocument(
					`${ui('Who we are and what we need')}.md`,
					onePageText(step.about, ui),
				)
			)
				setStep({ ...step, saved: true })
		} catch (err) {
			setProblem(err instanceof Error ? err.message : String(err))
		}
	}

	const answer = (text: string) => {
		if (step.at !== 'asking') return
		const id = QUESTIONS[step.index]?.id as string
		const whole = [first, text].filter(Boolean).join(' ')
		ask(step.index + 1, { ...step.about, answers: { ...step.about.answers, [id]: whole } })
	}

	/** A yes to what was heard. A very short first answer is asked about once more. */
	const yes = () => {
		if (heard === null) return
		if (first === null && isThin(heard)) {
			setFirst(heard)
			setHeard(null)
			fill('')
		} else answer(heard)
	}

	const keep = async () => {
		if (step.at !== 'review') return
		setProblem(null)
		try {
			const today = new Date().toISOString().slice(0, 10)
			const taken = new Set((await host.memory.list()).map((note) => note.name))
			for (const item of items) {
				const base = memoryNoteName(`from ${item.name}`)
				let name = base
				for (let n = 2; taken.has(name); n++) name = `${base}-${n}`
				taken.add(name)
				await host.memory.write(name, materialNote(item, item.name, today, ui))
				// Kept ones leave the list, so trying again after a failure saves none of them twice.
				setItems((known) => known.filter((each) => each !== item))
			}
			const yes = ticked.filter((fact) => items.includes(fact.item))
			const about = withFacts(step.about, yes, today, ui)
			const written = aboutText(about, today, ui)
			await host.memory.write(PROFILE_NOTE, written)
			setUpkeep(upkeepOf(written, today))
			setKnown(true)
			setStep({ at: 'done', about, shown: items.length })
		} catch (err) {
			setProblem(err instanceof Error ? err.message : String(err))
		}
	}

	return {
		step,
		known,
		upkeep,
		problem,
		items,
		reading,
		start: () => begin((about) => ask(0, about)),
		/** Straight to showing what they have, without the questions. */
		show: () => begin((about) => setStep({ at: 'adding', about })),
		add,
		take,
		drop: (item: Material) => setItems((known) => known.filter((each) => each !== item)),
		finish,
		/** Stops the model; what it found so far is still shown. */
		enough: () => stopModel.current?.abort(),
		facts: facts.filter((fact) => items.includes(fact.item)),
		ticked,
		note,
		tick: (fact: Fact) =>
			setTicked((yes) =>
				yes.includes(fact) ? yes.filter((each) => each !== fact) : [...yes, fact],
			),
		answer,
		keep,
		send,
		save,
		savePage,
		toggle: (part: string) =>
			step.at === 'send' &&
			setStep({
				...step,
				saved: false,
				leftOut: step.leftOut.includes(part)
					? step.leftOut.filter((each) => each !== part)
					: [...step.leftOut, part],
			}),
		heard,
		followUp: first !== null,
		hear: (text: string) => setHeard((known) => (known ? `${known} ${text}` : text)),
		yes,
		no: () => setHeard(null),
		// Skipping the follow-up keeps what was already said.
		skip: () => {
			if (step.at !== 'asking') return
			if (first) answer('')
			else ask(step.index + 1, step.about)
		},
		back: () => step.at === 'asking' && ask(step.index - 1, step.about),
		edit: (about: About) => step.at === 'review' && setStep({ ...step, about }),
		close: () => {
			clear()
			fill('')
			setStep({ at: 'closed' })
		},
	}
}

export function GetToKnow({
	knowing,
	reader,
	aloud,
	onAloud,
	voiceInput,
	dismissed,
	onDismiss,
	onStart,
	language,
	onLanguage,
	onAddLanguage,
}: {
	language: string
	onLanguage: (code: string) => void
	onAddLanguage?: (file: File) => Promise<LanguageFileResult>
	knowing: ReturnType<typeof useGetToKnow>
	reader: FactReader
	/** Read every new card out, for someone who does not read. */
	aloud: boolean
	onAloud: (on: boolean) => void
	/** The microphone, when the app has one. Nothing is read aloud while it is on. */
	voiceInput: ReturnType<typeof useVoice>
	/** The person said not now: only a quiet way back is left. */
	dismissed: boolean
	onDismiss: () => void
	/** Asks the assistant the suggestion, as if it had been typed and sent. */
	onStart: (text: string) => void
}) {
	const { Button, Select, TextArea } = usePrimitives()
	const { step, known, upkeep, problem } = knowing
	const column = useRef<HTMLElement>(null)
	// A card taller than the window must open at its title, not where the last one was scrolled to.
	useEffect(() => {
		if (step.at === 'review' || step.at === 'send') column.current?.scrollIntoView?.()
	}, [step.at])
	const ui = wordsFor(language)
	const addLanguage = useAddLanguage(ui, onAddLanguage)
	const voice = useReadAloud(language, ui)
	const { speak, stop } = voice
	const card = step.at === 'closed' ? `closed ${known} ${dismissed}` : step.at
	const question = step.at === 'asking' ? step.index : 0
	const listening = voiceInput.status.kind === 'listening'
	const fetching = voiceInput.status.kind === 'getting-ready'
	const wanted = voiceInput.needsSetup
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again when another card is shown
	useEffect(() => {
		if (aloud && !listening && column.current) speak(spokenCard(column.current, ui))
		else stop()
	}, [
		aloud,
		card,
		question,
		knowing.heard,
		knowing.followUp,
		listening,
		fetching,
		wanted,
		speak,
		stop,
		ui,
	])
	const listen = voice.available && (
		<>
			<Button
				variant="quiet"
				className="ngm-about-listen"
				data-listen
				aria-pressed={aloud}
				aria-label={ui(aloud ? 'Stop reading aloud' : 'Read this aloud')}
				title={ui(aloud ? 'Stop reading aloud' : 'Read this aloud')}
				onClick={() => {
					if (aloud) stop()
					onAloud(!aloud)
				}}
			>
				<Icon path={ICONS.speaker} size={24} />
			</Button>
			{aloud && voice.problem && <p className="ngm-muted">{voice.problem}</p>}
		</>
	)
	// Points at the message box: that is where answers and things to show go.
	const arrow = (
		<div className="ngm-about-arrow" aria-hidden="true">
			<Icon path={ICONS.mic} size={28} />
			<Icon path={ICONS.down} size={48} />
		</div>
	)
	const alert = problem && (
		<p className="ngm-error" role="alert">
			{ui(problem)}
		</p>
	)

	const shown = knowing.items.length > 0 && (
		<ul className="ngm-about-shown" aria-label={ui('What you showed me')}>
			{knowing.items.map((item, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: two pasted pieces can be alike
				<li key={index}>
					<span>
						{item.name}
						<span className="ngm-muted">
							{' '}
							{ui(item.cut ? '{count} characters, the rest cut' : '{count} characters', {
								count: item.text.length.toLocaleString(language),
							})}
						</span>
					</span>
					<Button
						variant="quiet"
						aria-label={ui('Remove {name}', { name: item.name })}
						onClick={() => knowing.drop(item)}
					>
						{ui('Remove')}
					</Button>
				</li>
			))}
		</ul>
	)

	if (step.at === 'closed') {
		if (known === null) return null
		if (known || dismissed) {
			return (
				<div className="ngm-about-link">
					{alert}
					{known &&
						upkeep &&
						upkeepLines(upkeep, ui).map((line) => (
							<p key={line} className="ngm-muted">
								{line}
							</p>
						))}
					<Button variant="quiet" onClick={() => void knowing.start()}>
						{ui(known ? 'Change what I know about your work' : 'Tell me about your work')}
					</Button>
					{known && (
						<Button variant="quiet" onClick={() => void knowing.show()}>
							{ui('Add notes, files or links')}
						</Button>
					)}
					{known && (
						<Button variant="quiet" onClick={() => void knowing.send()}>
							{ui('Send my file')}
						</Button>
					)}
				</div>
			)
		}
		return (
			<section ref={column} className="ngm-about" lang={language} aria-label={ui('Get to know us')}>
				{listen}
				<div className="ngm-about-language">
					<Icon path={ICONS.globe} />
					<Select
						aria-label={ui('Your language')}
						value={language}
						onChange={(event) => onLanguage(event.target.value)}
					>
						{languagesToChoose().map((each) => (
							<option key={each.code} value={each.code} lang={each.code}>
								{each.label}
							</option>
						))}
					</Select>
					{addLanguage.button}
				</div>
				{addLanguage.message}
				<h3>{ui('Tell me about your work')}</h3>
				<p>
					{ui(
						'Your community, your projects, what you need and what is hard. Paste anything that helps me understand: notes, web links, files. Then I can help you get around.',
					)}
				</p>
				<p className="ngm-muted">
					{ui(
						'A few minutes. Type or speak, in your own language, and skip anything. It stays on this computer.',
					)}
				</p>
				{alert}
				<div className="ngm-about-actions">
					{voiceInput.available && (
						<Button
							variant="primary"
							onClick={() => {
								onAloud(true)
								void knowing.start()
							}}
						>
							<Icon path={ICONS.mic} /> {ui('Talk with me')}
						</Button>
					)}
					<Button
						variant={voiceInput.available ? undefined : 'primary'}
						onClick={() => void knowing.start()}
					>
						{ui(voiceInput.available ? 'Type instead' : 'Get started')}
					</Button>
					<Button onClick={() => void knowing.show()}>{ui('Add files or links')}</Button>
					<Button variant="quiet" onClick={onDismiss}>
						{ui('Not now')}
					</Button>
				</div>
			</section>
		)
	}

	if (step.at === 'asking') {
		const question = QUESTIONS[step.index]
		const { status } = voiceInput
		return (
			<>
				<section
					ref={column}
					className="ngm-about"
					aria-label={ui('Get to know us')}
					aria-live="polite"
				>
					{listen}
					<p className="ngm-muted">
						{ui('Question {n} of {total}', { n: step.index + 1, total: QUESTIONS.length })}
					</p>
					<h3>{ui((knowing.followUp ? question?.more : question?.ask) ?? '')}</h3>
					{knowing.heard === null ? (
						<>
							<p className="ngm-muted">
								{knowing.followUp ? '' : `${ui(question?.why ?? '')} `}
								{!wanted &&
									ui(
										voiceInput.available
											? 'Press the microphone and speak, or type below.'
											: 'Answer in the box below.',
									)}
							</p>
							{voiceInput.available && (
								<div className="ngm-about-talk">
									{wanted ? (
										// The voice model, asked for with a picture, not a window full of words.
										<>
											<Button
												variant="primary"
												className="ngm-about-mic"
												data-listen
												aria-label={ui('Download {size}', { size: formatBytes(wanted.sizeBytes) })}
												onClick={() => void voiceInput.setUp(wanted)}
											>
												<Icon path={ICONS.down} size={40} />
											</Button>
											<p>
												{ui(
													'Press the arrow to get what I need to hear you: {size}, once. Then it works without the internet.',
													{ size: formatBytes(wanted.sizeBytes) },
												)}
											</p>
											<p className="ngm-muted">{ui('What you say stays on this computer.')}</p>
											<Button variant="quiet" onClick={voiceInput.dismissSetup}>
												{ui('Not now')}
											</Button>
										</>
									) : status.kind === 'getting-ready' ? (
										<>
											<Icon path={ICONS.down} size={40} />
											<progress
												aria-label={ui('Getting voice ready…')}
												max={status.progress?.totalBytes}
												value={status.progress?.receivedBytes}
											/>
											<output>{ui('Getting voice ready…')}</output>
										</>
									) : (
										<>
											<Button
												variant={listening ? 'danger' : 'primary'}
												className="ngm-about-mic"
												data-listen
												aria-label={ui(listening ? 'I am done speaking' : 'Speak your answer')}
												disabled={status.kind === 'writing'}
												onClick={() => void voiceInput.press()}
											>
												<Icon path={listening ? ICONS.stop : ICONS.mic} size={40} />
											</Button>
											<output>
												{ui(
													listening
														? 'Listening. Press again when you are done.'
														: status.kind === 'writing'
															? 'Writing it down…'
															: '',
												)}
											</output>
										</>
									)}
								</div>
							)}
						</>
					) : (
						<>
							<p className="ngm-muted">{ui('I heard:')}</p>
							<p className="ngm-about-heard">{knowing.heard}</p>
							<p>{ui('Is that right?')}</p>
							<div className="ngm-about-actions">
								<Button variant="primary" onClick={knowing.yes}>
									<Icon path={ICONS.check} size={20} /> {ui('Yes')}
								</Button>
								<Button onClick={knowing.no}>
									<Icon path={ICONS.close} size={20} /> {ui('No, again')}
								</Button>
							</div>
						</>
					)}
					{shown}
					{alert}
					<div className="ngm-about-actions">
						{step.index > 0 && <Button onClick={knowing.back}>{ui('Back')}</Button>}
						<Button onClick={knowing.skip}>{ui('Skip')}</Button>
						<Button variant="quiet" onClick={knowing.close}>
							{ui('Stop')}
						</Button>
					</div>
				</section>
				{!voiceInput.available && arrow}
			</>
		)
	}

	if (step.at === 'adding') {
		return (
			<>
				<section
					ref={column}
					className="ngm-about"
					aria-label={ui('Get to know us')}
					aria-live="polite"
				>
					{listen}
					<h3>{ui('Show me what you already have')}</h3>
					<p>
						{ui(
							'Paste anything that helps me understand your work: notes, a web link, or a past proposal or report. Press Enter after each, or attach and drop files.',
						)}
					</p>
					<p className="ngm-muted">
						{ui(
							'I keep it as notes and read it when it helps. A link is opened from this computer, so that site sees the visit.',
						)}
					</p>
					{shown}
					{knowing.reading && <output>{ui('Reading {name}…', { name: knowing.reading })}</output>}
					{alert}
					<div className="ngm-about-actions">
						<Button
							variant="primary"
							disabled={Boolean(knowing.reading)}
							onClick={() => void knowing.finish(reader)}
						>
							{ui(knowing.items.length ? 'Done' : 'Nothing to add')}
						</Button>
						<Button variant="quiet" onClick={knowing.close}>
							{ui('Stop')}
						</Button>
					</div>
				</section>
				{arrow}
			</>
		)
	}

	if (step.at === 'proposing') {
		return (
			<section
				ref={column}
				className="ngm-about"
				aria-label={ui('Get to know us')}
				aria-live="polite"
			>
				{listen}
				<h3>{ui('Reading what you showed me')}</h3>
				<p className="ngm-muted">
					{ui('{n} of {total}. This can take a few minutes on this computer.', {
						n: step.done + 1,
						total: knowing.items.length,
					})}
				</p>
				<div className="ngm-about-actions">
					<Button onClick={knowing.enough}>{ui('That is enough')}</Button>
					<Button variant="quiet" onClick={knowing.close}>
						{ui('Stop')}
					</Button>
				</div>
			</section>
		)
	}

	if (step.at === 'review') {
		const { about } = step
		// Only what was told, so nobody scrolls past empty boxes. What they added by hand comes last.
		const told = QUESTIONS.filter((question) => about.answers[question.id] !== undefined)
		const nothing =
			!knowing.items.length &&
			!about.rest.trim() &&
			!Object.values(about.answers).some((a) => a.trim())
		return (
			<section ref={column} className="ngm-about" lang={language} aria-label={ui('Get to know us')}>
				{listen}
				<h3>{ui('This is what I will remember')}</h3>
				<p className="ngm-muted">
					{ui('Change anything that is wrong. Nothing is kept until you say so.')}
				</p>
				<div className="ngm-about-fields">
					{told.map((question) => (
						<label key={question.id}>
							<span>{ui(question.heading)}</span>
							<TextArea
								rows={2}
								value={about.answers[question.id]}
								onChange={(event) =>
									knowing.edit({
										...about,
										answers: { ...about.answers, [question.id]: event.target.value },
									})
								}
							/>
						</label>
					))}
					{step.hadRest && (
						<label>
							<span>{ui('Also in your note')}</span>
							<TextArea
								rows={4}
								value={about.rest}
								onChange={(event) => knowing.edit({ ...about, rest: event.target.value })}
							/>
						</label>
					)}
				</div>
				{shown}
				{knowing.facts.length > 0 && (
					<>
						<p>
							{ui('These sentences of yours say something about your work. Tick what to keep.')}
						</p>
						<ul className="ngm-about-facts" aria-label={ui('Facts I found')}>
							{knowing.facts.map((fact, index) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: the list only loses whole items
								<li key={index}>
									<label>
										<input
											type="checkbox"
											checked={knowing.ticked.includes(fact)}
											onChange={() => knowing.tick(fact)}
										/>
										<span>
											{fact.text}
											<span className="ngm-muted">{fact.item.name}</span>
										</span>
									</label>
								</li>
							))}
						</ul>
					</>
				)}
				{knowing.note && <p className="ngm-muted">{ui(knowing.note)}</p>}
				{alert}
				<div className="ngm-about-actions">
					<Button variant="primary" disabled={nothing} onClick={() => void knowing.keep()}>
						{ui('Keep this')}
					</Button>
					<Button variant="quiet" onClick={knowing.close}>
						{ui('Throw it away')}
					</Button>
				</div>
			</section>
		)
	}

	if (step.at === 'send') {
		const { about, leftOut } = step
		const parts = QUESTIONS.filter((question) => about.answers[question.id]?.trim()).map(
			(question) => ({ id: question.id, heading: ui(question.heading) }),
		)
		if (about.rest.trim()) parts.push({ id: REST, heading: ui('Also in your note') })
		return (
			<section ref={column} className="ngm-about" aria-label={ui('Send my file')}>
				{listen}
				<h3>{ui('Send my file')}</h3>
				<p className="ngm-muted">
					{ui(
						'Untick what should stay with you, then read the rest: names and private details in it go along. You save a copy and share it yourself.',
					)}
				</p>
				<div className="ngm-about-parts">
					{parts.map((part) => (
						<label key={part.id}>
							<input
								type="checkbox"
								checked={!leftOut.includes(part.id)}
								onChange={() => knowing.toggle(part.id)}
							/>
							{part.heading}
						</label>
					))}
				</div>
				<TextArea
					aria-label={ui('What the file will say')}
					className="ngm-about-file"
					rows={10}
					readOnly
					value={fileText(about, step.told, leftOut, ui)}
				/>
				{alert}
				{step.saved && (
					<output>{ui('Saved. Attach or paste it wherever it should be used.')}</output>
				)}
				<div className="ngm-about-actions">
					<Button
						variant="primary"
						disabled={parts.every((part) => leftOut.includes(part.id))}
						onClick={() => void knowing.save()}
					>
						{ui('Save a copy')}
					</Button>
					<Button variant="quiet" onClick={knowing.close}>
						{ui('Close')}
					</Button>
				</div>
			</section>
		)
	}

	const groups = pageParts(step.about, ui)
	const next = [
		...(step.shown ? [ui('What do you understand about our work, and what is missing?')] : []),
		...firstThings(step.about, ui),
	][0]
	return (
		<section ref={column} className="ngm-about" lang={language} aria-label={ui('Get to know us')}>
			{listen}
			<h3>{ui('Thank you. Here is your work on one page.')}</h3>
			<p className="ngm-muted">{ui('I kept it. You can read and change it under Notes.')}</p>
			{groups.length > 0 && (
				<div className="ngm-about-page">
					{groups.map((group) => (
						<div key={group.heading}>
							<p className="ngm-about-group">{group.heading}</p>
							{group.items.map((item, at) => (
								// Two answers can be the same words, so the place is the key.
								// biome-ignore lint/suspicious/noArrayIndexKey: a fixed list in a fixed order
								<p key={at}>
									{item.heading && <strong>{item.heading}: </strong>}
									{item.answer}
								</p>
							))}
						</div>
					))}
				</div>
			)}
			{alert}
			{step.saved && <output>{ui('Saved. Attach or paste it wherever it should be used.')}</output>}
			{groups.length > 0 && (
				<div className="ngm-about-actions">
					<Button variant="primary" onClick={() => void knowing.savePage()}>
						{ui('Save my page')}
					</Button>
					<Button variant="quiet" onClick={() => void knowing.send()}>
						{ui('Send my file')}
					</Button>
				</div>
			)}
			{next && (
				<div className="ngm-about-next">
					<p className="ngm-muted">{ui('One thing to do next:')}</p>
					<div className="ngm-about-try">
						<Button
							onClick={() => {
								knowing.close()
								onStart(next)
							}}
						>
							{next}
						</Button>
					</div>
				</div>
			)}
		</section>
	)
}

/** What needs a look in what the app knows, as short lines: what is missing, what is old, how long ago it was told. */
function upkeepLines(upkeep: Upkeep, ui: Translate): string[] {
	const names = (ids: string[]) =>
		QUESTIONS.filter((each) => ids.includes(each.id))
			.map((each) => ui(each.heading))
			.join(', ')
	return [
		upkeep.missing.length ? ui('Not told yet: {parts}', { parts: names(upkeep.missing) }) : '',
		upkeep.old.length
			? ui('A fact from a document is over a year old, worth checking: {parts}', {
					parts: names(upkeep.old),
				})
			: '',
		upkeep.staleDays !== null
			? ui('It is over {months} months since you last told me anything.', {
					months: Math.floor(upkeep.staleDays / 30),
				})
			: '',
	].filter(Boolean)
}
