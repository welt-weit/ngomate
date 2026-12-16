// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { pageText } from '../src/material.js'

const paragraph = 'The programme supports small organisations with grants and training. '.repeat(6)

describe('pageText', () => {
	it('keeps the article and leaves out menus, footers and cookie notices', () => {
		const html = `<!doctype html><html><head><title>Call for proposals</title></head><body>
			<header><nav><a href="/">Home</a> <a href="/about">About us</a></nav></header>
			<div class="cookie-banner">We use cookies to improve your visit.</div>
			<main><article><h1>Call for proposals</h1><p>${paragraph}</p><p>${paragraph}</p></article></main>
			<footer>Copyright Example Organisation. All rights reserved.</footer></body></html>`
		const page = pageText(html)
		expect(page.title).toBe('Call for proposals')
		expect(page.text).toContain('supports small organisations')
		expect(page.text).not.toContain('cookies')
		expect(page.text).not.toContain('All rights reserved')
		expect(page.text).toContain('\n')
	})

	it('leaves out an infobox and footnote marks that come before the article', () => {
		const html = `<!doctype html><html><head><title>City</title></head><body><main><article>
			<table class="infobox"><tr><td>Population 4,397,073 Elevation 1,795 m</td></tr></table>
			<p>${paragraph}<sup class="reference">[3]</sup></p><p>${paragraph}</p></article></main></body></html>`
		const page = pageText(html)
		expect(page.text).toContain('supports small organisations')
		expect(page.text).not.toContain('Population')
		expect(page.text).not.toContain('[3]')
	})

	it('falls back to all the words when there is no article', () => {
		const page = pageText(
			'<!doctype html><html><head><title>List</title></head><body><ul><li>One</li><li>Two</li></ul><script>var x=1</script></body></html>',
		)
		expect(page.text).toBe('One\nTwo')
	})

	it('returns plain text as it is and refuses a PDF', () => {
		expect(pageText('just text ').text).toBe('just text')
		expect(() => pageText('%PDF-1.4')).toThrow(/PDF/)
	})
})
