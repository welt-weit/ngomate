import { useCallback, useEffect, useState } from 'react'
import { type Translate, english } from './words/index.js'

/** Only a voice installed on the computer: some browsers offer voices that send the words away. */
function localVoice(language: string): SpeechSynthesisVoice | undefined {
	const voices = window.speechSynthesis.getVoices().filter((voice) => voice.localService)
	const same = voices.filter((voice) => voice.lang.toLowerCase().startsWith(language.toLowerCase()))
	return same.find((voice) => voice.default) ?? same[0]
}

/** Reads text out with the computer's own voice, for people who do not read. */
export function useReadAloud(language = 'en', t: Translate = english) {
	const available = typeof window !== 'undefined' && 'speechSynthesis' in window
	const [problem, setProblem] = useState<string | null>(null)

	const stop = useCallback(() => {
		if (available) window.speechSynthesis.cancel()
	}, [available])

	const speak = useCallback(
		(text: string) => {
			if (!available) return
			window.speechSynthesis.cancel()
			const voice = localVoice(language)
			if (!voice) {
				setProblem(t('This computer has no voice installed that can read this aloud.'))
				return
			}
			setProblem(null)
			const words = new SpeechSynthesisUtterance(text)
			words.voice = voice
			words.lang = voice.lang
			words.rate = 0.9
			window.speechSynthesis.speak(words)
		},
		[available, language, t],
	)

	useEffect(() => stop, [stop])

	return { available, problem, speak, stop }
}

/** What a card says, as it would be read to someone: its words, then what can be pressed. */
export function spokenCard(card: HTMLElement, t: Translate = english): string {
	const words = [...card.querySelectorAll<HTMLElement>('h3, p, li, label > span')].map((each) => {
		const copy = each.cloneNode(true) as HTMLElement
		for (const button of copy.querySelectorAll('button')) button.remove()
		return copy.textContent ?? ''
	})
	const buttons = [...card.querySelectorAll('button:not(:disabled)')]
		.filter((button) => !button.closest('li') && !button.matches('[data-listen]'))
		.map((button) => button.textContent?.trim() ?? '')
		.filter(Boolean)
	const press = buttons.length
		? [t('You can press: {buttons}.', { buttons: buttons.join(t(', or ')) })]
		: []
	return [...words, ...press]
		.map((part) => part.trim())
		.filter(Boolean)
		.join('\n')
}
