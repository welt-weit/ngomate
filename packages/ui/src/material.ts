import { Readability } from '@mozilla/readability'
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

/** Side boxes, link tables and footnote marks: they come before the article and would fill what is kept. */
const SIDE_MATTER =
	'.infobox, .navbox, .sidebar, .hatnote, .mw-editsection, sup.reference, [role="navigation"]'

/** A new line where the page starts one, or its words run into each other. */
function breakBlocks(root: ParentNode) {
	for (const element of root.querySelectorAll('p, div, li, br, h1, h2, h3, h4, tr, section')) {
		element.append('\n')
	}
}

function tidy(text: string): string {
	return text
		.replace(/[^\S\n]+/g, ' ')
		.replace(/ ?\n\s*/g, '\n')
		.trim()
}

/** An article of enough words for it to be the page's main text, not a stray box. */
const ARTICLE_MIN_CHARS = 200

const plain = (markup: string) =>
	tidy(new DOMParser().parseFromString(markup, 'text/html').body?.textContent ?? '')

export type FeedEntry = { title: string; date: string; link: string; summary: string }

/** The entries of an RSS or Atom feed, newest as the feed has them, or null for anything else. */
export function feedEntries(body: string): { title: string; entries: FeedEntry[] } | null {
	if (
		!/^\s*(?:(?:<!--(?:(?!-->)[\s\S])*-->|<\?[^>]*>|<!DOCTYPE (?:rss|feed|rdf:RDF)\b[^>[]*>)\s*)*<(rss|feed|rdf:RDF)\b/i.test(
			body,
		)
	)
		return null
	const feed = new DOMParser().parseFromString(body, 'text/xml')
	const items = [...feed.querySelectorAll('item, entry')]
	if (feed.querySelector('parsererror') || !items.length) return null
	const first = (from: ParentNode, names: string) =>
		from.querySelector(names)?.textContent?.trim() ?? ''
	return {
		title: plain(first(feed, 'channel > title, feed > title')),
		entries: items.map((item) => ({
			title: plain(first(item, 'title')),
			date: first(item, 'pubDate, published, updated, date'),
			link:
				item.querySelector('link[href]:not([rel="self"])')?.getAttribute('href') ??
				first(item, 'link'),
			summary: plain(first(item, 'description, summary, content')).slice(0, 280),
		})),
	}
}

/**
 * The words of a fetched page, without its code and menus. Mozilla's Readability finds the main article
 * when there is one, which leaves out menus, footers and cookie notices; otherwise everything but the code.
 */
export function pageText(
	fetched: string,
	ui: Translate = english,
): { title: string; text: string } {
	if (fetched.startsWith('%PDF')) {
		throw new Error(ui('This link is a PDF. Download it and attach it here.'))
	}
	// A feed is read as its entries, not as the markup around them.
	const feed = feedEntries(fetched)
	if (feed)
		return {
			title: feed.title,
			text: feed.entries
				.map((entry) => [entry.title, entry.date, entry.summary].filter(Boolean).join('\n'))
				.join('\n\n'),
		}
	if (!/<(!doctype html|html|body)\b/i.test(fetched)) return { title: '', text: fetched.trim() }
	const parser = new DOMParser()
	const page = parser.parseFromString(fetched, 'text/html')
	const title = page.title.trim()
	try {
		// Readability changes the document it reads, so it gets its own copy.
		const copy = parser.parseFromString(fetched, 'text/html')
		for (const element of copy.querySelectorAll(SIDE_MATTER)) element.remove()
		const article = new Readability(copy, { charThreshold: ARTICLE_MIN_CHARS }).parse()
		if (article?.content) {
			const body = parser.parseFromString(article.content, 'text/html')
			breakBlocks(body)
			const text = tidy(body.body?.textContent ?? '')
			if (text.length >= ARTICLE_MIN_CHARS)
				return { title: (article.title ?? title).trim() || title, text }
		}
	} catch {
		// A page Readability cannot read is read the plain way below.
	}
	for (const element of page.querySelectorAll(
		`script, style, noscript, nav, svg, iframe, form, ${SIDE_MATTER}`,
	)) {
		element.remove()
	}
	breakBlocks(page)
	return { title, text: tidy(page.body?.textContent ?? '') }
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
