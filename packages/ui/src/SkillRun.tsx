import {
	type Budget,
	type ModelClient,
	PACK_LIMITS,
	type Pack,
	type Run,
	type SavedRun,
	type SkillFile,
	type SkillNote,
	type SkillStep,
	type Verdicts,
	back,
	columnKey,
	columnsOf,
	currentStep,
	gatheredFor,
	isDone,
	itemAt,
	itemsOf,
	keepSkillNote,
	limitOf,
	optionsOf,
	packFiles,
	parseSavedRun,
	parseSkillFile,
	readPack,
	readSkillNotes,
	rowLines,
	runIdOf,
	serializeSavedRun,
	serializeSkillFile,
	startRun,
	submit,
	summarizeSkill,
} from '@ngomate/core'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type About, PROFILE_NOTE, readAbout } from './about.js'
import { formatBytes } from './format.js'
import type { NgomateHost } from './host.js'
import { ICONS, Icon } from './icons.js'
import { linksIn, pageText } from './material.js'
import { usePrimitives } from './primitives.js'
import { spokenCard, useReadAloud } from './readAloud.js'
import { skillsChanged } from './skillChange.js'
import { budgetTable, outcomeWords, resultText, verdictList } from './skillFile.js'
import { type Found, findInText, quoteChecks } from './skillFind.js'
import { localizeSkill } from './skillLocal.js'
import { draftSkill } from './skillMaker.js'
import { HOME_SKILLS, chooseSkills } from './skillPicks.js'
import { writeText } from './skillWrite.js'
import type { useVoice } from './useVoice.js'
import { type Translate, wordsFor } from './words/index.js'

/** Columns that hold a number, so a phone shows its number keys. */
const NUMBER_COLUMN = /quantity|cost|amount|price|number|how many|month|count/i

/** A call or a page is read in pieces up to this long. */
const MAX_SOURCE_CHARS = 100_000

type Reader = (items: { text: string }[]) => Promise<{ client: ModelClient } | { why: string }>

type Proposal = {
	/** The text was too long to read to the end. */
	cutOff: boolean

	items: Found[]
	checks: ('found' | 'missing' | 'short' | null)[]
	kept: boolean[]
}

export type SkillRunner = ReturnType<typeof useSkillRun>

/** Running one guided skill: the steps, what each produced, and the file at the end. */
export function useSkillRun(host: NgomateHost, reader: Reader, locale: string) {
	/** The person's words for what the cards say; a sentence without them shows in English. */
	const t = wordsFor(locale)
	const [skill, setSkill] = useState<SkillFile | null>(null)
	const [run, setRun] = useState<Run | null>(null)
	const [problem, setProblem] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	const [proposal, setProposal] = useState<Proposal | null>(null)
	const [saved, setSaved] = useState(false)
	// What earlier work left that this skill reads, and whether this one's result was kept for later.
	const [notes, setNotes] = useState<SkillNote[]>([])
	const [kept, setKept] = useState(false)
	// A skill the person had made and has not added or let go: it stays while they try it.
	const [drafted, setDrafted] = useState<{ skill: SkillFile; text: string } | null>(null)
	// What the person has typed or said for the step in front of them, to read before it is kept.
	const [draft, setDraft] = useState('')
	const asked = useRef<string | null>(null)
	// Saves of the run go one after another, so a slow earlier one cannot land after the delete at the end.
	const saving = useRef<Promise<unknown>>(Promise.resolve())
	// What a step held when the person came back to it, so going back shows their answer, not an empty box.
	const [restored, setRestored] = useState<{ skill: string; at: number; value: unknown } | null>(
		null,
	)
	const starting = useRef<string | null>(null)
	// Which saved run this is, and when it began; and the unfinished ones waiting to be picked up.
	const identity = useRef<{ id: string; startedAt: string } | null>(null)
	const latest = useRef({ reader, run, skill, skills: [] as SkillFile[], t, restored })
	const [waiting, setWaiting] = useState<SavedRun[]>([])
	// Skills the person took in or made, read from their folder: id to the file as it was written.
	const [own, setOwn] = useState<Record<string, string>>({})
	useEffect(() => {
		let current = true
		host.ownSkills
			?.list()
			.then(
				(files) => current && setOwn(Object.fromEntries(files.map((file) => [file.id, file.text]))),
			)
			.catch(() => {})
		return () => {
			current = false
		}
	}, [host])
	const shipped = useMemo(() => host.skills ?? [], [host.skills])
	const skills = useMemo(() => {
		const ownParsed = Object.values(own).flatMap((text) => {
			try {
				const skill = parseSkillFile(text)
				return shipped.some((each) => each.id === skill.id) ? [] : [skill]
			} catch {
				return []
			}
		})
		return [...shipped, ...ownParsed]
	}, [own, shipped])
	latest.current = { reader, run, skill, skills, t, restored }
	/** The file a skill is, as it would be written to give away: what the person sees is what is saved. */
	const sourceOf = (skill: SkillFile) => own[skill.id] ?? serializeSkillFile(skill)
	const addOwn = async (skill: SkillFile, text: string) => {
		await host.ownSkills?.write(skill.id, text)
		setOwn((now) => ({ ...now, [skill.id]: text }))
		skillsChanged()
		setDrafted(null)
	}
	const removeOwn = async (id: string) => {
		await host.ownSkills?.remove(id)
		setOwn(({ [id]: _gone, ...rest }) => rest)
		skillsChanged()
	}

	const start = useCallback(
		(next: SkillFile) => {
			const now = new Date()
			identity.current = { id: runIdOf(next, now), startedAt: now.toISOString() }
			setSkill(localizeSkill(next, t))
			setRun(startRun(next))
			setProblem(null)
			setProposal(null)
			setSaved(false)
			setKept(false)
			setNotes([])
			asked.current = null
			starting.current = next.id
			void readSkillNotes(host.memory, next)
				.then((found) => {
					if (starting.current === next.id) setNotes(found)
				})
				.catch(() => {})
		},
		[host, t],
	)
	/** Picks up a run left unfinished, where it stopped. */
	const resume = useCallback(
		(saved: SavedRun) => {
			const next = latest.current.skills.find((each) => each.id === saved.skill)
			if (!next) return
			identity.current = { id: saved.id, startedAt: saved.startedAt }
			setSkill(localizeSkill(next, t))
			setRun(saved.run)
			setProblem(null)
			setProposal(null)
			setSaved(false)
			setKept(false)
			setNotes([])
			asked.current = null
			starting.current = next.id
			void readSkillNotes(host.memory, next)
				.then((found) => {
					if (starting.current === next.id) setNotes(found)
				})
				.catch(() => {})
		},
		[host, t],
	)
	/** A skill drafted from the person's own words, read back and ready to be shown. Throws with a reason. */
	const make = useCallback(async (wish: string) => {
		const { reader: read, skills: known } = latest.current
		const model = await read([{ text: wish }])
		if ('why' in model) throw new Error(model.why)
		const made = await draftSkill(
			model.client,
			wish,
			known.map((each) => each.id),
		)
		setDrafted(made)
	}, [])
	/** Lets an unfinished run go. */
	const discard = useCallback(
		(saved: SavedRun) => {
			setWaiting((now) => now.filter((each) => each.id !== saved.id))
			void host.skillRuns?.remove(saved.id).catch(() => {})
		},
		[host],
	)
	const close = useCallback(() => {
		setDraft('')
		setSkill(null)
		setRun(null)
		setProposal(null)
		setProblem(null)
		setRestored(null)
	}, [])
	const answer = useCallback(
		(value: unknown) => {
			if (!skill || !run) return
			setDraft('')
			setProblem(null)
			setProposal(null)
			setRestored(null)
			setRun(submit(skill, run, value))
		},
		[skill, run],
	)
	const goBack = useCallback(() => {
		if (!skill || !run) return
		setProblem(null)
		setProposal(null)
		asked.current = null
		setDraft('')
		const earlier = back(skill, run)
		const there = currentStep(skill, earlier)
		const kept = there && run.data[there.id]
		setRestored(
			there && earlier.at !== run.at && kept !== undefined
				? { skill: skill.id, at: earlier.at, value: kept }
				: null,
		)
		setRun(earlier)
	}, [skill, run])

	const step = skill && run ? currentStep(skill, run) : null
	const finished = Boolean(skill && run && (isDone(skill, run) || step?.kind === 'keep'))
	// What is answered so far is kept as it goes, so closing the app or the skill loses nothing. Once the
	// result is on the screen the run is over and its file is the person's to keep.
	useEffect(() => {
		const store = host.skillRuns
		const who = identity.current
		if (!store || !who || !skill || !run) return
		// Nothing answered yet is nothing to pick up.
		if (finished || (run.at === 0 && !Object.keys(run.data).length)) {
			saving.current = saving.current.then(() => store.remove(who.id)).catch(() => {})
			return
		}
		const saved: SavedRun = {
			id: who.id,
			skill: skill.id,
			title: skill.title,
			startedAt: who.startedAt,
			updatedAt: new Date().toISOString(),
			run,
		}
		saving.current = saving.current
			.then(() => store.write(who.id, serializeSavedRun(saved)))
			.catch(() => {})
	}, [host, skill, run, finished])
	// The unfinished ones, read again whenever no skill is open or the skills in hand change.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `own` decides which saved runs can be read
	useEffect(() => {
		if (skill || !host.skillRuns) return
		let current = true
		host.skillRuns
			.list()
			.then((files) => {
				const known = latest.current.skills
				const found = files.flatMap((file) => {
					const parsed = parseSavedRun(file.text, known)
					return parsed ? [parsed] : []
				})
				if (current) setWaiting(found.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
			})
			.catch(() => current && setWaiting([]))
		return () => {
			current = false
		}
	}, [host, skill, own])
	const findKey = skill && run && step?.kind === 'find' ? `${skill.id}:${run.at}` : null

	// A find step asks the model once for each time it is reached, never again while the person reviews.
	useEffect(() => {
		const { reader: read, run: now, skill: current } = latest.current
		const step = current && now ? currentStep(current, now) : null
		if (!findKey || !now || !step || asked.current === findKey) return
		asked.current = findKey
		const source = String(now.data[step.fields.from as string] ?? '')
		const controller = new AbortController()
		setBusy(true)
		setProblem(null)
		void (async () => {
			try {
				const model = await read([{ text: source }])
				if (controller.signal.aborted) return
				if ('why' in model) {
					setProblem(model.why)
					return
				}
				const { items, cutOff } = await findInText(model.client, step, source, controller.signal)
				if (controller.signal.aborted) return
				const checks = quoteChecks(items, source)
				setProposal({ items, checks, cutOff, kept: items.map(() => true) })
			} catch (error) {
				if (!controller.signal.aborted)
					setProblem(
						error instanceof Error ? error.message : latest.current.t('I could not read it.'),
					)
			} finally {
				if (!controller.signal.aborted) setBusy(false)
			}
		})()
		return () => {
			// Leaving the step (or React running the effect twice) must let the next run ask again.
			controller.abort()
			asked.current = null
		}
	}, [findKey])

	const [tries, setTries] = useState(0)
	const writeKey = skill && run && step?.kind === 'write' ? `${skill.id}:${run.at}:${tries}` : null

	// A write step asks the model once for each time it is reached. The text goes into the box to be changed.
	useEffect(() => {
		const { reader: read, run: now, skill: current } = latest.current
		const step = current && now ? currentStep(current, now) : null
		if (!writeKey || !current || !now || !step || asked.current === writeKey) return
		asked.current = writeKey
		// Coming back to a text the person already wrote shows that text; the model is not asked again.
		const back = latest.current.restored
		if (back && back.skill === current.id && back.at === now.at && typeof back.value === 'string')
			return
		const gathered = gatheredFor(current, now, step)
		const controller = new AbortController()
		setBusy(true)
		setProblem(null)
		void (async () => {
			try {
				const model = await read([{ text: gathered }])
				if (controller.signal.aborted) return
				if ('why' in model) {
					setProblem(model.why)
					return
				}
				const { text } = await writeText(model.client, step, gathered, controller.signal)
				if (controller.signal.aborted) return
				if (!text) throw new Error(latest.current.t('The model wrote nothing.'))
				setDraft(text)
			} catch (error) {
				if (!controller.signal.aborted)
					setProblem(
						error instanceof Error ? error.message : latest.current.t('I could not write it.'),
					)
			} finally {
				if (!controller.signal.aborted) setBusy(false)
			}
		})()
		return () => {
			controller.abort()
			asked.current = null
		}
	}, [writeKey])

	/** Writes the same step again, for a person who wants another try. */
	const rewrite = useCallback(() => {
		setDraft('')
		setProblem(null)
		setTries((now) => now + 1)
	}, [])

	/** Words the microphone heard: added to the box, for the person to read and change. */
	const hear = useCallback(
		(heard: string) => setDraft((typed) => (typed.trim() ? `${typed.trimEnd()} ${heard}` : heard)),
		[],
	)

	const save = useCallback(async () => {
		if (!skill || !run) return
		const today = new Date().toISOString().slice(0, 10)
		const text = resultText(skill, run, locale, today, t)
		const name = `${(skill.steps.find((each) => each.kind === 'keep')?.fields.file ?? skill.title).trim()}.md`
		setSaved(await host.saveDocument(name, text))
	}, [skill, run, host, locale, t])

	/** Keeps the result as a note: later skills read it, and so does the assistant. Only when asked. */
	const keep = useCallback(async () => {
		if (!skill || !run) return
		const today = new Date().toISOString().slice(0, 10)
		const name = await keepSkillNote(host.memory, skill, resultText(skill, run, locale, today, t))
		setKept(name !== null)
		if (name === null && skill.leaves.trim() && skill.leaves.trim() !== 'team-profile')
			setProblem(
				t(
					'A note with that name is already there and this skill did not make it. It was not replaced.',
				),
			)
	}, [skill, run, host, locale, t])

	return {
		skill,
		run,
		step,
		problem,
		busy,
		draft,
		setDraft,
		hear,
		proposal,
		setProposal,
		saved,
		done: skill && run ? isDone(skill, run) : false,
		start,
		close,
		answer,
		back: goBack,
		skills,
		sourceOf,
		isOwn: (id: string) => id in own,
		canTakeIn: Boolean(host.ownSkills),
		addOwn,
		removeOwn,
		waiting,
		resume,
		discard,
		notes,
		kept,
		save,
		keep,
		t,
		restored,
		/** Whether the run is still the one the person was on, for work that finishes later. */
		isCurrent: (was: Run | null) => latest.current.run === was,
		language: locale,
		rewrite,
		make,
		drafted,
		letGo: () => setDrafted(null),
	}
}

/** What the person says for an option: the word the checks use. */
const answerOf = (option: string) => {
	const lower = option.trim().toLowerCase()
	return lower === 'not known' ? 'unknown' : lower === 'yes' || lower === 'no' ? lower : option
}

/**
 * The guided skills, as plain buttons by what the person wants to do: the ones their own answers point to
 * first, and the rest under "More".
 */
export function SkillHome({
	host,
	onStart,
	runner,
}: {
	host: NgomateHost
	onStart: (skill: SkillFile) => void
	runner: SkillRunner
}) {
	const { Button } = usePrimitives()
	const { t } = runner
	const [about, setAbout] = useState<About | null>(null)
	const [more, setMore] = useState(false)
	const [viewing, setViewing] = useState<{
		skill: SkillFile
		text: string
		isNew: boolean
	} | null>(null)
	const [problem, setProblem] = useState<string | null>(null)
	// A pack taken in from a folder: read in full, shown, and added only on the person's click.
	const [pack, setPack] = useState<Pack | null>(null)
	const folder = useRef<HTMLInputElement | null>(null)
	const [exporting, setExporting] = useState(false)
	// The person's own words for a skill they want made, and whether it is being made.
	const [wish, setWish] = useState<string | null>(null)
	const [making, setMaking] = useState(false)
	useEffect(() => {
		let current = true
		host.memory
			.read(PROFILE_NOTE)
			.then((text) => current && setAbout(text ? readAbout(text) : null))
			.catch(() => current && setAbout(null))
		return () => {
			current = false
		}
	}, [host])
	const skills = runner.skills
	if (!skills.length) return null

	/** A skill someone gave them: read as a file, and shown in full before it is theirs. */
	const takeIn = async () => {
		setProblem(null)
		try {
			const file = await host.pickDocument()
			if (!file) return
			if (file.truncated) throw new Error(t('That file is too long to be a skill.'))
			setViewing({ skill: parseSkillFile(file.text), text: file.text, isNew: true })
		} catch (error) {
			setProblem(
				`${t('That file is not a skill I can read.')} ${error instanceof Error ? error.message : ''}`.trim(),
			)
		}
	}

	/** A pack someone gave them: a folder, read as text, and shown in full before any of it is theirs. */
	const takeInPack = async (chosen: FileList | null) => {
		setProblem(null)
		try {
			const files = [...(chosen ?? [])]
			if (!files.length) return
			if (files.length > PACK_LIMITS.files) throw new Error(t('That folder holds too many files.'))
			// Only the manifest and the skills are read; anything else in the folder is left alone.
			const read = await Promise.all(
				files.map(async (file) => {
					const wanted = file.name === 'PACK.md' || file.name === 'SKILL.md'
					if (wanted && file.size > PACK_LIMITS.fileBytes)
						throw new Error(`${file.name} is too long.`)
					return {
						path: file.webkitRelativePath || file.name,
						text: wanted ? await file.text() : '',
					}
				}),
			)
			setPack(readPack(read))
		} catch (error) {
			setProblem(
				`${t('That folder is not a pack I can read.')} ${error instanceof Error ? error.message : ''}`.trim(),
			)
		}
	}

	/** The skill the person described, drafted and read back, then shown in full like any other. */
	const makeIt = async () => {
		if (!wish?.trim()) return
		setProblem(null)
		setMaking(true)
		try {
			await runner.make(wish.trim())
			setWish(null)
		} catch (error) {
			setProblem(error instanceof Error ? error.message : t('I could not make it.'))
		} finally {
			setMaking(false)
		}
	}

	const made = runner.drafted
	if (made && !viewing) {
		return (
			<SkillDetails
				skill={made.skill}
				text={made.text}
				isNew
				shipped={false}
				runner={runner}
				host={host}
				onTry={() => onStart(made.skill)}
				onClose={runner.letGo}
			/>
		)
	}

	if (exporting) {
		return <ExportPack runner={runner} host={host} onClose={() => setExporting(false)} />
	}

	if (pack) {
		return <PackDetails pack={pack} runner={runner} host={host} onClose={() => setPack(null)} />
	}

	if (viewing) {
		return (
			<SkillDetails
				{...viewing}
				runner={runner}
				host={host}
				shipped={!viewing.isNew && !runner.isOwn(viewing.skill.id)}
				onClose={() => setViewing(null)}
			/>
		)
	}

	if (wish !== null) {
		return (
			<section className="ngm-about" aria-label={t('Make a skill of your own')}>
				<h3>{t('Make a skill of your own')}</h3>
				<p className="ngm-muted">
					{t(
						'Say what you want help with, in your own words. I will write the steps, and you read them and try them before they are yours.',
					)}
				</p>
				<textarea
					className="ngm-input"
					aria-label={t('What should it help you do?')}
					value={wish}
					disabled={making}
					onChange={(event) => setWish(event.target.value)}
				/>
				{problem && <p role="alert">{problem}</p>}
				<div className="ngm-about-actions">
					<Button variant="primary" disabled={!wish.trim() || making} onClick={() => void makeIt()}>
						{making ? t('Writing it…') : t('Make it')}
					</Button>
					<Button variant="quiet" disabled={making} onClick={() => setWish(null)}>
						{t('Cancel')}
					</Button>
				</div>
			</section>
		)
	}

	const waiting = runner.waiting
	const picked = chooseSkills(skills, about)
	const shown = picked.slice(0, HOME_SKILLS)
	const rest = picked.slice(HOME_SKILLS)
	return (
		<section className="ngm-about" aria-label={t('Guided skills')}>
			{waiting.length > 0 && (
				<>
					<h3>{t('Pick up where you left off')}</h3>
					<ul className="ngm-about-shown">
						{waiting.map((saved) => (
							<li key={saved.id}>
								<span>
									{saved.title}
									<span className="ngm-muted"> · {saved.updatedAt.slice(0, 10)}</span>
								</span>
								<span className="ngm-about-actions">
									<Button variant="primary" onClick={() => runner.resume(saved)}>
										{t('Continue')}
									</Button>
									<Button variant="quiet" onClick={() => runner.discard(saved)}>
										{t('Discard')}
									</Button>
								</span>
							</li>
						))}
					</ul>
				</>
			)}
			<h3>{about ? t('Where I can help first') : t('Work through it with me')}</h3>
			<ul className="ngm-about-shown">
				{(more ? picked : shown).map(({ skill, because }) => (
					<li key={skill.id}>
						<Button onClick={() => onStart(skill)}>
							{t(skill.title)}
							<span className="ngm-muted">
								{' '}
								· {t(skill.description)}
								{because &&
									` ${t('You told me about: {topic}.', { topic: because.toLowerCase() })}`}
							</span>
						</Button>
						<Button
							variant="quiet"
							aria-label={t('What {skill} does', { skill: t(skill.title) })}
							title={t('What it does, and its file')}
							onClick={() => setViewing({ skill, text: runner.sourceOf(skill), isNew: false })}
						>
							<Icon path={ICONS.info} size={20} />
						</Button>
					</li>
				))}
			</ul>
			<div className="ngm-about-actions">
				{!more && rest.length > 0 && (
					<Button variant="quiet" onClick={() => setMore(true)}>
						{t('More ({count})', { count: rest.length })}
					</Button>
				)}
				{runner.canTakeIn && (
					<Button variant="quiet" onClick={() => setWish('')}>
						{t('Make a skill of your own')}
					</Button>
				)}
				{runner.canTakeIn && (
					<Button variant="quiet" onClick={() => void takeIn()}>
						{t('Add a skill from a file')}
					</Button>
				)}
				{runner.canTakeIn && (
					<>
						<Button
							variant="quiet"
							title={t('Choose the folder of a pack of skills')}
							onClick={() => folder.current?.click()}
						>
							{t('Add a pack')}
						</Button>
						{host.files?.writeFolder && runner.skills.some((each) => runner.isOwn(each.id)) && (
							<Button
								variant="quiet"
								title={t('Write some of your skills as a folder to give to someone')}
								onClick={() => setExporting(true)}
							>
								{t('Export a pack')}
							</Button>
						)}
						<input
							ref={(element) => {
								folder.current = element
								element?.setAttribute('webkitdirectory', '')
							}}
							type="file"
							multiple
							hidden
							data-add-pack
							onChange={(event) => {
								const chosen = event.target.files
								void takeInPack(chosen).finally(() => {
									event.target.value = ''
								})
							}}
						/>
					</>
				)}
			</div>
			{problem && <p role="alert">{problem}</p>}
		</section>
	)
}

/** Some of the person's own skills, written as a pack folder to give away: by mail, on a USB stick, in a team folder. */
function ExportPack({
	runner,
	host,
	onClose,
}: {
	runner: SkillRunner
	host: NgomateHost
	onClose: () => void
}) {
	const { Button } = usePrimitives()
	const { t } = runner
	const own = runner.skills.filter((each) => runner.isOwn(each.id))
	const [chosen, setChosen] = useState(() => new Set(own.map((each) => each.id)))
	const [id, setId] = useState('my-pack')
	const [description, setDescription] = useState('')
	const [author, setAuthor] = useState('')
	const [license, setLicense] = useState('')
	const [problem, setProblem] = useState<string | null>(null)
	const [done, setDone] = useState<string | null>(null)
	const [saving, setSaving] = useState(false)
	const save = async () => {
		setProblem(null)
		setDone(null)
		setSaving(true)
		try {
			const files = packFiles(
				{
					id: id.trim(),
					title: id.trim(),
					description: description.trim() || id.trim(),
					...(author.trim() ? { author: author.trim() } : {}),
					...(license.trim() ? { license: license.trim() } : {}),
				},
				own
					.filter((each) => chosen.has(each.id))
					.map((skill) => ({ skill, text: runner.sourceOf(skill) })),
			)
			// The pack is checked before the person is asked where to put it.
			const folder = await host.files?.chooseFolder()
			if (!folder) {
				setProblem(t('No folder was chosen, so nothing was saved.'))
				return
			}
			const name = (await host.files?.writeFolder?.(folder, id.trim(), files)) ?? id.trim()
			setDone(t('Saved the folder {name}. Give it to someone, or put it on a USB stick.', { name }))
		} catch (error) {
			setProblem(
				`${t('That did not work. Try again.')} ${error instanceof Error ? error.message : ''}`.trim(),
			)
		} finally {
			setSaving(false)
		}
	}
	return (
		<section className="ngm-about" aria-label={t('Export a pack')}>
			<h3>{t('Export a pack')}</h3>
			<p className="ngm-muted">
				{t(
					'Choose the skills to put in it. They are saved exactly as they are, in a new folder inside the one you pick.',
				)}
			</p>
			<fieldset>
				<legend>{t('Skills to put in the pack')}</legend>
				<ul className="ngm-about-shown">
					{own.map((skill) => (
						<li key={skill.id}>
							<label>
								<input
									type="checkbox"
									checked={chosen.has(skill.id)}
									onChange={(event) =>
										setChosen((before) => {
											const next = new Set(before)
											if (event.target.checked) next.add(skill.id)
											else next.delete(skill.id)
											return next
										})
									}
								/>{' '}
								{skill.title}
							</label>
						</li>
					))}
				</ul>
			</fieldset>
			<label>
				{t('Name of the pack: lower case letters, digits and hyphens')}
				<input className="ngm-input" value={id} onChange={(event) => setId(event.target.value)} />
			</label>
			<label>
				{t('What it is for')}
				<input
					className="ngm-input"
					value={description}
					onChange={(event) => setDescription(event.target.value)}
				/>
			</label>
			<label>
				{t('Your name or your group (optional)')}
				<input
					className="ngm-input"
					value={author}
					onChange={(event) => setAuthor(event.target.value)}
				/>
			</label>
			<label>
				{t('The licence you give it (optional), such as CC0-1.0')}
				<input
					className="ngm-input"
					value={license}
					onChange={(event) => setLicense(event.target.value)}
				/>
			</label>
			<div className="ngm-about-actions">
				<Button
					variant="primary"
					disabled={chosen.size === 0 || saving}
					onClick={() => void save()}
				>
					{t('Choose where to save it')}
				</Button>
				<Button variant="quiet" onClick={onClose}>
					{t('Close')}
				</Button>
			</div>
			{chosen.size === 0 && (
				<p className="ngm-muted">{t('Tick at least one skill to put in the pack.')}</p>
			)}
			{done && <output>{done}</output>}
			{problem && <p role="alert">{problem}</p>}
		</section>
	)
}

/**
 * A pack in the open before any of it is added: who made it, what it says about itself, each skill with what
 * it does and its file word for word. Adding is one click, and adds only what is shown.
 */
function PackDetails({
	pack,
	runner,
	host,
	onClose,
}: {
	pack: Pack
	runner: SkillRunner
	host: NgomateHost
	onClose: () => void
}) {
	const { Button } = usePrimitives()
	const { t } = runner
	const [problem, setProblem] = useState<string | null>(null)
	const { manifest } = pack
	const meta = [
		manifest.author && t('by {name}', { name: manifest.author }),
		manifest.version && t('version {version}', { version: manifest.version }),
		manifest.license && t('licence {licence}', { licence: manifest.license }),
		manifest.lang && t('written in {lang}', { lang: manifest.lang }),
	].filter(Boolean)
	// A skill the app ships cannot be replaced by a pack: it is left out, and the person is told which.
	const shipped = new Set((host.skills ?? []).map((each) => each.id))
	const adding = pack.skills.filter((each) => !shipped.has(each.skill.id))
	const left = pack.skills.filter((each) => shipped.has(each.skill.id))
	const replaces = adding.filter((each) => runner.isOwn(each.skill.id))
	return (
		<section className="ngm-about" aria-label={manifest.title}>
			<h3>{manifest.title}</h3>
			<p>{manifest.description}</p>
			{meta.length > 0 && <p className="ngm-muted">{meta.join(' · ')}</p>}
			{manifest.notes && <p className="ngm-about-file">{manifest.notes}</p>}
			<p className="ngm-about-group">
				{t('Skills in this pack: {count}', { count: pack.skills.length })}
			</p>
			<ul className="ngm-about-shown">
				{pack.skills.map(({ skill, text }) => (
					<li key={skill.id}>
						<details>
							<summary>
								{skill.title} <span className="ngm-muted">· {skill.description}</span>
							</summary>
							<ol className="ngm-about-steps">
								{summarizeSkill(skill).steps.map((line) => (
									<li key={line}>{line}</li>
								))}
							</ol>
							<pre className="ngm-about-file">{text}</pre>
						</details>
					</li>
				))}
			</ul>
			{left.length > 0 && (
				<p role="alert">
					{t('These already come with the app and are left out: {ids}.', {
						ids: left.map((each) => each.skill.id).join(', '),
					})}
				</p>
			)}
			{replaces.length > 0 && (
				<p role="alert">
					{t('These replace your own copies: {ids}.', {
						ids: replaces.map((each) => each.skill.id).join(', '),
					})}
				</p>
			)}
			<div className="ngm-about-actions">
				<Button
					variant="primary"
					disabled={adding.length === 0}
					onClick={async () => {
						setProblem(null)
						let done = 0
						try {
							for (const { skill, text } of adding) {
								await runner.addOwn(skill, text)
								done += 1
							}
							onClose()
						} catch {
							setProblem(
								done === 0
									? t('That did not work. Try again.')
									: t(
											'Added {done} of {total} skills, then stopped at {id}. Try again to add the rest.',
											{
												done,
												total: adding.length,
												id: adding[done]?.skill.id ?? '',
											},
										),
							)
						}
					}}
				>
					{t('Add this pack')}
				</Button>
				<Button variant="quiet" onClick={onClose}>
					{t('Cancel')}
				</Button>
			</div>
			{problem && <p role="alert">{problem}</p>}
		</section>
	)
}

/**
 * A skill in the open, before it is added or while it is looked at: what it says it does, step by step,
 * what it can reach, and the file itself word for word. The file shown is the file that is saved or given.
 */
function SkillDetails({
	skill,
	text,
	isNew,
	shipped,
	runner,
	host,
	onClose,
	onTry,
}: {
	skill: SkillFile
	text: string
	isNew: boolean
	shipped: boolean
	runner: SkillRunner
	host: NgomateHost
	onClose: () => void
	/** For a skill just made: walk through it once before deciding to keep it. */
	onTry?: () => void
}) {
	const { Button } = usePrimitives()
	const { t } = runner
	const summary = summarizeSkill(skill)
	const [done, setDone] = useState<string | null>(null)
	const [problem, setProblem] = useState<string | null>(null)
	/** A write that fails (a full disk, no permission) is told to the person, never left unhandled. */
	const attempt = async (work: () => Promise<void>) => {
		setProblem(null)
		try {
			await work()
		} catch {
			setProblem(t('That did not work. Try again.'))
		}
	}
	const clash = isNew && (host.skills ?? []).some((each) => each.id === skill.id)
	const replaces = isNew && runner.isOwn(skill.id)
	const meta = [
		skill.author && t('by {name}', { name: skill.author }),
		skill.version && t('version {version}', { version: skill.version }),
		skill.license && t('licence {licence}', { licence: skill.license }),
		skill.lang && t('written in {lang}', { lang: skill.lang }),
	].filter(Boolean)
	return (
		<section className="ngm-about" aria-label={skill.title}>
			<h3>{skill.title}</h3>
			<p>{skill.description}</p>
			{meta.length > 0 && <p className="ngm-muted">{meta.join(' · ')}</p>}
			{summary.cautions.length > 0 && (
				<>
					<p className="ngm-about-group">{t('What to know before you use it')}</p>
					<ul className="ngm-about-shown">
						{summary.cautions.map((line) => (
							<li key={line}>{line}</li>
						))}
					</ul>
				</>
			)}
			{summary.steps.length > 0 && (
				<>
					<p className="ngm-about-group">{t('What it does, step by step')}</p>
					<ol className="ngm-about-steps">
						{summary.steps.map((line) => (
							<li key={line}>{line}</li>
						))}
					</ol>
				</>
			)}
			<details>
				<summary>{t('The file, word for word')}</summary>
				<pre className="ngm-about-file">{text}</pre>
			</details>
			{clash && (
				<p role="alert">
					{t(
						'A skill called {id} already comes with the app. Change its name in the file to add it.',
						{ id: skill.id },
					)}
				</p>
			)}
			<div className="ngm-about-actions">
				{onTry && (
					<Button variant="primary" onClick={onTry}>
						{t('Try it first')}
					</Button>
				)}
				{isNew ? (
					<Button
						variant={onTry ? undefined : 'primary'}
						disabled={clash}
						onClick={() =>
							attempt(async () => {
								await runner.addOwn(skill, text)
								onClose()
							})
						}
					>
						{replaces ? t('Replace my copy') : t('Add this skill')}
					</Button>
				) : (
					<>
						<Button
							onClick={() =>
								attempt(async () => {
									const saved = await host.saveDocument(`${skill.id}-SKILL.md`, text)
									setDone(
										saved
											? t(
													'Saved. To use it in another app, put it in a folder called {id}, named SKILL.md.',
													{ id: skill.id },
												)
											: null,
									)
								})
							}
						>
							{t('Export')}
						</Button>
						{!shipped && (
							<Button
								variant="quiet"
								onClick={() =>
									attempt(async () => {
										await runner.removeOwn(skill.id)
										onClose()
									})
								}
							>
								{t('Remove')}
							</Button>
						)}
					</>
				)}
				<Button variant="quiet" onClick={onClose}>
					{isNew ? t('Cancel') : t('Close')}
				</Button>
			</div>
			{done && <output>{done}</output>}
			{problem && <p role="alert">{problem}</p>}
		</section>
	)
}

/** Speaking an answer: the words go into the box above, for the person to read and change. */
function Microphone({ voiceInput, t }: { voiceInput: ReturnType<typeof useVoice>; t: Translate }) {
	const { Button } = usePrimitives()
	if (!voiceInput.available) return null
	const { status } = voiceInput
	const wanted = voiceInput.needsSetup
	const listening = status.kind === 'listening'
	return (
		<div className="ngm-about-talk">
			{wanted ? (
				<>
					<Button
						variant="primary"
						className="ngm-about-mic"
						data-listen
						aria-label={t('Download {size}', { size: formatBytes(wanted.sizeBytes) })}
						onClick={() => void voiceInput.setUp(wanted)}
					>
						<Icon path={ICONS.down} size={40} />
					</Button>
					<p>
						{t(
							'Press the arrow to get what I need to hear you: {size}, once. Then it works without the internet.',
							{ size: formatBytes(wanted.sizeBytes) },
						)}
					</p>
					<Button variant="quiet" onClick={voiceInput.dismissSetup}>
						{t('Not now')}
					</Button>
				</>
			) : status.kind === 'getting-ready' ? (
				<>
					<Icon path={ICONS.down} size={40} />
					<progress
						aria-label={t('Getting voice ready…')}
						max={status.progress?.totalBytes}
						value={status.progress?.receivedBytes}
					/>
					<output>{t('Getting voice ready…')}</output>
				</>
			) : (
				<>
					<Button
						variant={listening ? 'danger' : 'primary'}
						className="ngm-about-mic"
						data-listen
						aria-label={listening ? t('I am done speaking') : t('Speak your answer')}
						disabled={status.kind === 'writing'}
						onClick={() => void voiceInput.press()}
					>
						<Icon path={listening ? ICONS.stop : ICONS.mic} size={40} />
					</Button>
					<output>
						{listening
							? t('Listening. Press again when you are done.')
							: status.kind === 'writing'
								? t('Writing it down…')
								: ''}
					</output>
				</>
			)}
		</div>
	)
}

/** What the skill reads from earlier work, shown so nobody answers without knowing what it started from. */
function KnownNotes({ notes, t }: { notes: SkillNote[]; t: Translate }) {
	if (!notes.length) return null
	return (
		<details className="ngm-about-known">
			<summary>{t('What I already know ({count})', { count: notes.length })}</summary>
			{notes.map((note) => (
				<div key={note.name}>
					<p className="ngm-muted">
						{note.ref === 'team-profile' ? t('What you told me about your work') : note.ref}
					</p>
					<p className="ngm-about-heard">{note.text.replace(/^#.*\n|^_.*_\n/gm, '').trim()}</p>
				</div>
			))}
		</details>
	)
}

function Words({ children }: { children: string }) {
	return <p className="ngm-about-heard">{children}</p>
}

/** One step as a card: the question, why it is asked, and the one way to answer it. */
export function SkillCard({
	runner,
	host,
	onNext,
	voiceInput,
	aloud,
	onAloud,
}: {
	runner: SkillRunner
	host: NgomateHost
	onNext: (text: string) => void
	voiceInput: ReturnType<typeof useVoice>
	aloud: boolean
	onAloud: (on: boolean) => void
}) {
	const { Button } = usePrimitives()
	const { skill, run, step, t } = runner
	const { draft: text, setDraft: setText } = runner
	const column = useRef<HTMLElement>(null)
	const reader = useReadAloud(runner.language, t)
	const [row, setRow] = useState<Record<string, string>>({})
	const [rows, setRows] = useState<Record<string, string>[]>([])
	const itemBox = useRef<HTMLInputElement>(null)
	const [reading, setReading] = useState(false)
	const [note, setNote] = useState<string | null>(null)
	const at = run?.at
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new step starts with empty boxes
	useEffect(() => {
		const back = runner.restored
		const mine = back && back.skill === skill?.id && back.at === at ? back.value : undefined
		setText(typeof mine === 'string' ? mine : '')
		setRows(Array.isArray(mine) ? (mine as Record<string, string>[]) : [])
		setRow({})
		setNote(null)
	}, [at])
	// A new step replaces the card, so the focus goes to its question instead of falling to the page.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only a change of step moves the focus
	useEffect(() => {
		column.current?.querySelector('h3')?.focus({ preventScroll: true })
	}, [at])
	const { speak, stop: hush } = reader
	const listening = voiceInput.status.kind === 'listening'
	const fetching = voiceInput.status.kind === 'getting-ready'
	const wanted = voiceInput.needsSetup
	const showing = `${at}:${runner.busy}:${Boolean(runner.proposal)}`
	// biome-ignore lint/correctness/useExhaustiveDependencies: read again when another card is shown
	useEffect(() => {
		if (aloud && !listening && column.current) speak(spokenCard(column.current))
		else hush()
	}, [aloud, showing, listening, fetching, Boolean(wanted), speak, hush])
	if (!skill || !run) return null

	const total = skill.steps.filter(
		(each) => each.kind !== 'compute' && each.kind !== 'check',
	).length
	const position = skill.steps
		.slice(0, run.at)
		.filter((each) => each.kind !== 'compute' && each.kind !== 'check').length

	const stop = (
		<div className="ngm-about-actions">
			{position > 0 && <Button onClick={runner.back}>{t('Back')}</Button>}
			<Button variant="quiet" onClick={runner.close}>
				{t('Stop for now')}
			</Button>
		</div>
	)
	const frame = (children: React.ReactNode, title?: string) => (
		<section ref={column} className="ngm-about" aria-label={skill.title}>
			{reader.available && (
				<Button
					variant="quiet"
					className="ngm-about-listen"
					data-listen
					aria-pressed={aloud}
					aria-label={aloud ? t('Stop reading aloud') : t('Read this aloud')}
					title={aloud ? t('Stop reading aloud') : t('Read this aloud')}
					onClick={() => {
						if (aloud) hush()
						onAloud(!aloud)
					}}
				>
					<Icon path={ICONS.speaker} size={24} />
				</Button>
			)}
			<p className="ngm-muted">
				{t('{title} · step {at} of {total}', {
					title: skill.title,
					at: Math.min(position + 1, total),
					total,
				})}
			</p>
			{title && <h3 tabIndex={-1}>{title}</h3>}
			{children}
			<KnownNotes notes={runner.notes} t={t} />
			{stop}
		</section>
	)

	if (runner.done || step?.kind === 'keep')
		return <Finished runner={runner} host={host} onNext={onNext} />
	if (!step) return null

	if (step.kind === 'say') {
		return frame(
			<>
				<p>{step.fields.say}</p>
				<div className="ngm-about-actions">
					<Button variant="primary" onClick={() => runner.answer(true)}>
						{t('Continue')}
					</Button>
				</div>
			</>,
		)
	}

	if (step.kind === 'ask') {
		return frame(
			<>
				<p className="ngm-muted">{step.fields.why}</p>
				<textarea
					className="ngm-input"
					aria-label={step.fields.ask}
					value={text}
					onChange={(event) => setText(event.target.value)}
				/>
				<Microphone voiceInput={voiceInput} t={t} />
				<div className="ngm-about-actions">
					<Button
						variant="primary"
						disabled={!text.trim()}
						onClick={() => runner.answer(text.trim())}
					>
						<Icon path={ICONS.check} size={20} /> {t('Next')}
					</Button>
				</div>
			</>,
			step.fields.ask,
		)
	}

	if (step.kind === 'pick') {
		const items = itemsOf(step, run)
		const item = items ? (items[itemAt(step, run)] as { text?: string; quote?: string }) : null
		return frame(
			<>
				{item?.text && <Words>{item.text}</Words>}
				{item?.quote && (
					<p className="ngm-muted">{t('The call says: “{quote}”', { quote: item.quote })}</p>
				)}
				{items && (
					<p className="ngm-muted">
						{t('{at} of {total}', { at: itemAt(step, run) + 1, total: items.length })}
					</p>
				)}
				<p className="ngm-muted">{step.fields.why}</p>
				<div className="ngm-about-actions">
					{optionsOf(step).map((option) => (
						<Button key={option} onClick={() => runner.answer(answerOf(option))}>
							{t(option)}
						</Button>
					))}
				</div>
			</>,
			step.fields.ask,
		)
	}

	if (step.kind === 'read') {
		const take = async () => {
			const entry = text.trim()
			const link = linksIn(entry)[0]
			if (!link || link !== entry) {
				runner.answer(entry.slice(0, MAX_SOURCE_CHARS))
				return
			}
			if (!host.fetchText) {
				setNote(t('This app cannot open a web address. Paste the words of the call here instead.'))
				return
			}
			setReading(true)
			setNote(null)
			const unread = () =>
				setNote(t('I could not read that address. Paste the words of the call here instead.'))
			try {
				const { text: page } = pageText(await host.fetchText(link))
				// The person may have gone back, stopped or started another skill while the page loaded.
				if (!runner.isCurrent(run)) return
				if (page.trim()) runner.answer(page.slice(0, MAX_SOURCE_CHARS))
				else unread()
			} catch {
				if (runner.isCurrent(run)) unread()
			} finally {
				setReading(false)
			}
		}
		return frame(
			<>
				<p className="ngm-muted">{step.fields.why}</p>
				<textarea
					className="ngm-input"
					aria-label={step.fields.ask}
					value={text}
					onChange={(event) => setText(event.target.value)}
				/>
				<Microphone voiceInput={voiceInput} t={t} />
				{note && <p role="alert">{note}</p>}
				<div className="ngm-about-actions">
					<Button variant="primary" disabled={!text.trim() || reading} onClick={() => void take()}>
						{reading ? t('Reading…') : t('Read it')}
					</Button>
				</div>
			</>,
			step.fields.ask,
		)
	}

	if (step.kind === 'find') {
		const { proposal } = runner
		if (runner.busy || (!proposal && !runner.problem)) {
			return frame(
				<p>{t('Reading it carefully. This can take a minute.')}</p>,
				t('Looking for what decides it'),
			)
		}
		if (runner.problem || !proposal) {
			return frame(<p role="alert">{runner.problem}</p>, t('I could not do that'))
		}
		if (!proposal.items.length) {
			return frame(
				<p>{t('I found nothing that matches. Go back and check the text you gave me.')}</p>,
				t('Nothing found'),
			)
		}
		return frame(
			<>
				<p className="ngm-muted">{t('Untick anything that is not right.')}</p>
				{proposal.cutOff && (
					<p role="note">{t('The text is very long, so I read only the first part of it.')}</p>
				)}
				<ul className="ngm-about-shown">
					{proposal.items.map((item, index) => (
						<li key={`${item.text}-${index}`}>
							<label>
								<input
									type="checkbox"
									checked={proposal.kept[index]}
									onChange={(event) =>
										runner.setProposal({
											...proposal,
											kept: proposal.kept.map((on, each) =>
												each === index ? event.target.checked : on,
											),
										})
									}
								/>{' '}
								{item.text}
								{proposal.checks[index] && proposal.checks[index] !== 'found' && (
									<span className="ngm-muted">
										{' '}
										({t('I could not find these words in the text')})
									</span>
								)}
							</label>
						</li>
					))}
				</ul>
				<div className="ngm-about-actions">
					<Button
						variant="primary"
						disabled={!proposal.kept.some(Boolean)}
						onClick={() => runner.answer(proposal.items.filter((_, index) => proposal.kept[index]))}
					>
						<Icon path={ICONS.check} size={20} /> {t('These are right')}
					</Button>
				</div>
			</>,
			step.fields.what ? t('What I found') : undefined,
		)
	}

	if (step.kind === 'rows') {
		const columns = columnsOf(step) as string[]
		const keys = columns.map(columnKey)
		const first = keys[0] as string
		const name = (each: Record<string, string>) => each[first] ?? ''
		const add = () => {
			if (!name(row).trim()) return
			setRows([...rows, row])
			setRow({})
			itemBox.current?.focus()
		}
		return frame(
			<>
				<p className="ngm-muted">{step.fields.why}</p>
				{rows.length > 0 && (
					<ul className="ngm-about-shown" aria-label={t('Rows so far')}>
						{rows.map((each, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: rows only grow at the end
							<li key={index}>
								{rowLines(step, [each])[0]}
								<Button
									variant="quiet"
									aria-label={t('Remove {item}', { item: name(each) })}
									onClick={() => setRows(rows.filter((_, i) => i !== index))}
								>
									<Icon path={ICONS.close} size={16} />
								</Button>
							</li>
						))}
					</ul>
				)}
				<div className="ngm-about-fields">
					{columns.map((column, index) => (
						<label key={column}>
							{t(column.replace(/^./, (letter) => letter.toUpperCase()))}
							<input
								ref={index === 0 ? itemBox : undefined}
								className="ngm-input"
								inputMode={NUMBER_COLUMN.test(column) ? 'decimal' : 'text'}
								value={row[keys[index] as string] ?? ''}
								onChange={(event) =>
									setRow({ ...row, [keys[index] as string]: event.target.value })
								}
								onKeyDown={(event) => event.key === 'Enter' && add()}
							/>
						</label>
					))}
				</div>
				<div className="ngm-about-actions">
					<Button onClick={add} disabled={!name(row).trim()}>
						{t('Add')}
					</Button>
					<Button
						variant="primary"
						disabled={!rows.length && !name(row).trim()}
						onClick={() => runner.answer(name(row).trim() ? [...rows, row] : rows)}
					>
						{t('That is everything')}
					</Button>
				</div>
			</>,
			step.fields.ask,
		)
	}

	if (step.kind === 'write') {
		const count = limitOf(step, text)
		if (runner.busy) {
			return frame(
				<p>{t('Writing it from what you told me. This can take a minute.')}</p>,
				step.fields.ask,
			)
		}
		if (runner.problem) {
			return frame(
				<>
					<p role="alert">{runner.problem}</p>
					<div className="ngm-about-actions">
						<Button onClick={runner.rewrite}>{t('Try again')}</Button>
					</div>
				</>,
				t('I could not write it'),
			)
		}
		return frame(
			<>
				<p className="ngm-muted">
					{t('Read it, and change anything that is not right. It is yours.')}
				</p>
				<textarea
					className="ngm-input ngm-about-draft"
					aria-label={step.fields.ask ?? t('The text')}
					value={text}
					onChange={(event) => setText(event.target.value)}
				/>
				<Microphone voiceInput={voiceInput} t={t} />
				{count && (
					<p
						role={count.over ? 'alert' : undefined}
						className={count.over ? undefined : 'ngm-muted'}
					>
						{t('{count} of {limit} {unit}', {
							count: count.count,
							limit: count.limit,
							unit: t(count.unit),
						})}
						{count.over ? `: ${t('a little too long')}` : ''}
					</p>
				)}
				<div className="ngm-about-actions">
					<Button
						variant="primary"
						disabled={!text.trim()}
						onClick={() => runner.answer(text.trim())}
					>
						<Icon path={ICONS.check} size={20} /> {t('This is right')}
					</Button>
					<Button onClick={runner.rewrite}>{t('Write it again')}</Button>
				</div>
			</>,
			step.fields.ask,
		)
	}

	// Anything else the engine runs by itself, or this screen cannot yet show.
	return frame(<p>{t('This step is not available in this app yet.')}</p>)
}

function Finished({
	runner,
	host,
	onNext,
}: { runner: SkillRunner; host: NgomateHost; onNext: (text: string) => void }) {
	const { Button } = usePrimitives()
	const { skill, run, t } = runner
	if (!skill || !run) return null
	const keep = skill.steps.find((each) => each.kind === 'keep')
	const budget = skill.steps.find((each) => each.fields.use === 'budget_totals')
	const verdict = skill.steps.find((each) => each.fields.use === 'qualify_summary')
	const currency = String(run.data.currency ?? '').trim()
	const locale = runner.language
	return (
		<section className="ngm-about" aria-label={skill.title} aria-live="polite">
			<h3>{skill.title}</h3>
			{budget && <Table source={budgetTable(run.data[budget.id] as Budget, currency, locale, t)} />}
			{verdict && (
				<>
					<p>{outcomeWords((run.data[verdict.id] as Verdicts).summary.outcome, t)}</p>
					<Table source={verdictList(run.data[verdict.id] as Verdicts, false, t)} />
				</>
			)}
			<div className="ngm-about-actions">
				<Button variant="primary" onClick={() => void runner.save()}>
					{t('Save {file}', { file: keep?.fields.file ?? t('my file') })}
				</Button>
				{runner.saved && <output>{t('Saved.')}</output>}
			</div>
			{skill.leaves && (
				<div className="ngm-about-actions">
					<Button onClick={() => void runner.keep()} disabled={runner.kept}>
						{t('Keep this for later')}
					</Button>
					{runner.kept && <output>{t('Kept. Later skills and the assistant can use it.')}</output>}
				</div>
			)}
			{keep?.fields.next && (
				<div className="ngm-about-next">
					<p className="ngm-muted">{t('One next step')}</p>
					<div className="ngm-about-try">
						<Button
							onClick={() => {
								onNext(keep.fields.next as string)
								runner.close()
							}}
						>
							{keep.fields.next}
						</Button>
					</div>
				</div>
			)}
			<div className="ngm-about-actions">
				<Button variant="quiet" onClick={runner.close}>
					{t('Close')}
				</Button>
			</div>
		</section>
	)
}

/** The result as plain lines. A table in Markdown reads as lines of text, which is all this card needs. */
function Table({ source }: { source: string }) {
	const lines = source.split('\n').filter((line) => line && !/^\|\s*-/.test(line))
	const plain = (line: string) =>
		line
			.replace(/\*\*/g, '')
			.replace(/^[-\s]+/, '')
			.split('|')
			.map((cell) => cell.trim())
			.filter(Boolean)
			.join(' · ')
	return (
		<ul className="ngm-about-shown">
			{lines.map((line, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: lines never change once shown
				<li key={index}>{plain(line)}</li>
			))}
		</ul>
	)
}

export type { SkillStep }
