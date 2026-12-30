import { useEffect, useRef, useState } from 'react'
import { usePrimitives } from './primitives.js'
import type { Translate } from './words/index.js'
import type { LanguageCredit, LanguageFileResult } from './words/pack.js'

/**
 * The "Add a language" button, and the message for a file that did not work. The two come apart because
 * the message sits below the row the button is in. Nothing is offered when the host cannot keep languages.
 */
export function useAddLanguage(
	ui: Translate,
	onAddLanguage: ((file: File) => Promise<LanguageFileResult>) | undefined,
) {
	const { Button } = usePrimitives()
	const [problem, setProblem] = useState<
		Extract<LanguageFileResult, { ok: false }>['problem'] | null
	>(null)
	const [added, setAdded] = useState<{ name: string; credit: LanguageCredit } | null>(null)
	const input = useRef<HTMLInputElement>(null)
	// Only the file chosen last may say how it went, and nothing is said once the screen is gone.
	const latest = useRef(0)
	const [busy, setBusy] = useState(false)
	useEffect(
		() => () => {
			latest.current = -1
		},
		[],
	)
	const button = onAddLanguage && (
		<>
			<Button variant="quiet" disabled={busy} onClick={() => input.current?.click()}>
				{ui('Add a language')}
			</Button>
			<input
				ref={input}
				type="file"
				// .pot too: the template a translator starts from, which a dialog would otherwise grey out.
				accept=".po,.pot"
				hidden
				data-add-language
				onChange={(event) => {
					const file = event.target.files?.[0]
					event.target.value = ''
					if (!file) return
					setProblem(null)
					setAdded(null)
					setBusy(true)
					const mine = ++latest.current
					const done = (say: () => void) => {
						if (latest.current !== mine) return
						setBusy(false)
						say()
					}
					void onAddLanguage(file).then(
						(result) =>
							done(() => {
								setProblem(result.ok ? null : result.problem)
								setAdded(result.ok ? { name: result.name, credit: result.credit } : null)
							}),
						() => done(() => setProblem('read')),
					)
				}}
			/>
		</>
	)
	const message = problem && (
		<p className="ngm-error" role="alert">
			{problem === 'big'
				? ui('This file is too big to be a language. A language file can be 1 MB at most.')
				: problem === 'code'
					? ui(
							'I could not tell which language this is. Save the file under the short code of its language, for example sw.po for Swahili.',
						)
					: problem === 'words'
						? ui(
								'This file has no translations I can use. Translate some lines first: lines left empty are skipped.',
							)
						: problem === 'save'
							? ui('This language could not be kept. Check that there is room on this computer.')
							: ui('This file could not be read. Check that it is a .po file saved as UTF-8 text.')}
		</p>
	)
	const notice = added && (
		<output className="ngm-muted">
			{ui('Added: {name}. Lines left empty show in English.', { name: added.name })}
			{added.credit.author && ` ${ui('Made by {author}.', { author: added.credit.author })}`}
			{added.credit.license && ` ${ui('Licence: {license}.', { license: added.credit.license })}`}
			{` ${
				added.credit.reviewedBy
					? ui('Read by {reviewer}.', { reviewer: added.credit.reviewedBy })
					: ui('Not read by a native speaker yet.')
			}`}
		</output>
	)
	// One place that is always there, so a screen reader hears each message as it arrives.
	const live = onAddLanguage && <div aria-live="polite">{message || notice}</div>
	return { button, message: live }
}
