import { type Translate, english } from './words/index.js'

/** What a person shows NGOmate about their work: text they paste, pages they link, files they add. */
export type Material = {
	name: string
	text: string
	/** Where it came from, written into the note. */
	from: string
	/** It had more than a note holds. */
	cut: boolean
}

/** A note is read whole or not at all, so a long one would never fit beside a small model's question. */
export const MAX_MATERIAL_CHARS = 8_000

export function material(name: string, text: string, from: string, cut = false): Material {
	const whole = text.trim()
	return {
		name: name.trim().slice(0, 60) || 'note',
		text: whole.slice(0, MAX_MATERIAL_CHARS),
		from,
		cut: cut || whole.length > MAX_MATERIAL_CHARS,
	}
}

/** The addresses, when what was entered is nothing but web addresses. */
export function linksIn(entry: string): string[] {
	const words = entry.trim().split(/\s+/)
	const links = words.filter((word) => /^(https?:\/\/|www\.)\S+\.\S+$/i.test(word))
	if (!links.length || links.length !== words.length) return []
	return links.map((link) => (/^www\./i.test(link) ? `https://${link}` : link))
}

/** The words of a fetched page, without its code and menus. */
export function pageText(fetched: string): { title: string; text: string } {
	if (fetched.startsWith('%PDF')) {
		throw new Error('This link is a PDF. Download it and attach it here.')
	}
	if (!/<(!doctype html|html|body)\b/i.test(fetched)) return { title: '', text: fetched.trim() }
	const page = new DOMParser().parseFromString(fetched, 'text/html')
	for (const element of page.querySelectorAll('script, style, noscript, nav, svg, iframe, form')) {
		element.remove()
	}
	// A new line where the page starts one, or its words run into each other.
	for (const element of page.querySelectorAll('p, div, li, br, h1, h2, h3, h4, tr, section')) {
		element.append('\n')
	}
	const text = (page.body?.textContent ?? '')
		.replace(/[^\S\n]+/g, ' ')
		.replace(/ ?\n\s*/g, '\n')
		.trim()
	return { title: page.title.trim(), text }
}

export function materialNote(
	{ text, from, cut }: Material,
	name: string,
	today: string,
	t: Translate = english,
): string {
	const end = cut ? `\n\n${t('(Cut here: the rest was too long to keep.)')}` : ''
	return `# ${name}\n_${t('Shown to NGOmate on {date}, {from}', { date: today, from })}_\n\n${text}${end}\n`
}
