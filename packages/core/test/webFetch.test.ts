import { describe, expect, it, vi } from 'vitest'
import { fetchPublic } from '../src/webFetch.js'

const answer = (status: number, location?: string) => ({
	status,
	headers: { get: (name: string) => (name === 'location' ? (location ?? null) : null) },
})

describe('fetchPublic', () => {
	it('returns a page that does not redirect', async () => {
		const fetchOne = vi.fn(async () => answer(200))
		expect((await fetchPublic(fetchOne, 'https://example.org/a')).status).toBe(200)
		expect(fetchOne).toHaveBeenCalledTimes(1)
	})

	it('follows a redirect, also a relative one', async () => {
		const seen: string[] = []
		const result = await fetchPublic(async (url) => {
			seen.push(url)
			return seen.length === 1 ? answer(302, '/moved') : answer(200)
		}, 'https://example.org/a')
		expect(result.status).toBe(200)
		expect(seen).toEqual(['https://example.org/a', 'https://example.org/moved'])
	})

	it('does not follow a redirect to this computer or its network', async () => {
		for (const target of [
			'http://127.0.0.1/',
			'http://192.168.0.1/admin',
			'http://localhost:8080',
			'file:///etc/passwd',
		]) {
			const fetchOne = vi.fn(async () => answer(301, target))
			await expect(fetchPublic(fetchOne, 'https://example.org/a')).rejects.toThrow()
			expect(fetchOne).toHaveBeenCalledTimes(1)
		}
	})

	it('refuses a first address that is not public, without fetching', async () => {
		const fetchOne = vi.fn()
		await expect(fetchPublic(fetchOne, 'http://10.0.0.1/')).rejects.toThrow()
		expect(fetchOne).not.toHaveBeenCalled()
	})

	it('gives up on a loop', async () => {
		await expect(
			fetchPublic(async () => answer(302, 'https://example.org/a'), 'https://example.org/a'),
		).rejects.toThrow(/too many/)
	})
})
