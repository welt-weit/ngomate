import { extractLinks } from './links.js'
import { checkWebAddress } from './webGuard.js'

/**
 * Following the links in a piece of text, one row per link. Plain data, so a half-done run can be kept and
 * picked up again: only rows still waiting are fetched, and every link ends in a row that says what happened
 * to it. Nothing here touches the network or a page itself; the host hands in how to fetch and how to read.
 */
export type LinkStatus =
	/** Not fetched yet. */
	| 'waiting'
	| 'read'
	/** The address is not one we open: not a public web address. */
	| 'blocked'
	| 'failed'
	/** Something other than a web page, such as a PDF. */
	| 'not_page'
	/** A page, but with no words to read. */
	| 'empty'

export type LinkRow = {
	url: string
	status: LinkStatus
	/** Why it is not read, in words for the person. */
	why?: string
	title?: string
	/** The page's words, cut to `PAGE_TEXT_MAX`. */
	text?: string
	/** The page had more words than were kept. */
	cut?: boolean
	/** The words only showed once the page's scripts had run. */
	viaScripts?: boolean
}

export type LinkRun = {
	links: LinkRow[] /** Links past `MAX_LINKS`, which were not followed. */
	skipped: number
}

/** More than this in one paste is not followed: each costs a fetch and, later, a question to the model. */
export const MAX_LINKS = 40
/** What is kept of one page. Enough to answer a question from, small enough for a local model. */
export const PAGE_TEXT_MAX = 4_000

/**
 * A page with fewer words than this is likely only the frame its scripts fill, a header and a footer, so
 * it is opened the way a browser does.
 */
export const THIN_PAGE_CHARS = 200

/** Why a row was not read when its address gave nothing at all. */
export const UNREACHABLE = 'The page could not be reached.'

/** What the host does for a link: fetch the page body as text, and turn it into words. */
export type LinkReader = {
	fetch: (url: string, signal?: AbortSignal) => Promise<string>
	/** The page's title and words from its body. Throws for something that is not a web page. */
	read: (body: string) => { title: string; text: string }
	/** The words of a PDF at an address, when the host can read one. Without it a PDF is not read. */
	readPdf?: (url: string, signal?: AbortSignal) => Promise<string>
	/**
	 * The page as it stands once its scripts have run, tried only for a page that had no words without
	 * them. Without it such a page stays "no words".
	 */
	browse?: (url: string, signal?: AbortSignal) => Promise<string>
}

export function startLinkRun(text: string, max = MAX_LINKS): LinkRun {
	const found = extractLinks(text)
	const links = found.slice(0, max).map((url): LinkRow => {
		const checked = checkWebAddress(url)
		return checked.ok
			? { url: checked.url.href, status: 'waiting' }
			: { url, status: 'blocked', why: checked.why }
	})
	return { links, skipped: Math.max(0, found.length - max) }
}

/** What the host's fetch said, in plain words. Never the raw error text of a library. */
function problemWith(error: unknown): string {
	const why = error instanceof Error ? error.message : ''
	const status = /\banswered (\d{3})\b/.exec(why)?.[1]
	if (status === '404' || status === '410') return 'The page is not there any more.'
	if (status === '401' || status === '403') return 'The site would not let this app read the page.'
	if (status === '429') return 'The site said too many requests. Try again later.'
	if (status) return `The site answered with an error (${status}).`
	if (/abort|timeout|timed out/i.test(why)) return 'The site took too long to answer.'
	return UNREACHABLE
}

/** Why a PDF was not read, in words for the person. */
function pdfProblem(error: unknown): string {
	const why = error instanceof Error ? error.message : ''
	if (/too big/i.test(why)) return 'The PDF is too big to read here.'
	if (/answered \d{3}/.test(why)) return problemWith(error)
	return 'The PDF could not be read. It may be a scan with no text.'
}

async function follow(row: LinkRow, reader: LinkReader, signal?: AbortSignal): Promise<LinkRow> {
	let body: string
	try {
		body = await reader.fetch(row.url, signal)
	} catch (error) {
		return { url: row.url, status: 'failed', why: problemWith(error) }
	}
	let page: { title: string; text: string }
	const isPdf = body.startsWith('%PDF')
	if (isPdf) {
		if (!reader.readPdf)
			return {
				url: row.url,
				status: 'not_page',
				why: 'This is a PDF, which this app cannot read here.',
			}
		try {
			page = { title: '', text: await reader.readPdf(row.url, signal) }
		} catch (error) {
			return { url: row.url, status: 'failed', why: pdfProblem(error) }
		}
	} else
		try {
			page = reader.read(body)
		} catch {
			return { url: row.url, status: 'not_page', why: 'This is not a web page that can be read.' }
		}
	let text = page.text.trim()
	let scripted = false
	if (text.length < THIN_PAGE_CHARS && !isPdf && reader.browse && !signal?.aborted) {
		try {
			const scriptedPage = reader.read(await reader.browse(row.url, signal))
			if (scriptedPage.text.trim().length > text.length) {
				page = scriptedPage
				text = scriptedPage.text.trim()
				scripted = true
			}
		} catch {
			// Nothing more to try: the page keeps what it had.
		}
	}
	if (!text)
		return {
			url: row.url,
			status: 'empty',
			title: page.title || undefined,
			why: isPdf
				? 'The PDF has no text. It may be a scan.'
				: reader.browse
					? 'The page has no words, even after its scripts ran.'
					: 'The page has no words. It may need JavaScript to show them.',
		}
	return {
		url: row.url,
		status: 'read',
		title: page.title || undefined,
		text: text.slice(0, PAGE_TEXT_MAX),
		cut: text.length > PAGE_TEXT_MAX || undefined,
		viaScripts: scripted || undefined,
	}
}

export type FollowOptions = {
	/** Pages fetched at once. Two is polite to a site and kind to a small computer. */
	concurrency?: number
	/** Also try again the links that failed. A link that was blocked or not a page is never retried. */
	retryFailed?: boolean
	signal?: AbortSignal
	/** Called with the run after each link, to keep it and to show progress. */
	onProgress?: (run: LinkRun) => void
}

/**
 * Follows the links still waiting (and the failed ones, if asked). Returns the run as it stands, also when
 * stopped part way: the rows not reached stay `waiting`, so calling it again carries on.
 */
export async function followLinks(
	run: LinkRun,
	reader: LinkReader,
	options: FollowOptions = {},
): Promise<LinkRun> {
	const links = run.links.slice()
	const todo = links
		.map((row, index) => ({ row, index }))
		.filter(
			({ row }) => row.status === 'waiting' || (options.retryFailed && row.status === 'failed'),
		)
	let next = 0
	const worker = async () => {
		while (next < todo.length && !options.signal?.aborted) {
			const item = todo[next++]
			if (!item) return
			links[item.index] = await follow(item.row, reader, options.signal)
			options.onProgress?.({ ...run, links: links.slice() })
		}
	}
	await Promise.all(
		Array.from({ length: Math.max(1, Math.min(options.concurrency ?? 2, 4)) }, worker),
	)
	return { ...run, links }
}

export const waitingCount = (run: LinkRun) =>
	run.links.filter((row) => row.status === 'waiting').length

/** The run as a table, one line per link, so every link shows with what happened to it. */
export function linkRunTable(run: LinkRun): string {
	const cell = (text = '') =>
		/[|\n]/.test(text) ? text.replace(/\|/g, '/').replace(/\n/g, ' ') : text
	const lines = ['| Link | Result | Title |', '| --- | --- | --- |']
	const word: Record<LinkStatus, string> = {
		waiting: 'Not read yet',
		read: 'Read',
		blocked: 'Not opened',
		failed: 'Failed',
		not_page: 'Not a page',
		empty: 'No words',
	}
	for (const row of run.links)
		lines.push(
			`| ${cell(row.url)} | ${word[row.status]}${row.why ? `: ${cell(row.why)}` : ''} | ${cell(row.title)} |`,
		)
	if (run.skipped) lines.push('', `${run.skipped} more links were not followed.`)
	return lines.join('\n')
}
