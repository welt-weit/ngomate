// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import {
	PAGE_CHARS,
	SEARCHES_PER_RUN,
	connectAddonSource,
	createBuiltinSource,
} from '../src/builtinConnectors.js'
import type { Addon, BuiltinConnectorId, NgomateHost } from '../src/host.js'

const addon = (id: BuiltinConnectorId): Addon => ({
	id: `a-${id}`,
	name: id,
	connection: { kind: 'builtin', id },
	enabled: true,
	allowDestructive: false,
})

function host(parts: Partial<NgomateHost>): NgomateHost {
	return parts as NgomateHost
}

const page = (words: string) =>
	`<html><head><title>Hello</title></head><body><p>${words}</p></body></html>`

describe('read_web_page', () => {
	it('refuses addresses on the private network without fetching', async () => {
		const fetchText = vi.fn()
		const source = createBuiltinSource(host({ fetchText }), addon('web-read'), 'web-read')
		const answer = await source.callTool('read_web_page', { url: 'http://192.168.1.1/admin' })
		expect(answer.isError).toBe(true)
		expect(fetchText).not.toHaveBeenCalled()
	})

	it('hands the model a piece and says how to continue', async () => {
		const fetchText = vi.fn().mockResolvedValue(page('word '.repeat(5000)))
		const source = createBuiltinSource(host({ fetchText }), addon('web-read'), 'web-read')
		const first = await source.callTool('read_web_page', { url: 'https://example.org/a' })
		expect(first.isError).toBe(false)
		expect(first.text).toContain('Title: Hello')
		expect(first.text).toContain(`from ${PAGE_CHARS}`)
		const next = await source.callTool('read_web_page', {
			url: 'https://example.org/a',
			from: PAGE_CHARS,
		})
		expect(next.text).not.toBe(first.text)
	})

	it('reads a PDF through the host, not as the bytes of a page', async () => {
		const fetchText = vi.fn().mockResolvedValue('%PDF-1.4 \u0000\u0001')
		const fetchPdfText = vi.fn().mockResolvedValue('Grant guidelines. Deadline 1 June.')
		const source = createBuiltinSource(
			host({ fetchText, fetchPdfText }),
			addon('web-read'),
			'web-read',
		)
		const answer = await source.callTool('read_web_page', { url: 'https://example.org/g.pdf' })
		expect(fetchPdfText).toHaveBeenCalledWith('https://example.org/g.pdf')
		expect(answer.text).toContain('Deadline 1 June')
	})

	it('is marked read only', async () => {
		const source = createBuiltinSource(host({}), addon('web-read'), 'web-read')
		expect((await source.listTools()).every((tool) => tool.annotations?.readOnly)).toBe(true)
	})
})

describe('table tools', () => {
	it('adds up in code', async () => {
		const source = createBuiltinSource(host({}), addon('tables'), 'tables')
		const answer = await source.callTool('table_group', {
			table: 'town,amount\nA,10\nB,5\nA,2.5',
			by: 'town',
			sum: 'amount',
		})
		expect(answer.isError).toBe(false)
		expect(answer.text).toContain('12.5')
	})
})

describe('search_web', () => {
	const brave = (results: unknown) => JSON.stringify({ web: { results } })
	const withKey = (fetchText: NgomateHost['fetchText']) =>
		createBuiltinSource(
			host({ fetchText, getSecret: async (name) => (name === 'addon:a-web-search' ? 'k' : null) }),
			addon('web-search'),
			'web-search',
		)

	it('sends the key as a header and strips tags from results', async () => {
		const fetchText = vi
			.fn()
			.mockResolvedValue(
				brave([
					{ title: 'A <strong>good</strong> one', url: 'https://x.org', description: 'about' },
				]),
			)
		const answer = await withKey(fetchText).callTool('search_web', { query: 'grants' })
		expect(fetchText.mock.calls[0]?.[1]).toMatchObject({ 'X-Subscription-Token': 'k' })
		expect(answer.text).toContain('A good one')
		expect(answer.text).not.toContain('<strong>')
	})

	it('asks for a key when there is none', async () => {
		const source = createBuiltinSource(
			host({ fetchText: vi.fn(), getSecret: async () => null }),
			addon('web-search'),
			'web-search',
		)
		const answer = await source.callTool('search_web', { query: 'x' })
		expect(answer.isError).toBe(true)
		expect(answer.text).toMatch(/key/i)
	})

	it('names a refused key and a rate limit in plain words', async () => {
		const refused = withKey(
			vi.fn().mockRejectedValue(new Error('api.search.brave.com answered 401.')),
		)
		expect((await refused.callTool('search_web', { query: 'x' })).text).toMatch(/did not accept/)
		const limited = withKey(
			vi.fn().mockRejectedValue(new Error('api.search.brave.com answered 429.')),
		)
		expect((await limited.callTool('search_web', { query: 'x' })).text).toMatch(/too many/)
	})

	it('stops after the searches allowed in one run', async () => {
		const fetchText = vi.fn().mockResolvedValue(brave([]))
		const source = withKey(fetchText)
		for (let i = 0; i < SEARCHES_PER_RUN; i++)
			await source.callTool('search_web', { query: `q${i}` })
		const over = await source.callTool('search_web', { query: 'one more' })
		expect(over.isError).toBe(true)
		expect(fetchText).toHaveBeenCalledTimes(SEARCHES_PER_RUN)
	})
})

describe('KoboToolbox', () => {
	const kobo = (fetchText: NgomateHost['fetchText'], server = 'https://eu.kobotoolbox.org') =>
		createBuiltinSource(
			host({ fetchText, getSecret: async () => 'tok' }),
			{ ...addon('kobo'), connection: { kind: 'builtin', id: 'kobo', server } },
			'kobo',
		)

	it('lists forms with the key as a Token header on the chosen server', async () => {
		const fetchText = vi.fn().mockResolvedValue(
			JSON.stringify({
				results: [{ uid: 'aAbBcCdDeEfF', name: 'Survey', deployment__submission_count: 3 }],
			}),
		)
		const answer = await kobo(fetchText).callTool('kobo_list_forms', {})
		expect(fetchText.mock.calls[0]?.[0]).toMatch(/^https:\/\/eu\.kobotoolbox\.org\/api\/v2\/assets/)
		expect(fetchText.mock.calls[0]?.[1]).toMatchObject({ Authorization: 'Token tok' })
		expect(answer.text).toContain('aAbBcCdDeEfF: Survey (3 submissions)')
	})

	it('turns submissions into a table without internal fields', async () => {
		const fetchText = vi.fn().mockResolvedValue(
			JSON.stringify({
				count: 2,
				results: [
					{ 'group/town': 'A', age: 30, _id: 1, _submission_time: 't1', 'meta/x': 'y' },
					{ 'group/town': 'B, North', age: 41, _id: 2, _submission_time: 't2' },
				],
			}),
		)
		const answer = await kobo(fetchText).callTool('kobo_form_data', { form: 'aAbBcCdDeEfF' })
		expect(answer.text).toContain('town,age,_submission_time')
		expect(answer.text).toContain('"B, North",41,t2')
		expect(answer.text).not.toContain('meta')
	})

	it('refuses a form id that could change the path and a private server', async () => {
		const fetchText = vi.fn()
		expect((await kobo(fetchText).callTool('kobo_form_data', { form: '../../x' })).isError).toBe(
			true,
		)
		expect((await kobo(fetchText, 'http://10.0.0.5').callTool('kobo_list_forms', {})).isError).toBe(
			true,
		)
		expect(fetchText).not.toHaveBeenCalled()
	})
})

describe('connectAddonSource', () => {
	it('keeps built-in connectors off the network connector path', async () => {
		const connectAddon = vi.fn()
		await connectAddonSource(host({ connectAddon }), addon('tables'))
		expect(connectAddon).not.toHaveBeenCalled()
	})
})

describe('first start', () => {
	it('begins with the page reader, enabled and read only', async () => {
		const { FIRST_SETTINGS } = await import('../src/host.js')
		const reader = FIRST_SETTINGS.addons.find(
			(each) => each.connection.kind === 'builtin' && each.connection.id === 'web-read',
		)
		expect(reader?.enabled).toBe(true)
		const source = createBuiltinSource(host({}), reader as Addon, 'web-read')
		expect((await source.listTools()).every((tool) => tool.annotations?.readOnly)).toBe(true)
	})
})

describe('read_feed and read_sheet', () => {
	it('lists the entries of an RSS and an Atom feed', async () => {
		const rss =
			'<rss><channel><item><title>Call open</title><link>https://example.org/c</link><pubDate>1 May</pubDate><description>&lt;p&gt;Grants&lt;/p&gt;</description></item></channel></rss>'
		const atom =
			'<feed><entry><title>News</title><link href="https://example.org/n"/><updated>2 May</updated></entry></feed>'
		for (const [body, words] of [
			[rss, ['Call open', 'https://example.org/c', 'Grants']],
			[atom, ['News', 'https://example.org/n']],
		] as const) {
			const fetchText = vi.fn().mockResolvedValue(body)
			const source = createBuiltinSource(host({ fetchText }), addon('feeds'), 'feeds')
			const answer = await source.callTool('read_feed', { url: 'https://example.org/feed' })
			for (const word of words) expect(answer.text).toContain(word)
		}
	})

	it('asks a shared sheet for its CSV and says when it is not shared', async () => {
		const id = 'a'.repeat(30)
		const fetchText = vi.fn().mockResolvedValueOnce('Name,Sum\nSeeds,5')
		const source = createBuiltinSource(host({ fetchText }), addon('sheets'), 'sheets')
		const url = `https://docs.google.com/spreadsheets/d/${id}/edit#gid=7`
		const answer = await source.callTool('read_sheet', { url })
		expect(fetchText).toHaveBeenCalledWith(
			`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=7`,
		)
		expect(answer.text).toContain('Seeds,5')
		fetchText.mockResolvedValueOnce('<!DOCTYPE html><html>Sign in</html>')
		expect((await source.callTool('read_sheet', { url })).isError).toBe(true)
		expect((await source.callTool('read_sheet', { url: 'https://example.org' })).isError).toBe(true)
	})
})
