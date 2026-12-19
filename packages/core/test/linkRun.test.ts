import { describe, expect, it, vi } from 'vitest'
import {
	type LinkReader,
	MAX_LINKS,
	PAGE_TEXT_MAX,
	followLinks,
	linkRunTable,
	startLinkRun,
	waitingCount,
} from '../src/linkRun.js'

const page = (title: string, text: string) => `T:${title}\n${text}`
const reader = (fetch: LinkReader['fetch']): LinkReader => ({
	fetch,
	read: (body) => {
		if (!body.startsWith('T:')) throw new Error('not a page')
		const [title = '', ...rest] = body.slice(2).split('\n')
		return { title, text: rest.join('\n') }
	},
})

describe('startLinkRun', () => {
	it('finds each link once and blocks the ones that are not public', () => {
		const run = startLinkRun(
			'See https://example.org/a, https://example.org/a and http://10.0.0.1/x and http://localhost:3000.',
		)
		expect(run.links.map((row) => [row.url, row.status])).toEqual([
			['https://example.org/a', 'waiting'],
			['http://10.0.0.1/x', 'blocked'],
			['http://localhost:3000', 'blocked'],
		])
		expect(run.links[1]?.why).toBeTruthy()
	})

	it('does not follow more than the limit, and says how many it left', () => {
		const text = Array.from({ length: MAX_LINKS + 5 }, (_, i) => `https://example.org/${i}`).join(
			' ',
		)
		const run = startLinkRun(text)
		expect(run.links).toHaveLength(MAX_LINKS)
		expect(run.skipped).toBe(5)
	})
})

describe('followLinks', () => {
	it('gives every link a row that says what happened', async () => {
		const bodies: Record<string, string | Error> = {
			'https://example.org/ok': page('Hello', 'some words'),
			'https://example.org/gone': new Error('example.org answered 404.'),
			'https://example.org/pdf': '%PDF-1.7 ...',
			'https://example.org/blank': page('Blank', '   '),
			'https://example.org/data': '{"a":1}',
		}
		const run = startLinkRun(Object.keys(bodies).join(' '))
		const done = await followLinks(
			run,
			reader(async (url) => {
				const found = bodies[url]
				if (found instanceof Error) throw found
				return found ?? ''
			}),
		)
		expect(
			Object.fromEntries(done.links.map((row) => [row.url.split('/').pop(), row.status])),
		).toEqual({
			ok: 'read',
			gone: 'failed',
			pdf: 'not_page',
			blank: 'empty',
			data: 'not_page',
		})
		expect(done.links.find((row) => row.status === 'failed')?.why).toMatch(/not there/)
		expect(waitingCount(done)).toBe(0)
	})

	it('keeps only a bounded piece of a long page and says so', async () => {
		const run = startLinkRun('https://example.org/long')
		const done = await followLinks(
			run,
			reader(async () => page('L', 'x'.repeat(PAGE_TEXT_MAX + 50))),
		)
		expect(done.links[0]?.text).toHaveLength(PAGE_TEXT_MAX)
		expect(done.links[0]?.cut).toBe(true)
	})

	it('carries on after a stop: only waiting links are fetched', async () => {
		const run = startLinkRun('https://example.org/1 https://example.org/2 https://example.org/3')
		const controller = new AbortController()
		const fetch = vi.fn(async () => page('P', 'words'))
		const first = await followLinks(run, reader(fetch), {
			concurrency: 1,
			signal: controller.signal,
			onProgress: () => controller.abort(),
		})
		expect(first.links.filter((row) => row.status === 'read')).toHaveLength(1)
		fetch.mockClear()
		const second = await followLinks(first, reader(fetch), { concurrency: 1 })
		expect(fetch).toHaveBeenCalledTimes(2)
		expect(second.links.every((row) => row.status === 'read')).toBe(true)
	})

	it('retries failed links only when asked, never blocked ones', async () => {
		let fail = true
		const r = reader(async () => {
			if (fail) throw new Error('timed out')
			return page('P', 'words')
		})
		const run = startLinkRun('https://example.org/a http://192.168.0.1/')
		const first = await followLinks(run, r)
		expect(first.links.map((row) => row.status)).toEqual(['failed', 'blocked'])
		fail = false
		expect((await followLinks(first, r)).links[0]?.status).toBe('failed')
		const again = await followLinks(first, r, { retryFailed: true })
		expect(again.links.map((row) => row.status)).toEqual(['read', 'blocked'])
	})

	it('fetches no more than the concurrency at once', async () => {
		let active = 0
		let peak = 0
		const run = startLinkRun(
			Array.from({ length: 8 }, (_, i) => `https://example.org/${i}`).join(' '),
		)
		await followLinks(
			run,
			reader(async () => {
				active++
				peak = Math.max(peak, active)
				await new Promise((resolve) => setTimeout(resolve, 5))
				active--
				return page('P', 'w')
			}),
			{ concurrency: 2 },
		)
		expect(peak).toBe(2)
	})
})

describe('pages that need their scripts', () => {
	const shell = '<html><body></body></html>'
	const withBrowse = (browse: NonNullable<LinkReader['browse']>): LinkReader => ({
		fetch: async () => shell,
		read: (body) =>
			body === shell ? { title: '', text: '' } : { title: 'Rendered', text: 'Calls open now.' },
		browse,
	})

	it('tries the page with its scripts when it had no words, and says it did', async () => {
		const done = await followLinks(
			startLinkRun('https://example.org/app'),
			withBrowse(async () => '<html>x</html>'),
		)
		expect(done.links[0]).toMatchObject({
			status: 'read',
			title: 'Rendered',
			text: 'Calls open now.',
			viaScripts: true,
		})
	})

	it('keeps it as no words when the scripts bring none or the window fails', async () => {
		const still = await followLinks(
			startLinkRun('https://example.org/app'),
			withBrowse(async () => shell),
		)
		expect(still.links[0]).toMatchObject({ status: 'empty' })
		expect(still.links[0]?.why).toMatch(/even after/)
		const failed = await followLinks(
			startLinkRun('https://example.org/app'),
			withBrowse(async () => {
				throw new Error('did not finish')
			}),
		)
		expect(failed.links[0]?.status).toBe('empty')
	})

	it('tries the scripts for a page that is only a header and a footer, and keeps the longer', async () => {
		const frame = { title: 'App', text: 'Login · Made by us' }
		const done = await followLinks(startLinkRun('https://example.org/app'), {
			fetch: async () => shell,
			read: (body) => (body === shell ? frame : { title: 'App', text: 'word '.repeat(60) }),
			browse: async () => '<html>x</html>',
		})
		expect(done.links[0]).toMatchObject({ status: 'read', viaScripts: true })
		const kept = await followLinks(startLinkRun('https://example.org/app'), {
			fetch: async () => shell,
			read: () => frame,
			browse: async () => '<html>x</html>',
		})
		expect(kept.links[0]).toMatchObject({ status: 'read', text: frame.text })
		expect(kept.links[0]?.viaScripts).toBeUndefined()
	})

	it('does not run the scripts of a page that already had enough words', async () => {
		const browse = vi.fn(async () => shell)
		await followLinks(startLinkRun('https://example.org/a'), {
			fetch: async () => shell,
			read: () => ({ title: 'Hi', text: 'word '.repeat(60) }),
			browse,
		})
		expect(browse).not.toHaveBeenCalled()
	})
})

describe('PDF links', () => {
	const body = '%PDF-1.7 binary'
	const withPdf = (readPdf: NonNullable<LinkReader['readPdf']>): LinkReader => ({
		...reader(async () => body),
		readPdf,
	})

	it('reads the words of a PDF when the host can', async () => {
		const done = await followLinks(
			startLinkRun('https://example.org/report.pdf'),
			withPdf(async () => 'Annual report. Grants awarded: 12.'),
		)
		expect(done.links[0]).toMatchObject({
			status: 'read',
			text: 'Annual report. Grants awarded: 12.',
		})
	})

	it('says so when a PDF has no text, is too big or cannot be fetched', async () => {
		const status = async (readPdf: NonNullable<LinkReader['readPdf']>) =>
			(await followLinks(startLinkRun('https://example.org/a.pdf'), withPdf(readPdf))).links[0]
		expect(await status(async () => '  ')).toMatchObject({ status: 'empty' })
		expect((await status(async () => '  '))?.why).toMatch(/scan/)
		expect(
			(
				await status(async () => {
					throw new Error('This PDF is too big to read here.')
				})
			)?.why,
		).toMatch(/too big/)
		expect(
			(
				await status(async () => {
					throw new Error('example.org answered 404.')
				})
			)?.why,
		).toMatch(/not there/)
		expect(
			(
				await status(async () => {
					throw new Error('parse')
				})
			)?.status,
		).toBe('failed')
	})

	it('leaves a PDF unread when the host cannot read one', async () => {
		const done = await followLinks(
			startLinkRun('https://example.org/a.pdf'),
			reader(async () => body),
		)
		expect(done.links[0]?.status).toBe('not_page')
	})
})

describe('linkRunTable', () => {
	it('shows every link with its result, and keeps a pipe from breaking the table', async () => {
		const run = startLinkRun('https://example.org/a http://127.0.0.1/')
		const done = await followLinks(
			run,
			reader(async () => page('A | B', 'words')),
		)
		const table = linkRunTable(done)
		expect(table).toContain('https://example.org/a | Read | A / B')
		expect(table).toContain('http://127.0.0.1 | Not opened')
	})
})
