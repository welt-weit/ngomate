const LINK = /https?:\/\/[^\s"'<>()[\]{}\\]+/gi

function normalize(link: string): string {
	const trimmed = link.replace(/[.,;:!?*_]+$/, '')
	try {
		const url = new URL(trimmed)
		url.hash = ''
		return url.href.replace(/\/$/, '')
	} catch {
		return trimmed
	}
}

/** Every web address written in the text, without trailing punctuation or a fragment. */
export function extractLinks(text: string): string[] {
	return [...new Set((text.match(LINK) ?? []).map(normalize))]
}

/** Links that appear in none of the sources. A shortened or edited address counts as not appearing. */
export function findUnsourcedLinks(links: string[], sources: string[]): string[] {
	const known = new Set(extractLinks(sources.join('\n')))
	return links.filter((link) => !known.has(link))
}

/**
 * Words in an address that says opening it does something: signing in, resetting a password, confirming
 * or leaving a list. Such a link often works once, so it is opened only when the person asks.
 */
const ACTS =
	/[/?&=_.-](?:unsubscribe|unsub|confirmation|invitation|optout|opt-out|reset|confirm|verify|activate|invite|magic|signin|sign-in|login|logout|token|otp|auth)(?=$|[/?&=_.#-])/i

/** Whether opening this link is likely to do something, and not only show a page. */
export const actsWhenOpened = (link: string) => ACTS.test(link)
