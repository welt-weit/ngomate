import { TABLES, addLanguage } from './words/index.js'

/*
 * Made-up languages for the browser preview, to see the layout under what real ones bring: much
 * longer words, text from right to left, and a script with marks above and below the line.
 */
function filler(words: string[], english: string): string {
	const holes = english.match(/\{\w+\}/g) ?? []
	let text = ''
	for (let at = 0; text.length < english.length; at++) text += `${words[at % words.length]} `
	return [text.trim(), ...holes].join(' ')
}

export function addTestLanguages(): void {
	const sentences = Object.keys(TABLES.de ?? {})
	const make = (word: (english: string) => string) =>
		Object.fromEntries(sentences.map((english) => [english, word(english)]))
	addLanguage(
		{ code: 'qaa', label: 'Test: long words' },
		make((english) => `${english} Arbeitsgemeinschaftsvorhaben ${english.slice(0, 20)}`),
	)
	addLanguage(
		{ code: 'qab', label: 'Test: right to left', dir: 'rtl' },
		make((english) => filler(['هذا', 'نص', 'تجريبي', 'لفحص', 'التخطيط'], english)),
	)
	addLanguage(
		{ code: 'qac', label: 'Test: tall script' },
		make((english) => filler(['हमारे', 'समुदाय', 'की', 'ज़रूरतें', 'क्षेत्र'], english)),
	)
}
