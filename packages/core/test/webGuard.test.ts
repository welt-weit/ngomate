import { describe, expect, it } from 'vitest'
import { checkWebAddress } from '../src/webGuard.js'

describe('which web addresses may be opened', () => {
	it('lets a public web page through', () => {
		for (const address of [
			'https://example.org/a?b=1',
			'http://news.example.com',
			' https://8.8.8.8/x ',
		]) {
			expect(checkWebAddress(address).ok).toBe(true)
		}
	})

	it('refuses what is not a web address', () => {
		for (const address of [
			'',
			'not a url',
			'file:///etc/passwd',
			'ftp://example.org',
			'javascript:alert(1)',
		]) {
			expect(checkWebAddress(address).ok).toBe(false)
		}
	})

	it('refuses this computer and the private network, however the number is written', () => {
		for (const address of [
			'http://localhost:8080',
			'http://LOCALHOST./x',
			'http://127.0.0.1',
			'http://2130706433/',
			'http://0x7f.0.0.1/',
			'http://10.0.0.5',
			'http://172.16.0.1',
			'http://172.31.255.255',
			'http://192.168.1.1',
			'http://169.254.169.254/latest/meta-data',
			'http://100.64.0.1',
			'http://0.0.0.0',
			'http://[::1]/',
			'http://[fd00::1]/',
			'http://printer.local',
			'http://router.lan/admin',
			'http://intranet/',
			'https://api.internal/x',
		]) {
			expect(checkWebAddress(address).ok, address).toBe(false)
		}
	})

	it('does not refuse a public number next to a private range', () => {
		expect(checkWebAddress('http://172.32.0.1').ok).toBe(true)
		expect(checkWebAddress('http://100.63.0.1').ok).toBe(true)
	})

	it('refuses an address with a name and password in it', () => {
		expect(checkWebAddress('https://user:pass@example.org').ok).toBe(false)
	})
})
