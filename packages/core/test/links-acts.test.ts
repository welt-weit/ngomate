import { describe, expect, it } from 'vitest'
import { actsWhenOpened } from '../src/links.js'

describe('actsWhenOpened', () => {
	it('knows links that sign in, reset or unsubscribe', () => {
		for (const link of [
			'https://example.org/password/reset/abc',
			'https://example.org/u?token=abc',
			'https://example.org/list/unsubscribe',
			'https://login.example.org/a',
			'https://example.org/accept-invitation/abc',
			'https://example.org/unsub?id=1',
		])
			expect(actsWhenOpened(link), link).toBe(true)
	})

	it('leaves ordinary pages alone', () => {
		for (const link of [
			'https://example.org/calls/2027',
			'https://example.org/authors/reseting',
			'https://example.org/verifiable-results',
		])
			expect(actsWhenOpened(link), link).toBe(false)
	})
})
